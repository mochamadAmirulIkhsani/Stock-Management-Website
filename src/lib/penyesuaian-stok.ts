import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  adjustmentReasons,
  barang,
  gudang,
  mutasiStok,
  penyesuaianStok,
  penyesuaianStokItems,
  satuan,
  stokGudang,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { generateDocumentNumber } from "@/lib/document-numbering";
import {
  formatCentsToDecimal,
  MutasiStokError,
  optionalUnitCostSchema,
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
import { parseUnitCostToMicro } from "@/lib/valuasi-stok-constants";
import {
  PENYESUAIAN_STATUSES,
  type PenyesuaianDetail,
  type PenyesuaianListItem,
  type PenyesuaianStatus,
} from "@/lib/penyesuaian-stok-constants";
import { escapeIlike } from "@/lib/sql-utils";

const MAX_NUMERIC_12_2_CENTS = 999999999999;

export class PenyesuaianStokError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PenyesuaianStokError";
    this.status = status;
  }
}

export const penyesuaianLineSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  quantityDelta: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^[+-]?\d+(\.\d{1,2})?$/.test(val), {
      message:
        "Perubahan jumlah harus berupa angka desimal valid (maksimal 2 angka di belakang koma).",
    })
    .refine((val) => parseDecimalToCents(val) !== 0, {
      message: "Perubahan jumlah tidak boleh bernilai 0.",
    })
    .refine((val) => Math.abs(parseDecimalToCents(val)) <= MAX_NUMERIC_12_2_CENTS, {
      message: "Perubahan jumlah melebihi batas maksimum.",
    })
    .transform((val) => formatCentsToDecimal(parseDecimalToCents(val))),
  unitCost: optionalUnitCostSchema,
  note: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan baris maksimal 500 karakter.",
    }),
});

export const penyesuaianDraftSchema = z
  .object({
    gudangId: z
      .number({ required_error: "Gudang wajib dipilih." })
      .int("ID gudang tidak valid.")
      .positive("ID gudang tidak valid."),
    reasonId: z
      .number({ required_error: "Alasan penyesuaian stok wajib dipilih." })
      .int("ID alasan tidak valid.")
      .positive("ID alasan tidak valid."),
    note: z
      .string({ required_error: "Catatan penyesuaian stok wajib diisi." })
      .trim()
      .min(1, "Catatan penyesuaian stok wajib diisi.")
      .max(500, "Catatan maksimal 500 karakter."),
    items: z
      .array(penyesuaianLineSchema)
      .min(1, "Minimal satu baris barang wajib diisi.")
      .max(200, "Maksimal 200 baris barang per dokumen."),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<number>();
    for (let i = 0; i < val.items.length; i++) {
      const bId = val.items[i]!.barangId;
      if (seen.has(bId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Setiap barang hanya boleh muncul satu kali dalam satu dokumen penyesuaian stok.",
          path: ["items", i, "barangId"],
        });
      }
      seen.add(bId);
    }
  });

export const penyesuaianVoidSchema = z.object({
  voidNote: z
    .string({ required_error: "Alasan VOID wajib diisi." })
    .trim()
    .min(1, "Alasan VOID wajib diisi.")
    .max(500, "Alasan VOID maksimal 500 karakter."),
});

export type PenyesuaianDraftInput = z.infer<typeof penyesuaianDraftSchema>;

export interface ListPenyesuaianFilters {
  q?: string;
  status?: string;
  gudangId?: number;
  reasonId?: number;
  page?: number;
  pageSize?: number;
}

export interface ListPenyesuaianResult {
  items: PenyesuaianListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listPenyesuaianStok(
  filters: ListPenyesuaianFilters = {},
  db: AppDatabase = getDb()
): Promise<ListPenyesuaianResult> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  const trimmedQ = (filters.q ?? "").trim();
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    conditions.push(
      or(
        ilike(penyesuaianStok.documentNumber, pattern),
        ilike(penyesuaianStok.note, pattern)
      )!
    );
  }

  if (
    filters.status &&
    (PENYESUAIAN_STATUSES as readonly string[]).includes(filters.status)
  ) {
    conditions.push(eq(penyesuaianStok.status, filters.status));
  }

  if (filters.gudangId) {
    conditions.push(eq(penyesuaianStok.gudangId, filters.gudangId));
  }

  if (filters.reasonId) {
    conditions.push(eq(penyesuaianStok.reasonId, filters.reasonId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(penyesuaianStok)
    .where(whereClause);

  const total = countRow?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      id: penyesuaianStok.id,
      documentNumber: penyesuaianStok.documentNumber,
      gudangId: penyesuaianStok.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      reasonId: penyesuaianStok.reasonId,
      reasonCode: adjustmentReasons.code,
      reasonName: adjustmentReasons.name,
      note: penyesuaianStok.note,
      status: penyesuaianStok.status,
      createdByUsername: users.username,
      createdAt: penyesuaianStok.createdAt,
      postedAt: penyesuaianStok.postedAt,
      voidedAt: penyesuaianStok.voidedAt,
      lineCount: sql<number>`(SELECT count(*)::int FROM penyesuaian_stok_items psi WHERE psi.penyesuaian_id = ${penyesuaianStok.id})`,
    })
    .from(penyesuaianStok)
    .innerJoin(gudang, eq(penyesuaianStok.gudangId, gudang.id))
    .innerJoin(
      adjustmentReasons,
      eq(penyesuaianStok.reasonId, adjustmentReasons.id)
    )
    .innerJoin(users, eq(penyesuaianStok.createdBy, users.id))
    .where(whereClause)
    .orderBy(desc(penyesuaianStok.createdAt), desc(penyesuaianStok.id))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows.map((row) => ({
      id: row.id,
      documentNumber: row.documentNumber,
      gudangId: row.gudangId,
      gudangKode: row.gudangKode,
      gudangNama: row.gudangNama,
      reasonId: row.reasonId,
      reasonCode: row.reasonCode,
      reasonName: row.reasonName,
      note: row.note,
      status: row.status as PenyesuaianStatus,
      lineCount: Number(row.lineCount ?? 0),
      createdByUsername: row.createdByUsername,
      createdAt: row.createdAt.toISOString(),
      postedAt: row.postedAt ? row.postedAt.toISOString() : null,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getPenyesuaianStokById(
  id: number,
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail | null> {
  const [header] = await db
    .select({
      id: penyesuaianStok.id,
      documentNumber: penyesuaianStok.documentNumber,
      gudangId: penyesuaianStok.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      reasonId: penyesuaianStok.reasonId,
      reasonCode: adjustmentReasons.code,
      reasonName: adjustmentReasons.name,
      note: penyesuaianStok.note,
      status: penyesuaianStok.status,
      submittedBy: penyesuaianStok.submittedBy,
      submittedAt: penyesuaianStok.submittedAt,
      rejectedReason: penyesuaianStok.rejectedReason,
      revisionCount: penyesuaianStok.revisionCount,
      postedAt: penyesuaianStok.postedAt,
      postedBy: penyesuaianStok.postedBy,
      voidNote: penyesuaianStok.voidNote,
      voidedAt: penyesuaianStok.voidedAt,
      voidedBy: penyesuaianStok.voidedBy,
      createdBy: penyesuaianStok.createdBy,
      createdAt: penyesuaianStok.createdAt,
      updatedAt: penyesuaianStok.updatedAt,
    })
    .from(penyesuaianStok)
    .innerJoin(gudang, eq(penyesuaianStok.gudangId, gudang.id))
    .innerJoin(
      adjustmentReasons,
      eq(penyesuaianStok.reasonId, adjustmentReasons.id)
    )
    .where(eq(penyesuaianStok.id, id))
    .limit(1);

  if (!header) {
    return null;
  }

  const userIds = Array.from(
    new Set(
      [header.createdBy, header.submittedBy, header.postedBy, header.voidedBy].filter(
        (uid): uid is number => typeof uid === "number"
      )
    )
  );
  const userRows =
    userIds.length > 0
      ? await db
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const usernameById = new Map(userRows.map((u) => [u.id, u.username]));

  const lineRows = await db
    .select({
      id: penyesuaianStokItems.id,
      barangId: penyesuaianStokItems.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      quantityDelta: penyesuaianStokItems.quantityDelta,
      unitCost: penyesuaianStokItems.unitCost,
      note: penyesuaianStokItems.note,
      mutasiId: penyesuaianStokItems.mutasiId,
      currentWarehouseStock: sql<string>`COALESCE(${stokGudang.sisaStok}, 0)::numeric(12, 2)::text`,
    })
    .from(penyesuaianStokItems)
    .innerJoin(barang, eq(penyesuaianStokItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .leftJoin(
      stokGudang,
      and(
        eq(stokGudang.gudangId, header.gudangId),
        eq(stokGudang.barangId, penyesuaianStokItems.barangId)
      )
    )
    .where(eq(penyesuaianStokItems.penyesuaianId, id))
    .orderBy(asc(penyesuaianStokItems.id));

  const mutationRows = await db
    .select({
      id: mutasiStok.id,
      barangId: mutasiStok.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      type: mutasiStok.type,
      quantityDelta: mutasiStok.quantityDelta,
      resultingBalance: mutasiStok.resultingBalance,
      note: mutasiStok.note,
      referenceMutasiId: mutasiStok.referenceMutasiId,
      createdAt: mutasiStok.createdAt,
    })
    .from(mutasiStok)
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .where(
      and(
        eq(mutasiStok.documentType, "ADJ"),
        eq(mutasiStok.documentId, id)
      )
    )
    .orderBy(asc(mutasiStok.id));

  return {
    id: header.id,
    documentNumber: header.documentNumber,
    gudangId: header.gudangId,
    gudangKode: header.gudangKode,
    gudangNama: header.gudangNama,
    reasonId: header.reasonId,
    reasonCode: header.reasonCode,
    reasonName: header.reasonName,
    note: header.note,
    status: header.status as PenyesuaianStatus,
    submittedAt: header.submittedAt ? header.submittedAt.toISOString() : null,
    submittedByUsername: header.submittedBy
      ? (usernameById.get(header.submittedBy) ?? null)
      : null,
    rejectedReason: header.rejectedReason ?? null,
    revisionCount: header.revisionCount,
    postedAt: header.postedAt ? header.postedAt.toISOString() : null,
    postedByUsername: header.postedBy
      ? (usernameById.get(header.postedBy) ?? null)
      : null,
    voidNote: header.voidNote,
    voidedAt: header.voidedAt ? header.voidedAt.toISOString() : null,
    voidedByUsername: header.voidedBy
      ? (usernameById.get(header.voidedBy) ?? null)
      : null,
    createdByUsername: usernameById.get(header.createdBy) ?? "unknown",
    createdAt: header.createdAt.toISOString(),
    updatedAt: header.updatedAt.toISOString(),
    items: lineRows.map((l) => ({
      id: l.id,
      barangId: l.barangId,
      kodeSku: l.kodeSku,
      namaBarang: l.namaBarang,
      satuanName: l.satuanName,
      quantityDelta: l.quantityDelta,
      unitCost: l.unitCost ?? null,
      note: l.note,
      mutasiId: l.mutasiId,
      currentWarehouseStock: l.currentWarehouseStock,
    })),
    mutations: mutationRows.map((m) => ({
      id: m.id,
      barangId: m.barangId,
      kodeSku: m.kodeSku,
      namaBarang: m.namaBarang,
      type: m.type,
      quantityDelta: m.quantityDelta,
      resultingBalance: m.resultingBalance,
      note: m.note,
      referenceMutasiId: m.referenceMutasiId,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

async function validateDraftReferences(
  tx: Pick<AppDatabase, "select">,
  input: PenyesuaianDraftInput
): Promise<void> {
  const [wh] = await tx
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      isArchived: gudang.isArchived,
    })
    .from(gudang)
    .where(eq(gudang.id, input.gudangId))
    .limit(1);

  if (!wh) {
    throw new PenyesuaianStokError("Gudang tidak ditemukan.", 404);
  }
  if (wh.isArchived) {
    throw new PenyesuaianStokError(
      `Gudang [${wh.kodeGudang}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  const [reason] = await tx
    .select({
      id: adjustmentReasons.id,
      name: adjustmentReasons.name,
      isActive: adjustmentReasons.isActive,
    })
    .from(adjustmentReasons)
    .where(eq(adjustmentReasons.id, input.reasonId))
    .limit(1);

  if (!reason) {
    throw new PenyesuaianStokError(
      "Alasan penyesuaian stok tidak ditemukan.",
      404
    );
  }
  if (!reason.isActive) {
    throw new PenyesuaianStokError(
      `Alasan penyesuaian '${reason.name}' sudah dinonaktifkan dan tidak dapat digunakan.`,
      400
    );
  }

  const barangIds = input.items.map((item) => item.barangId);
  const barangRows = await tx
    .select({
      id: barang.id,
      kodeSku: barang.kodeSku,
      isArchived: barang.isArchived,
    })
    .from(barang)
    .where(inArray(barang.id, barangIds));

  const byId = new Map(barangRows.map((b) => [b.id, b]));
  for (const bId of barangIds) {
    const found = byId.get(bId);
    if (!found) {
      throw new PenyesuaianStokError("Salah satu barang tidak ditemukan.", 404);
    }
    if (found.isArchived) {
      throw new PenyesuaianStokError(
        `Barang [${found.kodeSku}] sudah diarsipkan dan tidak dapat disesuaikan.`,
        409
      );
    }
  }
}

export async function createPenyesuaianDraft(
  input: PenyesuaianDraftInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail> {
  const createdId = await db.transaction(async (tx) => {
    await validateDraftReferences(tx, input);

    const { documentNumber } = await generateDocumentNumber(tx, "ADJ");

    const [created] = await tx
      .insert(penyesuaianStok)
      .values({
        documentNumber,
        gudangId: input.gudangId,
        reasonId: input.reasonId,
        note: input.note,
        status: "DRAFT",
        createdBy: actor.id,
      })
      .returning({ id: penyesuaianStok.id });

    await tx.insert(penyesuaianStokItems).values(
      input.items.map((line) => ({
        penyesuaianId: created!.id,
        barangId: line.barangId,
        quantityDelta: line.quantityDelta,
        unitCost: line.unitCost ?? null,
        note: line.note,
      }))
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PENYESUAIAN_CREATE",
        details: `Draft Penyesuaian Stok ${documentNumber} (${input.items.length} baris). Catatan: ${input.note}`,
      },
      tx
    );

    return created!.id;
  });

  const detail = await getPenyesuaianStokById(createdId, db);
  if (!detail) {
    throw new PenyesuaianStokError("Dokumen penyesuaian stok tidak ditemukan.", 404);
  }
  return detail;
}

export async function updatePenyesuaianDraft(
  id: number,
  input: PenyesuaianDraftInput,
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{ id: number; status: string }>(sql`
      SELECT id, status
      FROM penyesuaian_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok tidak ditemukan.",
        404
      );
    }
    if (existing.status !== "DRAFT" && existing.status !== "DITOLAK") {
      throw new PenyesuaianStokError(
        existing.status === "MENUNGGU_PERSETUJUAN"
          ? "Dokumen sedang menunggu persetujuan. Tarik kembali terlebih dahulu untuk mengubah."
          : "Hanya dokumen berstatus Draft atau Ditolak yang dapat diubah.",
        409
      );
    }

    await validateDraftReferences(tx, input);

    await tx
      .update(penyesuaianStok)
      .set({
        gudangId: input.gudangId,
        reasonId: input.reasonId,
        note: input.note,
        updatedAt: new Date(),
      })
      .where(eq(penyesuaianStok.id, id));

    await tx
      .delete(penyesuaianStokItems)
      .where(eq(penyesuaianStokItems.penyesuaianId, id));

    await tx.insert(penyesuaianStokItems).values(
      input.items.map((line) => ({
        penyesuaianId: id,
        barangId: line.barangId,
        quantityDelta: line.quantityDelta,
        unitCost: line.unitCost ?? null,
        note: line.note,
      }))
    );
  });

  const detail = await getPenyesuaianStokById(id, db);
  if (!detail) {
    throw new PenyesuaianStokError("Dokumen penyesuaian stok tidak ditemukan.", 404);
  }
  return detail;
}

export async function executePostPenyesuaianInTx(
  tx: LedgerTx,
  id: number,
  actor: { id: number; username: string },
  options?: { allowedStatuses?: readonly string[] }
): Promise<void> {
  const allowedStatuses = options?.allowedStatuses ?? ["DRAFT", "DITOLAK"];

  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    reason_id: number;
    note: string;
    status: string;
  }>(sql`
    SELECT id, document_number, gudang_id, reason_id, note, status
    FROM penyesuaian_stok
    WHERE id = ${id}
    FOR UPDATE
  `);

  const doc = lockRes.rows[0];
  if (!doc) {
    throw new PenyesuaianStokError(
      "Dokumen penyesuaian stok tidak ditemukan.",
      404
    );
  }
  if (!allowedStatuses.includes(doc.status)) {
    throw new PenyesuaianStokError(
      "Status dokumen penyesuaian stok tidak mengizinkan posting.",
      409
    );
  }

  const [reason] = await tx
    .select({
      id: adjustmentReasons.id,
      name: adjustmentReasons.name,
      isActive: adjustmentReasons.isActive,
    })
    .from(adjustmentReasons)
    .where(eq(adjustmentReasons.id, doc.reason_id))
    .limit(1);

  if (!reason || !reason.isActive) {
    throw new PenyesuaianStokError(
      "Alasan penyesuaian stok tidak aktif. Ubah alasan pada Draft sebelum posting.",
      400
    );
  }

  const lines = await tx
    .select({
      id: penyesuaianStokItems.id,
      barangId: penyesuaianStokItems.barangId,
      quantityDelta: penyesuaianStokItems.quantityDelta,
      unitCost: penyesuaianStokItems.unitCost,
      note: penyesuaianStokItems.note,
    })
    .from(penyesuaianStokItems)
    .where(eq(penyesuaianStokItems.penyesuaianId, id))
    .orderBy(asc(penyesuaianStokItems.id));

  if (lines.length === 0) {
    throw new PenyesuaianStokError(
      "Dokumen penyesuaian stok tidak memiliki baris barang.",
      400
    );
  }

  let postResult;
  try {
    postResult = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines: lines.map((line) => {
        const deltaCents = parseDecimalToCents(String(line.quantityDelta));
        return {
          gudangId: doc.gudang_id,
          barangId: line.barangId,
          type: "PENYESUAIAN",
          quantityDeltaCents: deltaCents,
          unitCostMicro:
            deltaCents > 0 && line.unitCost !== null
              ? parseUnitCostToMicro(String(line.unitCost))
              : null,
          note: line.note
            ? `${reason.name}: ${doc.note} (${line.note})`
            : `${reason.name}: ${doc.note}`,
          documentNumber: doc.document_number,
          documentType: "ADJ",
          documentId: doc.id,
        };
      }),
    });
  } catch (err) {
    if (err instanceof MutasiStokError) {
      throw new PenyesuaianStokError(err.message, err.status);
    }
    throw err;
  }

  for (let i = 0; i < lines.length; i++) {
    const createdMutasi = postResult.mutasi[i];
    if (createdMutasi) {
      await tx
        .update(penyesuaianStokItems)
        .set({ mutasiId: createdMutasi.id })
        .where(eq(penyesuaianStokItems.id, lines[i]!.id));
    }
  }

  const now = new Date();
  await tx
    .update(penyesuaianStok)
    .set({
      status: "SELESAI",
      postedAt: now,
      postedBy: actor.id,
      rejectedReason: null,
      updatedAt: now,
    })
    .where(eq(penyesuaianStok.id, id));

  await recordAuditLog(
    {
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "PENYESUAIAN_POST",
      details: `Posting Penyesuaian Stok ${doc.document_number} (${lines.length} baris, alasan: ${reason.name}).`,
    },
    tx
  );
}

export async function postPenyesuaianStok(
  id: number,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail> {
  const approvalSettings = await getInventarisApprovalSettings(db);

  await db.transaction(async (tx) => {
    if (!approvalSettings.requireAdjApproval) {
      await executePostPenyesuaianInTx(tx, id, actor);
      return;
    }

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      gudang_id: number;
      reason_id: number;
      note: string;
      status: string;
      revision_count: number;
    }>(sql`
      SELECT id, document_number, gudang_id, reason_id, note, status, revision_count
      FROM penyesuaian_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const doc = lockRes.rows[0];
    if (!doc) {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok tidak ditemukan.",
        404
      );
    }
    if (doc.status !== "DRAFT" && doc.status !== "DITOLAK") {
      throw new PenyesuaianStokError(
        "Hanya dokumen berstatus Draft atau Ditolak yang dapat diajukan.",
        409
      );
    }

    const lines = await tx
      .select({ id: penyesuaianStokItems.id })
      .from(penyesuaianStokItems)
      .where(eq(penyesuaianStokItems.penyesuaianId, id));
    if (lines.length === 0) {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok tidak memiliki baris barang.",
        400
      );
    }

    const isResubmission = doc.status === "DITOLAK";
    const now = new Date();
    await tx
      .update(penyesuaianStok)
      .set({
        status: "MENUNGGU_PERSETUJUAN",
        submittedBy: actor.id,
        submittedAt: now,
        rejectedReason: null,
        revisionCount: isResubmission
          ? doc.revision_count + 1
          : doc.revision_count,
        updatedAt: now,
      })
      .where(eq(penyesuaianStok.id, id));

    await createApprovalRequestInTx(tx, {
      documentType: "ADJ",
      documentId: doc.id,
      documentNumber: doc.document_number,
      submittedBy: actor.id,
      gudangId: doc.gudang_id,
      note: doc.note,
      isResubmission,
    });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PENYESUAIAN_SUBMIT",
        details: `Mengajukan Penyesuaian Stok ${doc.document_number} untuk persetujuan.`,
      },
      tx
    );
  });

  const detail = await getPenyesuaianStokById(id, db);
  if (!detail) {
    throw new PenyesuaianStokError("Dokumen penyesuaian stok tidak ditemukan.", 404);
  }
  return detail;
}

export async function withdrawPenyesuaianStok(
  id: number,
  actor: { id: number; username: string; isSuperAdmin?: boolean },
  note?: string | null,
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail> {
  await db.transaction(async (tx) => {
    // Lock persetujuan_requests before document row to match persetujuan.ts lock order (ADR-0002)
    try {
      await withdrawActiveApprovalInTx(tx, {
        documentType: "ADJ",
        documentId: id,
        actor,
        note,
      });
    } catch (err) {
      if (err instanceof PersetujuanError) {
        throw new PenyesuaianStokError(err.message, err.status);
      }
      throw err;
    }

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM penyesuaian_stok
      WHERE id = ${id}
      FOR UPDATE
    `);
    const doc = lockRes.rows[0];
    if (!doc) {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok tidak ditemukan.",
        404
      );
    }
    if (doc.status !== "MENUNGGU_PERSETUJUAN") {
      throw new PenyesuaianStokError(
        "Hanya dokumen berstatus Menunggu Persetujuan yang dapat ditarik kembali.",
        409
      );
    }

    await tx
      .update(penyesuaianStok)
      .set({
        status: "DRAFT",
        updatedAt: new Date(),
      })
      .where(eq(penyesuaianStok.id, id));
  });

  const detail = await getPenyesuaianStokById(id, db);
  if (!detail) {
    throw new PenyesuaianStokError("Dokumen penyesuaian stok tidak ditemukan.", 404);
  }
  return detail;
}

export async function cancelPenyesuaianDraft(
  id: number,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM penyesuaian_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const doc = lockRes.rows[0];
    if (!doc) {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok tidak ditemukan.",
        404
      );
    }
    if (doc.status !== "DRAFT" && doc.status !== "DITOLAK") {
      throw new PenyesuaianStokError(
        "Hanya dokumen berstatus Draft atau Ditolak yang dapat dibatalkan.",
        409
      );
    }

    const now = new Date();
    await tx
      .update(penyesuaianStok)
      .set({
        status: "DIBATALKAN",
        updatedAt: now,
      })
      .where(eq(penyesuaianStok.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PENYESUAIAN_CANCEL",
        details: `Membatalkan Draft Penyesuaian Stok ${doc.document_number}.`,
      },
      tx
    );
  });

  const detail = await getPenyesuaianStokById(id, db);
  if (!detail) {
    throw new PenyesuaianStokError("Dokumen penyesuaian stok tidak ditemukan.", 404);
  }
  return detail;
}

export async function voidPenyesuaianStok(
  id: number,
  voidNote: string,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PenyesuaianDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM penyesuaian_stok
      WHERE id = ${id}
      FOR UPDATE
    `);

    const doc = lockRes.rows[0];
    if (!doc) {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok tidak ditemukan.",
        404
      );
    }
    if (doc.status === "VOID") {
      throw new PenyesuaianStokError(
        "Dokumen penyesuaian stok ini sudah di-VOID.",
        409
      );
    }
    if (doc.status !== "SELESAI") {
      throw new PenyesuaianStokError(
        "Hanya dokumen berstatus Selesai yang dapat di-VOID.",
        409
      );
    }

    try {
      await voidDocumentMutationsInTx(tx, {
        documentType: "ADJ",
        documentId: doc.id,
        note: voidNote,
        userId: actor.id,
        username: actor.username,
        auditAction: "PENYESUAIAN_VOID",
        auditDetails: `VOID Penyesuaian Stok ${doc.document_number}. Alasan: ${voidNote}`,
      });
    } catch (err) {
      if (err instanceof MutasiStokError) {
        throw new PenyesuaianStokError(err.message, err.status);
      }
      throw err;
    }

    const now = new Date();
    await tx
      .update(penyesuaianStok)
      .set({
        status: "VOID",
        voidNote,
        voidedAt: now,
        voidedBy: actor.id,
        updatedAt: now,
      })
      .where(eq(penyesuaianStok.id, id));
  });

  const detail = await getPenyesuaianStokById(id, db);
  if (!detail) {
    throw new PenyesuaianStokError("Dokumen penyesuaian stok tidak ditemukan.", 404);
  }
  return detail;
}
