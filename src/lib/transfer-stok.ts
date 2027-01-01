import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import {
  barang,
  gudang,
  mutasiStok,
  satuan,
  stokGudang,
  transferStok,
  transferStokItems,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { notifyTransferDispatchedInTx } from "@/lib/notifications";
import { generateDocumentNumber } from "@/lib/document-numbering";
import { getGudangSettings } from "@/lib/gudang";
import {
  formatCentsToDecimal,
  MutasiStokError,
  parseDecimalToCents,
  postWarehouseMutationsInTx,
  voidDocumentMutationsInTx,
  type LedgerTx,
} from "@/lib/mutasi-stok";
import {
  createApprovalRequestInTx,
  PersetujuanError,
  withdrawActiveApprovalInTx,
} from "@/lib/persetujuan-core";
import { getInventarisApprovalSettings } from "@/lib/system-settings";
import { escapeIlike } from "@/lib/sql-utils";
import { parseUnitCostToMicro } from "@/lib/valuasi-stok-constants";
import {
  TRANSFER_MODES,
  TRANSFER_STATUSES,
  type TransferMode,
  type TransferStatus,
  type TransferStokDetailView,
  type TransferStokLineView,
  type TransferStokMutasiView,
  type TransferStokSummaryView,
} from "@/lib/transfer-stok-constants";

const MAX_NUMERIC_12_2_CENTS = 999999999999;

export class TransferStokError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TransferStokError";
    this.status = status;
  }
}

export interface TransferActor {
  id: number;
  username: string;
}

const optionalNullableNote = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => val === null || val.length <= 500, {
    message: "Catatan maksimal 500 karakter.",
  });

const positiveDecimalSchema = z
  .union([z.string(), z.number()])
  .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
  .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
    message: "Jumlah harus berupa angka positif (maksimal 2 angka desimal).",
  })
  .refine((val) => parseDecimalToCents(val) > 0, {
    message: "Jumlah transfer harus lebih besar dari 0.",
  })
  .refine((val) => parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS, {
    message: "Jumlah melebihi batas maksimum.",
  })
  .transform((val) => formatCentsToDecimal(parseDecimalToCents(val)));

export const transferStokLineInputSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  quantity: positiveDecimalSchema,
  notes: optionalNullableNote,
});

function validateDistinctWarehousesAndUniqueItems(
  data: {
    sourceGudangId: number;
    destGudangId: number;
    items: readonly { barangId: number }[];
  },
  ctx: z.RefinementCtx
) {
  if (data.sourceGudangId === data.destGudangId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Gudang asal dan gudang tujuan harus berbeda.",
      path: ["destGudangId"],
    });
  }

  const seen = new Set<number>();
  for (let i = 0; i < data.items.length; i++) {
    const bId = data.items[i]!.barangId;
    if (seen.has(bId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Barang tidak boleh duplikat dalam satu dokumen Transfer Stok.",
        path: ["items", i, "barangId"],
      });
    }
    seen.add(bId);
  }
}

export const transferStokCreateSchema = z
  .object({
    sourceGudangId: z
      .number({ required_error: "Gudang asal wajib dipilih." })
      .int("ID gudang asal tidak valid.")
      .positive("ID gudang asal tidak valid."),
    destGudangId: z
      .number({ required_error: "Gudang tujuan wajib dipilih." })
      .int("ID gudang tujuan tidak valid.")
      .positive("ID gudang tujuan tidak valid."),
    mode: z
      .enum(TRANSFER_MODES, {
        errorMap: () => ({ message: "Mode transfer stok tidak valid." }),
      })
      .optional(),
    notes: optionalNullableNote,
    items: z
      .array(transferStokLineInputSchema)
      .min(1, "Minimal satu baris barang wajib ditambahkan.")
      .max(200, "Maksimal 200 baris barang per dokumen Transfer Stok."),
    action: z
      .enum(["DRAFT", "DISPATCH", "TERIMA_LANGSUNG"])
      .optional()
      .default("DRAFT"),
  })
  .superRefine(validateDistinctWarehousesAndUniqueItems);

export const transferStokUpdateSchema = z
  .object({
    sourceGudangId: z
      .number({ required_error: "Gudang asal wajib dipilih." })
      .int("ID gudang asal tidak valid.")
      .positive("ID gudang asal tidak valid."),
    destGudangId: z
      .number({ required_error: "Gudang tujuan wajib dipilih." })
      .int("ID gudang tujuan tidak valid.")
      .positive("ID gudang tujuan tidak valid."),
    mode: z
      .enum(TRANSFER_MODES, {
        errorMap: () => ({ message: "Mode transfer stok tidak valid." }),
      })
      .optional(),
    notes: optionalNullableNote,
    items: z
      .array(transferStokLineInputSchema)
      .min(1, "Minimal satu baris barang wajib ditambahkan.")
      .max(200, "Maksimal 200 baris barang per dokumen Transfer Stok."),
  })
  .superRefine(validateDistinctWarehousesAndUniqueItems);

export const transferStokDispatchBodySchema = z
  .object({
    directReceive: z.boolean().optional(),
  })
  .optional();

export const transferStokCancelBodySchema = z
  .object({
    note: optionalNullableNote,
  })
  .optional();

export const transferStokVoidBodySchema = z.object({
  note: z
    .string({ required_error: "Catatan VOID wajib diisi." })
    .trim()
    .min(1, "Catatan VOID wajib diisi.")
    .max(500, "Catatan maksimal 500 karakter."),
});

export type TransferStokCreateInput = z.infer<typeof transferStokCreateSchema>;
export type TransferStokUpdateInput = z.infer<typeof transferStokUpdateSchema>;

type TransferTx = LedgerTx & Pick<AppDatabase, "delete">;

async function validateActiveWarehousesAndBarangInTx(
  tx: TransferTx,
  sourceGudangId: number,
  destGudangId: number,
  barangIds: readonly number[]
): Promise<void> {
  if (sourceGudangId === destGudangId) {
    throw new TransferStokError(
      "Gudang asal dan gudang tujuan harus berbeda.",
      400
    );
  }

  const warehouseRows = await tx
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      namaGudang: gudang.namaGudang,
      isArchived: gudang.isArchived,
    })
    .from(gudang)
    .where(inArray(gudang.id, [sourceGudangId, destGudangId]));

  const gdgById = new Map(warehouseRows.map((w) => [w.id, w]));
  const src = gdgById.get(sourceGudangId);
  if (!src) {
    throw new TransferStokError("Gudang asal tidak ditemukan.", 404);
  }
  if (src.isArchived) {
    throw new TransferStokError(
      `Gudang asal [${src.kodeGudang}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  const dst = gdgById.get(destGudangId);
  if (!dst) {
    throw new TransferStokError("Gudang tujuan tidak ditemukan.", 404);
  }
  if (dst.isArchived) {
    throw new TransferStokError(
      `Gudang tujuan [${dst.kodeGudang}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  const uniqueBarangIds = Array.from(new Set(barangIds));
  const barangRows = await tx
    .select({
      id: barang.id,
      kodeSku: barang.kodeSku,
      isArchived: barang.isArchived,
    })
    .from(barang)
    .where(inArray(barang.id, uniqueBarangIds));

  const barangById = new Map(barangRows.map((b) => [b.id, b]));
  for (const bId of uniqueBarangIds) {
    const b = barangById.get(bId);
    if (!b) {
      throw new TransferStokError("Barang tidak ditemukan.", 404);
    }
    if (b.isArchived) {
      throw new TransferStokError(
        `Barang [${b.kodeSku}] sudah diarsipkan dan tidak dapat ditransfer.`,
        409
      );
    }
  }
}

async function dispatchInTx(
  tx: TransferTx,
  transfer: {
    id: number;
    documentNumber: string;
    sourceGudangId: number;
    destGudangId: number;
    notes: string | null;
  },
  items: readonly {
    id: number;
    barangId: number;
    quantity: string;
    notes: string | null;
  }[],
  actor: TransferActor
): Promise<void> {
  if (items.length === 0) {
    throw new TransferStokError(
      "Transfer Stok harus memiliki minimal satu baris barang.",
      400
    );
  }

  const lines = items.map((item) => ({
    gudangId: transfer.sourceGudangId,
    barangId: item.barangId,
    type: "TRANSFER_KELUAR" as const,
    quantityDeltaCents: -parseDecimalToCents(String(item.quantity)),
    note: item.notes ?? transfer.notes ?? `Transfer Stok ${transfer.documentNumber}`,
    documentNumber: transfer.documentNumber,
    documentType: "TRF",
    documentId: transfer.id,
  }));

  const posted = await postWarehouseMutationsInTx(tx, {
    userId: actor.id,
    lines,
  });

  for (let i = 0; i < items.length; i++) {
    const lineItem = items[i]!;
    const keluarMutasi = posted.mutasi[i]!;
    await tx
      .update(transferStokItems)
      .set({
        mutasiKeluarId: keluarMutasi.id,
        unitCost: keluarMutasi.unitCost,
      })
      .where(eq(transferStokItems.id, lineItem.id));
  }

  const now = new Date();
  await tx
    .update(transferStok)
    .set({
      status: "DALAM_PERJALANAN",
      dispatchedBy: actor.id,
      dispatchedAt: now,
      updatedAt: now,
    })
    .where(eq(transferStok.id, transfer.id));

  await notifyTransferDispatchedInTx(tx, {
    transferId: transfer.id,
    documentNumber: transfer.documentNumber,
    sourceGudangId: transfer.sourceGudangId,
    destGudangId: transfer.destGudangId,
  });
}

async function terimaLangsungInTx(
  tx: TransferTx,
  transfer: {
    id: number;
    documentNumber: string;
    sourceGudangId: number;
    destGudangId: number;
    notes: string | null;
  },
  items: readonly {
    id: number;
    barangId: number;
    quantity: string;
    notes: string | null;
  }[],
  actor: TransferActor
): Promise<void> {
  if (items.length === 0) {
    throw new TransferStokError(
      "Transfer Stok harus memiliki minimal satu baris barang.",
      400
    );
  }

  // Post both TRANSFER_KELUAR (source) and TRANSFER_MASUK (dest) in a single
  // postWarehouseMutationsInTx call so deterministic (barang_id, gudang_id, (gudang_id, barang_id))
  // locking prevents deadlocks across concurrent opposite-direction transfers.
  const lines = items.flatMap((item) => {
    const qtyCents = parseDecimalToCents(String(item.quantity));
    const note =
      item.notes ?? transfer.notes ?? `Transfer Stok ${transfer.documentNumber}`;
    const transferCostKey = `trf-${transfer.id}-item-${item.id}`;
    return [
      {
        gudangId: transfer.sourceGudangId,
        barangId: item.barangId,
        type: "TRANSFER_KELUAR" as const,
        quantityDeltaCents: -qtyCents,
        transferCostKey,
        note,
        documentNumber: transfer.documentNumber,
        documentType: "TRF",
        documentId: transfer.id,
      },
      {
        gudangId: transfer.destGudangId,
        barangId: item.barangId,
        type: "TRANSFER_MASUK" as const,
        quantityDeltaCents: qtyCents,
        transferCostKey,
        note,
        documentNumber: transfer.documentNumber,
        documentType: "TRF",
        documentId: transfer.id,
      },
    ];
  });

  const posted = await postWarehouseMutationsInTx(tx, {
    userId: actor.id,
    lines,
  });

  for (let i = 0; i < items.length; i++) {
    const lineItem = items[i]!;
    const keluarMutasi = posted.mutasi[i * 2]!;
    const masukMutasi = posted.mutasi[i * 2 + 1]!;
    await tx
      .update(transferStokItems)
      .set({
        unitCost: keluarMutasi.unitCost,
        mutasiKeluarId: keluarMutasi.id,
        mutasiMasukId: masukMutasi.id,
      })
      .where(eq(transferStokItems.id, lineItem.id));
  }

  const now = new Date();
  await tx
    .update(transferStok)
    .set({
      mode: "TERIMA_LANGSUNG",
      status: "DITERIMA",
      dispatchedBy: actor.id,
      dispatchedAt: now,
      receivedBy: actor.id,
      receivedAt: now,
      updatedAt: now,
    })
    .where(eq(transferStok.id, transfer.id));
}

export async function getTransferStokDetail(
  db: AppDatabase,
  id: number
): Promise<TransferStokDetailView | null> {
  const [header] = await db
    .select()
    .from(transferStok)
    .where(eq(transferStok.id, id))
    .limit(1);

  if (!header) {
    return null;
  }

  const userIds = Array.from(
    new Set(
      [
        header.createdBy,
        header.dispatchedBy,
        header.receivedBy,
        header.cancelledBy,
        header.voidedBy,
      ].filter((v): v is number => v !== null)
    )
  );

  const [warehouseRows, userRows, lineRows, mutasiRows] = await Promise.all([
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
      })
      .from(gudang)
      .where(inArray(gudang.id, [header.sourceGudangId, header.destGudangId])),
    userIds.length > 0
      ? db
          .select({
            id: users.id,
            username: users.username,
            namaLengkap: users.namaLengkap,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
    db
      .select({
        id: transferStokItems.id,
        transferStokId: transferStokItems.transferStokId,
        barangId: transferStokItems.barangId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        quantity: transferStokItems.quantity,
        notes: transferStokItems.notes,
        mutasiKeluarId: transferStokItems.mutasiKeluarId,
        mutasiMasukId: transferStokItems.mutasiMasukId,
      })
      .from(transferStokItems)
      .innerJoin(barang, eq(transferStokItems.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(transferStokItems.transferStokId, header.id))
      .orderBy(asc(transferStokItems.id)),
    db
      .select({
        id: mutasiStok.id,
        gudangId: mutasiStok.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
        barangId: mutasiStok.barangId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        type: mutasiStok.type,
        quantityDelta: mutasiStok.quantityDelta,
        resultingBalance: mutasiStok.resultingBalance,
        note: mutasiStok.note,
        referenceMutasiId: mutasiStok.referenceMutasiId,
        dibuatOlehUsername: users.username,
        dibuatOlehNama: users.namaLengkap,
        createdAt: mutasiStok.createdAt,
      })
      .from(mutasiStok)
      .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
      .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
      .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
      .where(
        and(
          eq(mutasiStok.documentType, "TRF"),
          eq(mutasiStok.documentId, header.id)
        )
      )
      .orderBy(asc(mutasiStok.id)),
  ]);

  const barangIds = lineRows.map((l) => l.barangId);
  const sourceStockRows =
    barangIds.length > 0
      ? await db
          .select({
            barangId: stokGudang.barangId,
            sisaStok: stokGudang.sisaStok,
          })
          .from(stokGudang)
          .where(
            and(
              eq(stokGudang.gudangId, header.sourceGudangId),
              inArray(stokGudang.barangId, barangIds)
            )
          )
      : [];

  const sourceStockByBarang = new Map(
    sourceStockRows.map((r) => [r.barangId, String(r.sisaStok)])
  );
  const gdgById = new Map(warehouseRows.map((w) => [w.id, w]));
  const userNameById = new Map(
    userRows.map((u) => [u.id, u.namaLengkap?.trim() || u.username])
  );

  const srcGdg = gdgById.get(header.sourceGudangId);
  const dstGdg = gdgById.get(header.destGudangId);

  let totalCents = 0;
  const items: TransferStokLineView[] = lineRows.map((row) => {
    totalCents += parseDecimalToCents(String(row.quantity));
    return {
      id: row.id,
      transferStokId: row.transferStokId,
      barangId: row.barangId,
      kodeSku: row.kodeSku,
      namaBarang: row.namaBarang,
      satuanName: row.satuanName,
      quantity: String(row.quantity),
      notes: row.notes,
      mutasiKeluarId: row.mutasiKeluarId,
      mutasiMasukId: row.mutasiMasukId,
      sourceAvailableStok: sourceStockByBarang.get(row.barangId) ?? "0.00",
    };
  });

  const mutasiEntries: TransferStokMutasiView[] = mutasiRows.map((m) => ({
    id: m.id,
    gudangId: m.gudangId,
    gudangKode: m.gudangKode,
    gudangNama: m.gudangNama,
    barangId: m.barangId,
    kodeSku: m.kodeSku,
    namaBarang: m.namaBarang,
    type: m.type,
    quantityDelta: String(m.quantityDelta),
    resultingBalance: String(m.resultingBalance),
    note: m.note,
    referenceMutasiId: m.referenceMutasiId,
    dibuatOlehName: m.dibuatOlehNama?.trim() || m.dibuatOlehUsername,
    createdAt: m.createdAt.toISOString(),
  }));

  return {
    id: header.id,
    documentNumber: header.documentNumber,
    sourceGudangId: header.sourceGudangId,
    sourceGudangKode: srcGdg?.kodeGudang ?? "-",
    sourceGudangNama: srcGdg?.namaGudang ?? "-",
    destGudangId: header.destGudangId,
    destGudangKode: dstGdg?.kodeGudang ?? "-",
    destGudangNama: dstGdg?.namaGudang ?? "-",
    mode: header.mode as TransferMode,
    status: header.status as TransferStatus,
    submittedBy: header.submittedBy,
    submittedAt: header.submittedAt ? header.submittedAt.toISOString() : null,
    rejectedReason: header.rejectedReason,
    revisionCount: header.revisionCount,
    notes: header.notes,
    itemCount: items.length,
    totalQuantity: formatCentsToDecimal(totalCents),
    createdBy: header.createdBy,
    createdByName: userNameById.get(header.createdBy) ?? "-",
    dispatchedBy: header.dispatchedBy,
    dispatchedByName: header.dispatchedBy
      ? (userNameById.get(header.dispatchedBy) ?? "-")
      : null,
    dispatchedAt: header.dispatchedAt ? header.dispatchedAt.toISOString() : null,
    receivedBy: header.receivedBy,
    receivedByName: header.receivedBy
      ? (userNameById.get(header.receivedBy) ?? "-")
      : null,
    receivedAt: header.receivedAt ? header.receivedAt.toISOString() : null,
    cancelledBy: header.cancelledBy,
    cancelledByName: header.cancelledBy
      ? (userNameById.get(header.cancelledBy) ?? "-")
      : null,
    cancelledAt: header.cancelledAt ? header.cancelledAt.toISOString() : null,
    cancelNote: header.cancelNote,
    voidedBy: header.voidedBy,
    voidedByName: header.voidedBy
      ? (userNameById.get(header.voidedBy) ?? "-")
      : null,
    voidedAt: header.voidedAt ? header.voidedAt.toISOString() : null,
    voidNote: header.voidNote,
    createdAt: header.createdAt.toISOString(),
    updatedAt: header.updatedAt.toISOString(),
    items,
    mutasiEntries,
  };
}

export interface ListTransferStokOptions {
  q?: string;
  status?: string;
  sourceGudangId?: number;
  destGudangId?: number;
  page?: number;
  pageSize?: number;
}

export async function listTransferStok(
  db: AppDatabase,
  options: ListTransferStokOptions = {}
): Promise<{
  items: TransferStokSummaryView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  defaultTransferMode: TransferMode;
}> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 20));
  const q = (options.q ?? "").trim();

  const conditions = [];
  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(transferStok.documentNumber, pattern),
        ilike(transferStok.notes, pattern)
      )!
    );
  }
  if (
    options.status &&
    options.status !== "ALL" &&
    (TRANSFER_STATUSES as readonly string[]).includes(options.status)
  ) {
    conditions.push(eq(transferStok.status, options.status));
  }
  if (options.sourceGudangId) {
    conditions.push(eq(transferStok.sourceGudangId, options.sourceGudangId));
  }
  if (options.destGudangId) {
    conditions.push(eq(transferStok.destGudangId, options.destGudangId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRes, rows, settings] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(transferStok)
      .where(whereClause),
    db
      .select()
      .from(transferStok)
      .where(whereClause)
      .orderBy(desc(transferStok.createdAt), desc(transferStok.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    getGudangSettings(db),
  ]);

  const total = countRes[0]?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  if (rows.length === 0) {
    return {
      items: [],
      total,
      page,
      pageSize,
      totalPages,
      defaultTransferMode: settings.defaultTransferMode,
    };
  }

  const transferIds = rows.map((r) => r.id);
  const warehouseIds = Array.from(
    new Set(rows.flatMap((r) => [r.sourceGudangId, r.destGudangId]))
  );
  const userIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [
          r.createdBy,
          r.dispatchedBy,
          r.receivedBy,
          r.cancelledBy,
          r.voidedBy,
        ])
        .filter((v): v is number => v !== null)
    )
  );

  const [warehouseRows, userRows, aggRows] = await Promise.all([
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
      })
      .from(gudang)
      .where(inArray(gudang.id, warehouseIds)),
    userIds.length > 0
      ? db
          .select({
            id: users.id,
            username: users.username,
            namaLengkap: users.namaLengkap,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
    db
      .select({
        transferStokId: transferStokItems.transferStokId,
        itemCount: sql<number>`count(*)::int`,
        totalQuantity: sql<string>`COALESCE(SUM(${transferStokItems.quantity}), 0)::numeric(12, 2)::text`,
      })
      .from(transferStokItems)
      .where(inArray(transferStokItems.transferStokId, transferIds))
      .groupBy(transferStokItems.transferStokId),
  ]);

  const gdgById = new Map(warehouseRows.map((w) => [w.id, w]));
  const userNameById = new Map(
    userRows.map((u) => [u.id, u.namaLengkap?.trim() || u.username])
  );
  const aggByTransferId = new Map(aggRows.map((a) => [a.transferStokId, a]));

  const items: TransferStokSummaryView[] = rows.map((row) => {
    const src = gdgById.get(row.sourceGudangId);
    const dst = gdgById.get(row.destGudangId);
    const agg = aggByTransferId.get(row.id);
    return {
      id: row.id,
      documentNumber: row.documentNumber,
      sourceGudangId: row.sourceGudangId,
      sourceGudangKode: src?.kodeGudang ?? "-",
      sourceGudangNama: src?.namaGudang ?? "-",
      destGudangId: row.destGudangId,
      destGudangKode: dst?.kodeGudang ?? "-",
      destGudangNama: dst?.namaGudang ?? "-",
      mode: row.mode as TransferMode,
      status: row.status as TransferStatus,
      notes: row.notes,
      itemCount: agg?.itemCount ?? 0,
      totalQuantity: agg?.totalQuantity ?? "0.00",
      createdBy: row.createdBy,
      createdByName: userNameById.get(row.createdBy) ?? "-",
      dispatchedBy: row.dispatchedBy,
      dispatchedByName: row.dispatchedBy
        ? (userNameById.get(row.dispatchedBy) ?? "-")
        : null,
      dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
      receivedBy: row.receivedBy,
      receivedByName: row.receivedBy
        ? (userNameById.get(row.receivedBy) ?? "-")
        : null,
      receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
      cancelledBy: row.cancelledBy,
      cancelledByName: row.cancelledBy
        ? (userNameById.get(row.cancelledBy) ?? "-")
        : null,
      cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
      cancelNote: row.cancelNote,
      voidedBy: row.voidedBy,
      voidedByName: row.voidedBy
        ? (userNameById.get(row.voidedBy) ?? "-")
        : null,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      voidNote: row.voidNote,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
    defaultTransferMode: settings.defaultTransferMode,
  };
}

export async function createTransferStok(
  db: AppDatabase,
  input: TransferStokCreateInput,
  actor: TransferActor
): Promise<TransferStokDetailView> {
  const defaultMode =
    input.mode ?? (await getGudangSettings(db)).defaultTransferMode;
  const effectiveMode: TransferMode =
    input.action === "TERIMA_LANGSUNG" ? "TERIMA_LANGSUNG" : defaultMode;
  const approvalSettings = await getInventarisApprovalSettings(db);

  const createdId = await db.transaction(async (tx) => {
    await validateActiveWarehousesAndBarangInTx(
      tx,
      input.sourceGudangId,
      input.destGudangId,
      input.items.map((i) => i.barangId)
    );

    const { documentNumber } = await generateDocumentNumber(tx, "TRF");
    const now = new Date();

    const [header] = await tx
      .insert(transferStok)
      .values({
        documentNumber,
        sourceGudangId: input.sourceGudangId,
        destGudangId: input.destGudangId,
        mode: effectiveMode,
        status: "DRAFT",
        notes: input.notes ?? null,
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const insertedItems = await tx
      .insert(transferStokItems)
      .values(
        input.items.map((item) => ({
          transferStokId: header!.id,
          barangId: item.barangId,
          quantity: item.quantity,
          notes: item.notes ?? null,
        }))
      )
      .returning();

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "TRANSFER_CREATE",
        entityType: "TRF",
        entityId: header!.id,
        documentNumber,
        details: `Buat Transfer Stok ${documentNumber} (${insertedItems.length} baris barang).`,
      },
      tx
    );

    if (input.action === "DISPATCH" || input.action === "TERIMA_LANGSUNG") {
      if (approvalSettings.requireTransferApproval) {
        await tx
          .update(transferStok)
          .set({
            status: "MENUNGGU_PERSETUJUAN",
            submittedBy: actor.id,
            submittedAt: now,
            rejectedReason: null,
            updatedAt: now,
          })
          .where(eq(transferStok.id, header!.id));

        await createApprovalRequestInTx(tx, {
          documentType: "TRF",
          documentId: header!.id,
          documentNumber,
          submittedBy: actor.id,
          gudangId: input.sourceGudangId,
          note: input.notes ?? null,
          isResubmission: false,
        });
      } else if (input.action === "DISPATCH") {
        await dispatchInTx(tx, header!, insertedItems, actor);
      } else {
        await terimaLangsungInTx(tx, header!, insertedItems, actor);
      }
    }

    return header!.id;
  });

  const detail = await getTransferStokDetail(db, createdId);
  return detail!;
}

export async function updateTransferStokDraft(
  db: AppDatabase,
  id: number,
  input: TransferStokUpdateInput
): Promise<TransferStokDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{ id: number; status: string; mode: string }>(
      sql`SELECT id, status, mode FROM transfer_stok WHERE id = ${id} FOR UPDATE`
    );
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "DITOLAK") {
      throw new TransferStokError(
        existing.status === "MENUNGGU_PERSETUJUAN"
          ? "Dokumen Transfer Stok sedang menunggu persetujuan. Tarik kembali terlebih dahulu untuk mengubah."
          : "Hanya dokumen Transfer Stok berstatus Draft atau Ditolak yang dapat diubah.",
        409
      );
    }

    await validateActiveWarehousesAndBarangInTx(
      tx,
      input.sourceGudangId,
      input.destGudangId,
      input.items.map((i) => i.barangId)
    );

    await tx
      .update(transferStok)
      .set({
        sourceGudangId: input.sourceGudangId,
        destGudangId: input.destGudangId,
        mode: input.mode ?? existing.mode,
        notes: input.notes ?? null,
        updatedAt: new Date(),
      })
      .where(eq(transferStok.id, id));

    await tx
      .delete(transferStokItems)
      .where(eq(transferStokItems.transferStokId, id));

    await tx.insert(transferStokItems).values(
      input.items.map((item) => ({
        transferStokId: id,
        barangId: item.barangId,
        quantity: item.quantity,
        notes: item.notes ?? null,
      }))
    );
  });

  const detail = await getTransferStokDetail(db, id);
  return detail!;
}

export async function executeDispatchTransferInTx(
  tx: LedgerTx,
  id: number,
  actor: TransferActor,
  options: { directReceive?: boolean; allowedStatuses?: readonly string[] } = {}
): Promise<void> {
  const allowedStatuses = options.allowedStatuses ?? ["DRAFT", "DITOLAK"];

  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    source_gudang_id: number;
    dest_gudang_id: number;
    mode: string;
    status: string;
    notes: string | null;
  }>(sql`
    SELECT id, document_number, source_gudang_id, dest_gudang_id, mode, status, notes
    FROM transfer_stok
    WHERE id = ${id}
    FOR UPDATE
  `);

  const existing = lockRes.rows[0];
  if (!existing) {
    throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
  }
  if (!allowedStatuses.includes(existing.status)) {
    throw new TransferStokError(
      "Status dokumen Transfer Stok tidak mengizinkan pengiriman.",
      409
    );
  }

  const items = await tx
    .select({
      id: transferStokItems.id,
      barangId: transferStokItems.barangId,
      quantity: transferStokItems.quantity,
      notes: transferStokItems.notes,
    })
    .from(transferStokItems)
    .where(eq(transferStokItems.transferStokId, id))
    .orderBy(asc(transferStokItems.id));

  const header = {
    id: existing.id,
    documentNumber: existing.document_number,
    sourceGudangId: existing.source_gudang_id,
    destGudangId: existing.dest_gudang_id,
    notes: existing.notes,
  };

  if (options.directReceive) {
    await terimaLangsungInTx(tx as TransferTx, header, items, actor);
    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "TRANSFER_RECEIVE",
        entityType: "TRF",
        entityId: header.id,
        documentNumber: header.documentNumber,
        details: `Transfer Stok ${header.documentNumber} diterima langsung.`,
      },
      tx
    );
  } else {
    await dispatchInTx(tx as TransferTx, header, items, actor);
    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "TRANSFER_DISPATCH",
        entityType: "TRF",
        entityId: header.id,
        documentNumber: header.documentNumber,
        details: `Pengiriman Transfer Stok ${header.documentNumber} dimulai.`,
      },
      tx
    );
  }
}

export async function dispatchTransferStok(
  db: AppDatabase,
  id: number,
  actor: TransferActor,
  options: { directReceive: boolean }
): Promise<TransferStokDetailView> {
  const approvalSettings = await getInventarisApprovalSettings(db);

  await db.transaction(async (tx) => {
    if (!approvalSettings.requireTransferApproval) {
      await executeDispatchTransferInTx(tx, id, actor, {
        directReceive: options.directReceive,
      });
      return;
    }

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      source_gudang_id: number;
      status: string;
      notes: string | null;
      revision_count: number;
    }>(sql`
      SELECT id, document_number, source_gudang_id, status, notes, revision_count
      FROM transfer_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "DITOLAK") {
      throw new TransferStokError(
        "Hanya dokumen Transfer Stok berstatus Draft atau Ditolak yang dapat diajukan.",
        409
      );
    }

    const items = await tx
      .select({ id: transferStokItems.id })
      .from(transferStokItems)
      .where(eq(transferStokItems.transferStokId, id));
    if (items.length === 0) {
      throw new TransferStokError(
        "Transfer Stok harus memiliki minimal satu baris barang.",
        400
      );
    }

    const isResubmission = existing.status === "DITOLAK";
    const now = new Date();
    await tx
      .update(transferStok)
      .set({
        status: "MENUNGGU_PERSETUJUAN",
        submittedBy: actor.id,
        submittedAt: now,
        rejectedReason: null,
        revisionCount: isResubmission
          ? existing.revision_count + 1
          : existing.revision_count,
        updatedAt: now,
      })
      .where(eq(transferStok.id, id));

    await createApprovalRequestInTx(tx, {
      documentType: "TRF",
      documentId: existing.id,
      documentNumber: existing.document_number,
      submittedBy: actor.id,
      gudangId: existing.source_gudang_id,
      note: existing.notes,
      isResubmission,
    });
  });

  const detail = await getTransferStokDetail(db, id);
  return detail!;
}

export async function withdrawTransferStok(
  db: AppDatabase,
  id: number,
  actor: TransferActor & { isSuperAdmin?: boolean },
  note?: string | null
): Promise<TransferStokDetailView> {
  await db.transaction(async (tx) => {
    // Lock persetujuan_requests before document row to match persetujuan.ts lock order (ADR-0002)
    try {
      await withdrawActiveApprovalInTx(tx, {
        documentType: "TRF",
        documentId: id,
        actor,
        note,
      });
    } catch (err) {
      if (err instanceof PersetujuanError) {
        throw new TransferStokError(err.message, err.status);
      }
      throw err;
    }

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM transfer_stok
      WHERE id = ${id}
      FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
    }
    if (existing.status !== "MENUNGGU_PERSETUJUAN") {
      throw new TransferStokError(
        "Hanya dokumen Transfer Stok berstatus Menunggu Persetujuan yang dapat ditarik kembali.",
        409
      );
    }

    await tx
      .update(transferStok)
      .set({
        status: "DRAFT",
        updatedAt: new Date(),
      })
      .where(eq(transferStok.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "TRANSFER_WITHDRAW",
        entityType: "TRF",
        entityId: existing.id,
        documentNumber: existing.document_number,
        details: `Penarikan pengajuan Transfer Stok ${existing.document_number}.`,
      },
      tx
    );
  });

  const detail = await getTransferStokDetail(db, id);
  return detail!;
}

export async function receiveTransferStok(
  db: AppDatabase,
  id: number,
  actor: TransferActor
): Promise<TransferStokDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      dest_gudang_id: number;
      status: string;
      notes: string | null;
    }>(sql`
      SELECT id, document_number, dest_gudang_id, status, notes
      FROM transfer_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
    }
    if (existing.status !== "DALAM_PERJALANAN") {
      throw new TransferStokError(
        "Hanya dokumen Transfer Stok berstatus Dalam Perjalanan yang dapat diterima.",
        409
      );
    }

    const items = await tx
      .select({
        id: transferStokItems.id,
        barangId: transferStokItems.barangId,
        quantity: transferStokItems.quantity,
        unitCost: transferStokItems.unitCost,
        notes: transferStokItems.notes,
      })
      .from(transferStokItems)
      .where(eq(transferStokItems.transferStokId, id))
      .orderBy(asc(transferStokItems.id));

    if (items.length === 0) {
      throw new TransferStokError(
        "Transfer Stok tidak memiliki baris barang untuk diterima.",
        400
      );
    }

    const lines = items.map((item) => ({
      gudangId: existing.dest_gudang_id,
      barangId: item.barangId,
      type: "TRANSFER_MASUK" as const,
      quantityDeltaCents: parseDecimalToCents(String(item.quantity)),
      unitCostMicro:
        item.unitCost !== null
          ? parseUnitCostToMicro(String(item.unitCost))
          : null,
      note:
        item.notes ?? existing.notes ?? `Penerimaan Transfer Stok ${existing.document_number}`,
      documentNumber: existing.document_number,
      documentType: "TRF",
      documentId: existing.id,
    }));

    const posted = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines,
    });

    for (let i = 0; i < items.length; i++) {
      const lineItem = items[i]!;
      const masukMutasi = posted.mutasi[i]!;
      await tx
        .update(transferStokItems)
        .set({ mutasiMasukId: masukMutasi.id })
        .where(eq(transferStokItems.id, lineItem.id));
    }

    const now = new Date();
    await tx
      .update(transferStok)
      .set({
        status: "DITERIMA",
        receivedBy: actor.id,
        receivedAt: now,
        updatedAt: now,
      })
      .where(eq(transferStok.id, existing.id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "TRANSFER_RECEIVE",
        entityType: "TRF",
        entityId: existing.id,
        documentNumber: existing.document_number,
        details: `Penerimaan Transfer Stok ${existing.document_number} selesai.`,
      },
      tx
    );
  });

  const detail = await getTransferStokDetail(db, id);
  return detail!;
}

export async function cancelTransferStok(
  db: AppDatabase,
  id: number,
  note: string | null,
  actor: TransferActor,
  options?: {
    allowDraftCancel?: boolean;
    allowInTransitCancel?: boolean;
  }
): Promise<TransferStokDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM transfer_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
    }

    const now = new Date();
    if (existing.status === "DRAFT" || existing.status === "DITOLAK") {
      if (options?.allowDraftCancel === false) {
        throw new TransferStokError(
          "Akses ditolak. Anda tidak memiliki izin untuk membatalkan Draft Transfer Stok.",
          403
        );
      }

      await tx
        .update(transferStok)
        .set({
          status: "DIBATALKAN",
          cancelledBy: actor.id,
          cancelledAt: now,
          cancelNote: note,
          updatedAt: now,
        })
        .where(eq(transferStok.id, existing.id));

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "TRANSFER_CANCEL",
          entityType: "TRF",
          entityId: existing.id,
          documentNumber: existing.document_number,
          details: `Pembatalan Transfer Stok ${existing.document_number}.${note ? ` Catatan: ${note}` : ""}`,
        },
        tx
      );
      return;
    }

    if (existing.status === "DALAM_PERJALANAN") {
      if (options?.allowInTransitCancel === false) {
        throw new TransferStokError(
          "Akses ditolak. Anda tidak memiliki izin untuk membatalkan pengiriman Transfer Stok.",
          403
        );
      }

      const trimmedNote = (note ?? "").trim();
      if (!trimmedNote) {
        throw new TransferStokError(
          "Catatan pembatalan wajib diisi untuk Transfer Stok yang sedang Dalam Perjalanan.",
          400
        );
      }

      await voidDocumentMutationsInTx(tx, {
        documentType: "TRF",
        documentId: existing.id,
        note: trimmedNote,
        userId: actor.id,
        username: actor.username,
        auditDetails: `Pembatalan Transfer Stok ${existing.document_number} (Dalam Perjalanan). Catatan: ${trimmedNote}`,
      });

      await tx
        .update(transferStok)
        .set({
          status: "DIBATALKAN",
          cancelledBy: actor.id,
          cancelledAt: now,
          cancelNote: trimmedNote,
          updatedAt: now,
        })
        .where(eq(transferStok.id, existing.id));

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "TRANSFER_CANCEL",
          entityType: "TRF",
          entityId: existing.id,
          documentNumber: existing.document_number,
          details: `Pembatalan Transfer Stok ${existing.document_number} (Dalam Perjalanan). Catatan: ${trimmedNote}`,
        },
        tx
      );
      return;
    }

    throw new TransferStokError(
      "Hanya dokumen Transfer Stok berstatus Draft atau Dalam Perjalanan yang dapat dibatalkan.",
      409
    );
  });

  const detail = await getTransferStokDetail(db, id);
  return detail!;
}

export async function voidTransferStok(
  db: AppDatabase,
  id: number,
  note: string,
  actor: TransferActor
): Promise<TransferStokDetailView> {
  const trimmedNote = note.trim();
  if (!trimmedNote) {
    throw new TransferStokError("Catatan VOID wajib diisi.", 400);
  }

  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM transfer_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new TransferStokError("Dokumen Transfer Stok tidak ditemukan.", 404);
    }
    if (existing.status !== "DITERIMA") {
      throw new TransferStokError(
        "Hanya dokumen Transfer Stok berstatus Diterima yang dapat di-VOID.",
        409
      );
    }

    await voidDocumentMutationsInTx(tx, {
      documentType: "TRF",
      documentId: existing.id,
      note: trimmedNote,
      userId: actor.id,
      username: actor.username,
      auditDetails: `VOID Transfer Stok ${existing.document_number} (atomic paired VOID). Catatan: ${trimmedNote}`,
    });

    const now = new Date();
    await tx
      .update(transferStok)
      .set({
        status: "VOID",
        voidedBy: actor.id,
        voidedAt: now,
        voidNote: trimmedNote,
        updatedAt: now,
      })
      .where(eq(transferStok.id, existing.id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "TRANSFER_VOID",
        entityType: "TRF",
        entityId: existing.id,
        documentNumber: existing.document_number,
        details: `VOID Transfer Stok ${existing.document_number}. Catatan: ${trimmedNote}`,
      },
      tx
    );
  });

  const detail = await getTransferStokDetail(db, id);
  return detail!;
}

export function transferErrorResponse(err: unknown): Response | null {
  if (err instanceof TransferStokError || err instanceof MutasiStokError) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: err.status,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}
