import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  barang,
  barangKeluar,
  barangKeluarItems,
  gudang,
  lokasiGudang,
  mutasiStok,
  pelanggan,
  satuan,
  stokGudang,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  BARANG_KELUAR_REASON_LABELS,
  BARANG_KELUAR_REASONS,
  BARANG_KELUAR_STATUSES,
  type BarangKeluarDetail,
  type BarangKeluarListItem,
  type BarangKeluarReason,
  type BarangKeluarStatus,
  type PelangganRiwayatResponse,
  type RiwayatPengeluaranRow,
} from "@/lib/barang-keluar-constants";
import { generateDocumentNumber } from "@/lib/document-numbering";
import {
  formatCentsToDecimal,
  MutasiStokError,
  parseDecimalToCents,
  postWarehouseMutationsInTx,
  voidDocumentMutationsInTx,
  type LedgerTx,
} from "@/lib/mutasi-stok";
import { escapeIlike } from "@/lib/sql-utils";
import {
  createApprovalRequestInTx,
  PersetujuanError,
  withdrawActiveApprovalInTx,
} from "@/lib/persetujuan-core";
import { getInventarisApprovalSettings } from "@/lib/system-settings";
import {
  formatCentsBigIntToDecimal,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

const MAX_NUMERIC_12_2_CENTS = 999999999999; // 9,999,999,999.99 * 100
const MAX_NUMERIC_14_2_CENTS = 99999999999999n; // 999,999,999,999.99 * 100

export class BarangKeluarError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "BarangKeluarError";
    this.status = status;
  }
}

export function computeSubtotalJual(
  quantityDecimal: string,
  hargaJualSatuanDecimal: string | null
): string | null {
  if (hargaJualSatuanDecimal === null) return null;
  const qtyCents = parseDecimalToCentsBigInt(quantityDecimal);
  const priceCents = parseDecimalToCentsBigInt(hargaJualSatuanDecimal);
  const raw = qtyCents * priceCents; // scale 10^4
  const roundedCents = (raw + 50n) / 100n;
  return formatCentsBigIntToDecimal(roundedCents);
}

const positiveQuantitySchema = z
  .union([z.string(), z.number()])
  .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
  .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
    message:
      "Jumlah harus berupa angka positif valid (maksimal 2 angka di belakang koma).",
  })
  .refine((val) => parseDecimalToCents(val) > 0, {
    message: "Jumlah harus lebih besar dari 0.",
  })
  .refine((val) => parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS, {
    message: "Jumlah melebihi batas maksimum.",
  })
  .transform((val) => formatCentsToDecimal(parseDecimalToCents(val)));

const optionalHargaJualSchema = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const str = typeof val === "number" ? String(val) : val.trim();
    return str === "" ? null : str;
  })
  .refine(
    (val) => val === null || /^\d+(\.\d{1,2})?$/.test(val),
    {
      message:
        "Harga jual satuan harus berupa angka non-negatif valid (maksimal 2 angka di belakang koma).",
    }
  )
  .refine(
    (val) => val === null || parseDecimalToCentsBigInt(val) <= MAX_NUMERIC_14_2_CENTS,
    {
      message: "Harga jual satuan melebihi batas maksimum.",
    }
  )
  .transform((val) =>
    val === null ? null : formatCentsBigIntToDecimal(parseDecimalToCentsBigInt(val))
  );

const optionalNullableIntIdSchema = z
  .union([z.number().int().positive(), z.null()])
  .optional()
  .transform((val) => (val === undefined ? null : val));

const optionalShortTextSchema = (maxLen: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= maxLen, {
      message: `${label} maksimal ${maxLen} karakter.`,
    });

export const barangKeluarLineSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  lokasiId: optionalNullableIntIdSchema,
  quantity: positiveQuantitySchema,
  hargaJualSatuan: optionalHargaJualSchema,
  notes: optionalShortTextSchema(500, "Catatan baris"),
});

const barangKeluarBaseObjectSchema = z.object({
  gudangId: z
    .number({ required_error: "Gudang asal wajib dipilih." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid."),
  reason: z.enum(BARANG_KELUAR_REASONS, {
    errorMap: () => ({ message: "Alasan pengeluaran tidak valid." }),
  }),
  pelangganId: optionalNullableIntIdSchema,
  issuedAt: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine(
      (val) => val === null || !Number.isNaN(new Date(val).getTime()),
      { message: "Tanggal pengeluaran tidak valid." }
    ),
  externalRef: optionalShortTextSchema(120, "Referensi eksternal"),
  notes: optionalShortTextSchema(1000, "Catatan header"),
  items: z
    .array(barangKeluarLineSchema)
    .min(1, "Minimal satu baris barang wajib diisi.")
    .max(200, "Maksimal 200 baris barang per dokumen."),
});

function validateReasonRules(
  val: {
    reason: BarangKeluarReason;
    pelangganId: number | null;
    notes: string | null;
  },
  ctx: z.RefinementCtx
) {
  if (val.reason === "PENJUALAN" && val.pelangganId === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "Pelanggan wajib dipilih untuk alasan Penjualan / Pengiriman Pelanggan.",
      path: ["pelangganId"],
    });
  }
  if (val.reason === "PEMAKAIAN_INTERNAL" && val.pelangganId !== null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Pelanggan tidak boleh diisi untuk alasan Pemakaian Internal.",
      path: ["pelangganId"],
    });
  }
  if (val.reason === "LAINNYA" && (!val.notes || val.notes.trim().length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Catatan header wajib diisi untuk alasan Pengeluaran Lainnya.",
      path: ["notes"],
    });
  }
}

export const barangKeluarDraftSchema =
  barangKeluarBaseObjectSchema.superRefine(validateReasonRules);

export const barangKeluarCreateSchema = barangKeluarBaseObjectSchema
  .extend({
    postImmediately: z.boolean().optional().default(false),
  })
  .superRefine(validateReasonRules);

export const barangKeluarCancelSchema = z.object({
  note: optionalShortTextSchema(500, "Catatan pembatalan"),
});

export const barangKeluarVoidSchema = z
  .object({
    note: z.string().optional(),
    voidNote: z.string().optional(),
  })
  .transform((val) => ({
    note: (val.note ?? val.voidNote ?? "").trim(),
  }))
  .refine((val) => val.note.length > 0, {
    message: "Alasan VOID wajib diisi.",
    path: ["note"],
  })
  .refine((val) => val.note.length <= 500, {
    message: "Alasan VOID maksimal 500 karakter.",
    path: ["note"],
  });

export type BarangKeluarDraftInput = z.infer<typeof barangKeluarDraftSchema>;
export type BarangKeluarCreateInput = z.infer<typeof barangKeluarCreateSchema>;

async function validateEntitiesInTx(
  tx: LedgerTx,
  input: Pick<BarangKeluarDraftInput, "gudangId" | "pelangganId" | "items">
): Promise<void> {
  const [gudangRow] = await tx
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      isArchived: gudang.isArchived,
    })
    .from(gudang)
    .where(eq(gudang.id, input.gudangId))
    .limit(1);

  if (!gudangRow) {
    throw new BarangKeluarError("Gudang asal tidak ditemukan.", 404);
  }
  if (gudangRow.isArchived) {
    throw new BarangKeluarError(
      `Gudang [${gudangRow.kodeGudang}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  if (input.pelangganId !== null) {
    const [pelangganRow] = await tx
      .select({
        id: pelanggan.id,
        kodePelanggan: pelanggan.kodePelanggan,
        isArchived: pelanggan.isArchived,
      })
      .from(pelanggan)
      .where(eq(pelanggan.id, input.pelangganId))
      .limit(1);

    if (!pelangganRow) {
      throw new BarangKeluarError("Pelanggan tidak ditemukan.", 404);
    }
    if (pelangganRow.isArchived) {
      throw new BarangKeluarError(
        `Pelanggan [${pelangganRow.kodePelanggan}] sudah diarsipkan dan tidak dapat dipilih.`,
        409
      );
    }
  }

  const uniqueBarangIds = Array.from(new Set(input.items.map((i) => i.barangId)));
  const barangRows = await tx
    .select({
      id: barang.id,
      kodeSku: barang.kodeSku,
      isArchived: barang.isArchived,
    })
    .from(barang)
    .where(inArray(barang.id, uniqueBarangIds));

  const barangMap = new Map(barangRows.map((b) => [b.id, b]));
  for (const bId of uniqueBarangIds) {
    const b = barangMap.get(bId);
    if (!b) {
      throw new BarangKeluarError("Barang tidak ditemukan.", 404);
    }
    if (b.isArchived) {
      throw new BarangKeluarError(
        `Barang [${b.kodeSku}] sudah diarsipkan dan tidak dapat dipilih.`,
        409
      );
    }
  }

  const uniqueLokasiIds = Array.from(
    new Set(
      input.items
        .map((i) => i.lokasiId)
        .filter((id): id is number => id !== null)
    )
  );
  if (uniqueLokasiIds.length > 0) {
    const lokasiRows = await tx
      .select({
        id: lokasiGudang.id,
        gudangId: lokasiGudang.gudangId,
        kodeLokasi: lokasiGudang.kodeLokasi,
      })
      .from(lokasiGudang)
      .where(inArray(lokasiGudang.id, uniqueLokasiIds));

    const lokasiMap = new Map(lokasiRows.map((l) => [l.id, l]));
    for (const lId of uniqueLokasiIds) {
      const loc = lokasiMap.get(lId);
      if (!loc) {
        throw new BarangKeluarError("Lokasi Gudang tidak ditemukan.", 404);
      }
      if (loc.gudangId !== input.gudangId) {
        throw new BarangKeluarError(
          `Lokasi Gudang [${loc.kodeLokasi}] tidak berada di dalam Gudang asal yang dipilih.`,
          400
        );
      }
    }
  }
}

export interface ListBarangKeluarFilters {
  q?: string;
  status?: string;
  gudangId?: number;
  pelangganId?: number;
  reason?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface ListBarangKeluarResult {
  items: BarangKeluarListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function parseDateFilterStart(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDateFilterEnd(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T23:59:59.999Z`)
    : new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function listBarangKeluar(
  filters: ListBarangKeluarFilters = {},
  db: AppDatabase = getDb()
): Promise<ListBarangKeluarResult> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  const trimmedQ = (filters.q ?? "").trim();
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    conditions.push(
      or(
        ilike(barangKeluar.documentNumber, pattern),
        ilike(barangKeluar.externalRef, pattern),
        ilike(barangKeluar.notes, pattern),
        ilike(pelanggan.namaPelanggan, pattern),
        ilike(pelanggan.kodePelanggan, pattern)
      )!
    );
  }

  if (
    filters.status &&
    (BARANG_KELUAR_STATUSES as readonly string[]).includes(filters.status)
  ) {
    conditions.push(eq(barangKeluar.status, filters.status));
  }

  if (filters.gudangId) {
    conditions.push(eq(barangKeluar.gudangId, filters.gudangId));
  }

  if (filters.pelangganId) {
    conditions.push(eq(barangKeluar.pelangganId, filters.pelangganId));
  }

  if (
    filters.reason &&
    (BARANG_KELUAR_REASONS as readonly string[]).includes(filters.reason)
  ) {
    conditions.push(eq(barangKeluar.reason, filters.reason));
  }

  const fromDate = parseDateFilterStart(filters.from);
  if (fromDate) {
    conditions.push(gte(barangKeluar.issuedAt, fromDate));
  }

  const toDate = parseDateFilterEnd(filters.to);
  if (toDate) {
    conditions.push(lte(barangKeluar.issuedAt, toDate));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(barangKeluar)
    .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
    .where(whereClause);

  const total = countRow?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      id: barangKeluar.id,
      documentNumber: barangKeluar.documentNumber,
      gudangId: barangKeluar.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      reason: barangKeluar.reason,
      pelangganId: barangKeluar.pelangganId,
      pelangganKode: pelanggan.kodePelanggan,
      pelangganNama: pelanggan.namaPelanggan,
      issuedAt: barangKeluar.issuedAt,
      externalRef: barangKeluar.externalRef,
      notes: barangKeluar.notes,
      status: barangKeluar.status,
      createdByUsername: users.username,
      createdAt: barangKeluar.createdAt,
      postedAt: barangKeluar.postedAt,
      cancelledAt: barangKeluar.cancelledAt,
      voidedAt: barangKeluar.voidedAt,
      lineCount: sql<number>`(SELECT count(*)::int FROM barang_keluar_items bki WHERE bki.barang_keluar_id = ${barangKeluar.id})`,
      totalQuantity: sql<string>`(SELECT COALESCE(SUM(bki.quantity), 0)::numeric(12, 2)::text FROM barang_keluar_items bki WHERE bki.barang_keluar_id = ${barangKeluar.id})`,
      totalNilaiJual: sql<string | null>`(SELECT CASE WHEN COUNT(bki.subtotal_jual) = 0 THEN NULL ELSE COALESCE(SUM(bki.subtotal_jual), 0)::numeric(18, 2)::text END FROM barang_keluar_items bki WHERE bki.barang_keluar_id = ${barangKeluar.id})`,
    })
    .from(barangKeluar)
    .innerJoin(gudang, eq(barangKeluar.gudangId, gudang.id))
    .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
    .innerJoin(users, eq(barangKeluar.createdBy, users.id))
    .where(whereClause)
    .orderBy(desc(barangKeluar.issuedAt), desc(barangKeluar.id))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows.map((r) => ({
      id: r.id,
      documentNumber: r.documentNumber,
      gudangId: r.gudangId,
      gudangKode: r.gudangKode,
      gudangNama: r.gudangNama,
      reason: r.reason as BarangKeluarReason,
      pelangganId: r.pelangganId,
      pelangganKode: r.pelangganKode,
      pelangganNama: r.pelangganNama,
      issuedAt: r.issuedAt.toISOString(),
      externalRef: r.externalRef,
      notes: r.notes,
      status: r.status as BarangKeluarStatus,
      lineCount: Number(r.lineCount ?? 0),
      totalQuantity: r.totalQuantity ?? "0.00",
      totalNilaiJual: r.totalNilaiJual ?? null,
      createdByUsername: r.createdByUsername,
      createdAt: r.createdAt.toISOString(),
      postedAt: r.postedAt ? r.postedAt.toISOString() : null,
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      voidedAt: r.voidedAt ? r.voidedAt.toISOString() : null,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getBarangKeluarById(
  id: number,
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail | null> {
  const [header] = await db
    .select({
      id: barangKeluar.id,
      documentNumber: barangKeluar.documentNumber,
      gudangId: barangKeluar.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      reason: barangKeluar.reason,
      pelangganId: barangKeluar.pelangganId,
      pelangganKode: pelanggan.kodePelanggan,
      pelangganNama: pelanggan.namaPelanggan,
      issuedAt: barangKeluar.issuedAt,
      externalRef: barangKeluar.externalRef,
      notes: barangKeluar.notes,
      status: barangKeluar.status,
      submittedBy: barangKeluar.submittedBy,
      submittedAt: barangKeluar.submittedAt,
      rejectedReason: barangKeluar.rejectedReason,
      revisionCount: barangKeluar.revisionCount,
      createdBy: barangKeluar.createdBy,
      postedBy: barangKeluar.postedBy,
      postedAt: barangKeluar.postedAt,
      cancelledBy: barangKeluar.cancelledBy,
      cancelledAt: barangKeluar.cancelledAt,
      cancelNote: barangKeluar.cancelNote,
      voidedBy: barangKeluar.voidedBy,
      voidedAt: barangKeluar.voidedAt,
      voidNote: barangKeluar.voidNote,
      createdAt: barangKeluar.createdAt,
      updatedAt: barangKeluar.updatedAt,
    })
    .from(barangKeluar)
    .innerJoin(gudang, eq(barangKeluar.gudangId, gudang.id))
    .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
    .where(eq(barangKeluar.id, id))
    .limit(1);

  if (!header) return null;

  const userIds = Array.from(
    new Set(
      [
        header.createdBy,
        header.postedBy,
        header.cancelledBy,
        header.voidedBy,
      ].filter((uid): uid is number => uid !== null)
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
      id: barangKeluarItems.id,
      barangId: barangKeluarItems.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      lokasiId: barangKeluarItems.lokasiId,
      lokasiKode: lokasiGudang.kodeLokasi,
      lokasiNama: lokasiGudang.namaLokasi,
      quantity: barangKeluarItems.quantity,
      hargaJualSatuan: barangKeluarItems.hargaJualSatuan,
      subtotalJual: barangKeluarItems.subtotalJual,
      notes: barangKeluarItems.notes,
      mutasiId: barangKeluarItems.mutasiId,
      unitCost: mutasiStok.unitCost,
      totalCostDelta: mutasiStok.totalCostDelta,
    })
    .from(barangKeluarItems)
    .innerJoin(barang, eq(barangKeluarItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .leftJoin(lokasiGudang, eq(barangKeluarItems.lokasiId, lokasiGudang.id))
    .leftJoin(mutasiStok, eq(barangKeluarItems.mutasiId, mutasiStok.id))
    .where(eq(barangKeluarItems.barangKeluarId, id))
    .orderBy(asc(barangKeluarItems.id));

  let totalQtyCents = 0n;
  let totalJualCents = 0n;
  let hasAnyPrice = false;

  for (const l of lineRows) {
    totalQtyCents += parseDecimalToCentsBigInt(l.quantity);
    if (l.subtotalJual !== null) {
      hasAnyPrice = true;
      totalJualCents += parseDecimalToCentsBigInt(l.subtotalJual);
    }
  }

  return {
    id: header.id,
    documentNumber: header.documentNumber,
    gudangId: header.gudangId,
    gudangKode: header.gudangKode,
    gudangNama: header.gudangNama,
    reason: header.reason as BarangKeluarReason,
    pelangganId: header.pelangganId,
    pelangganKode: header.pelangganKode,
    pelangganNama: header.pelangganNama,
    issuedAt: header.issuedAt.toISOString(),
    externalRef: header.externalRef,
    notes: header.notes,
    status: header.status as BarangKeluarStatus,
    submittedBy: header.submittedBy,
    submittedAt: header.submittedAt ? header.submittedAt.toISOString() : null,
    rejectedReason: header.rejectedReason,
    revisionCount: header.revisionCount,
    createdBy: header.createdBy,
    createdByUsername: usernameById.get(header.createdBy) ?? "—",
    postedBy: header.postedBy,
    postedByUsername: header.postedBy
      ? (usernameById.get(header.postedBy) ?? null)
      : null,
    postedAt: header.postedAt ? header.postedAt.toISOString() : null,
    cancelledBy: header.cancelledBy,
    cancelledByUsername: header.cancelledBy
      ? (usernameById.get(header.cancelledBy) ?? null)
      : null,
    cancelledAt: header.cancelledAt ? header.cancelledAt.toISOString() : null,
    cancelNote: header.cancelNote,
    voidedBy: header.voidedBy,
    voidedByUsername: header.voidedBy
      ? (usernameById.get(header.voidedBy) ?? null)
      : null,
    voidedAt: header.voidedAt ? header.voidedAt.toISOString() : null,
    voidNote: header.voidNote,
    createdAt: header.createdAt.toISOString(),
    updatedAt: header.updatedAt.toISOString(),
    totalQuantity: formatCentsBigIntToDecimal(totalQtyCents),
    totalNilaiJual: hasAnyPrice
      ? formatCentsBigIntToDecimal(totalJualCents)
      : null,
    items: lineRows.map((l) => ({
      id: l.id,
      barangId: l.barangId,
      kodeSku: l.kodeSku,
      namaBarang: l.namaBarang,
      satuanName: l.satuanName,
      lokasiId: l.lokasiId,
      lokasiKode: l.lokasiKode,
      lokasiNama: l.lokasiNama,
      quantity: l.quantity,
      hargaJualSatuan: l.hargaJualSatuan,
      subtotalJual: l.subtotalJual,
      notes: l.notes,
      mutasiId: l.mutasiId,
      unitCost: l.unitCost ?? null,
      totalCostDelta: l.totalCostDelta ?? null,
    })),
  };
}

async function computeBarangKeluarValueCentsInTx(
  tx: LedgerTx,
  gudangId: number,
  lines: readonly {
    barangId: number;
    quantity: string;
    subtotalJual: string | null;
  }[]
): Promise<bigint> {
  if (lines.length === 0) return 0n;
  const barangIds = Array.from(new Set(lines.map((l) => l.barangId)));
  const costRows = await tx
    .select({
      barangId: stokGudang.barangId,
      biayaRataRata: stokGudang.biayaRataRata,
    })
    .from(stokGudang)
    .where(
      and(
        eq(stokGudang.gudangId, gudangId),
        inArray(stokGudang.barangId, barangIds)
      )
    );
  const costByBarang = new Map(
    costRows.map((r) => [r.barangId, parseUnitCostToMicro(String(r.biayaRataRata))])
  );

  let totalCents = 0n;
  for (const line of lines) {
    const unitCostMicro = costByBarang.get(line.barangId) ?? 0n;
    if (unitCostMicro > 0n) {
      totalCents += mulQtyAndUnitCostToValueCents(
        parseDecimalToCentsBigInt(line.quantity),
        unitCostMicro
      );
    } else if (line.subtotalJual !== null) {
      totalCents += parseDecimalToCentsBigInt(line.subtotalJual);
    }
  }
  return totalCents;
}

export async function executePostBarangKeluarInTx(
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
    reason: string;
    pelanggan_id: number | null;
    notes: string | null;
    status: string;
  }>(sql`
    SELECT id, document_number, gudang_id, reason, pelanggan_id, notes, status
    FROM barang_keluar
    WHERE id = ${id}
    FOR UPDATE
  `);

  const header = lockRes.rows[0];
  if (!header) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  if (!allowedStatuses.includes(header.status)) {
    throw new BarangKeluarError(
      "Status dokumen Barang Keluar tidak mengizinkan posting.",
      409
    );
  }

  // Re-verify pelanggan active if present
  if (header.pelanggan_id !== null) {
    const [pelRow] = await tx
      .select({ id: pelanggan.id, kodePelanggan: pelanggan.kodePelanggan, isArchived: pelanggan.isArchived })
      .from(pelanggan)
      .where(eq(pelanggan.id, header.pelanggan_id))
      .limit(1);
    if (!pelRow) {
      throw new BarangKeluarError("Pelanggan tidak ditemukan.", 404);
    }
    if (pelRow.isArchived) {
      throw new BarangKeluarError(
        `Pelanggan [${pelRow.kodePelanggan}] sudah diarsipkan dan tidak dapat diposting.`,
        409
      );
    }
  }

  const lines = await tx
    .select()
    .from(barangKeluarItems)
    .where(eq(barangKeluarItems.barangKeluarId, id))
    .orderBy(asc(barangKeluarItems.id));

  if (lines.length === 0) {
    throw new BarangKeluarError(
      "Dokumen Barang Keluar tidak memiliki baris barang.",
      400
    );
  }

  const reasonLabel =
    BARANG_KELUAR_REASON_LABELS[header.reason as BarangKeluarReason] ??
    header.reason;

  try {
    const ledgerResult = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines: lines.map((line) => ({
        gudangId: header.gudang_id,
        barangId: line.barangId,
        lokasiId: line.lokasiId,
        type: "KELUAR",
        quantityDeltaCents: -parseDecimalToCents(line.quantity),
        note: line.notes ?? header.notes ?? reasonLabel,
        documentNumber: header.document_number,
        documentType: "OUT",
        documentId: header.id,
      })),
    });

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const mutasi = ledgerResult.mutasi[i]!;
      await tx
        .update(barangKeluarItems)
        .set({ mutasiId: mutasi.id })
        .where(eq(barangKeluarItems.id, line.id));
    }
  } catch (err) {
    if (err instanceof MutasiStokError) {
      throw new BarangKeluarError(err.message, err.status);
    }
    throw err;
  }

  const now = new Date();
  await tx
    .update(barangKeluar)
    .set({
      status: "TERPOSTING",
      postedBy: actor.id,
      postedAt: now,
      rejectedReason: null,
      updatedAt: now,
    })
    .where(eq(barangKeluar.id, id));

  await recordAuditLog(
    {
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "BARANG_KELUAR_POST",
      details: `Posting Barang Keluar ${header.document_number} (${lines.length} baris, alasan: ${header.reason})`,
    },
    tx
  );
}

async function submitOrPostBarangKeluarInTx(
  tx: LedgerTx,
  id: number,
  actor: { id: number; username: string },
  approvalSettings: {
    requireOutboundApproval: boolean;
    outboundApprovalThresholdIdr: number;
  }
): Promise<void> {
  if (!approvalSettings.requireOutboundApproval) {
    await executePostBarangKeluarInTx(tx, id, actor);
    return;
  }

  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    notes: string | null;
    status: string;
    revision_count: number;
  }>(sql`
    SELECT id, document_number, gudang_id, notes, status, revision_count
    FROM barang_keluar
    WHERE id = ${id}
    FOR UPDATE
  `);

  const header = lockRes.rows[0];
  if (!header) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  if (header.status !== "DRAFT" && header.status !== "DITOLAK") {
    throw new BarangKeluarError(
      "Hanya dokumen Barang Keluar berstatus Draft atau Ditolak yang dapat diajukan.",
      409
    );
  }

  const lines = await tx
    .select({
      barangId: barangKeluarItems.barangId,
      quantity: barangKeluarItems.quantity,
      subtotalJual: barangKeluarItems.subtotalJual,
    })
    .from(barangKeluarItems)
    .where(eq(barangKeluarItems.barangKeluarId, id));

  if (lines.length === 0) {
    throw new BarangKeluarError(
      "Dokumen Barang Keluar tidak memiliki baris barang.",
      400
    );
  }

  const docValueCents = await computeBarangKeluarValueCentsInTx(
    tx,
    header.gudang_id,
    lines
  );
  const thresholdCents = parseDecimalToCentsBigInt(
    String(approvalSettings.outboundApprovalThresholdIdr)
  );

  if (docValueCents < thresholdCents) {
    await executePostBarangKeluarInTx(tx, id, actor);
    return;
  }

  const isResubmission = header.status === "DITOLAK";
  const now = new Date();
  await tx
    .update(barangKeluar)
    .set({
      status: "MENUNGGU_PERSETUJUAN",
      submittedBy: actor.id,
      submittedAt: now,
      rejectedReason: null,
      revisionCount: isResubmission
        ? header.revision_count + 1
        : header.revision_count,
      updatedAt: now,
    })
    .where(eq(barangKeluar.id, id));

  await createApprovalRequestInTx(tx, {
    documentType: "OUT",
    documentId: header.id,
    documentNumber: header.document_number,
    submittedBy: actor.id,
    gudangId: header.gudang_id,
    summaryAmountIdr: formatCentsBigIntToDecimal(docValueCents),
    note: header.notes,
    isResubmission,
  });

  await recordAuditLog(
    {
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "BARANG_KELUAR_SUBMIT",
      details: `Mengajukan Barang Keluar ${header.document_number} untuk persetujuan.`,
    },
    tx
  );
}

export async function createBarangKeluar(
  input: BarangKeluarCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail> {
  const createdId = await db.transaction(async (tx) => {
    await validateEntitiesInTx(tx, input);

    const { documentNumber } = await generateDocumentNumber(tx, "OUT");
    const now = new Date();
    const issuedAtDate = input.issuedAt ? new Date(input.issuedAt) : now;

    const [inserted] = await tx
      .insert(barangKeluar)
      .values({
        documentNumber,
        gudangId: input.gudangId,
        reason: input.reason,
        pelangganId: input.pelangganId,
        issuedAt: issuedAtDate,
        externalRef: input.externalRef,
        notes: input.notes,
        status: "DRAFT",
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx.insert(barangKeluarItems).values(
      input.items.map((item) => ({
        barangKeluarId: inserted!.id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        quantity: item.quantity,
        hargaJualSatuan: item.hargaJualSatuan,
        subtotalJual: computeSubtotalJual(item.quantity, item.hargaJualSatuan),
        notes: item.notes,
      }))
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "BARANG_KELUAR_CREATE",
        details: `Buat dokumen Barang Keluar ${documentNumber} (${input.items.length} baris, alasan: ${input.reason})`,
      },
      tx
    );

    if (input.postImmediately) {
      const approvalSettings = await getInventarisApprovalSettings(tx);
      await submitOrPostBarangKeluarInTx(
        tx,
        inserted!.id,
        actor,
        approvalSettings
      );
    }

    return inserted!.id;
  });

  const detail = await getBarangKeluarById(createdId, db);
  if (!detail) {
    throw new BarangKeluarError(
      "Dokumen Barang Keluar gagal dimuat setelah disimpan.",
      500
    );
  }
  return detail;
}

export async function updateBarangKeluarDraft(
  id: number,
  input: BarangKeluarDraftInput,
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{ id: number; status: string }>(sql`
      SELECT id, status FROM barang_keluar WHERE id = ${id} FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "DITOLAK") {
      throw new BarangKeluarError(
        existing.status === "MENUNGGU_PERSETUJUAN"
          ? "Dokumen Barang Keluar sedang menunggu persetujuan. Tarik kembali terlebih dahulu untuk mengubah."
          : "Hanya dokumen Barang Keluar berstatus Draft atau Ditolak yang dapat diubah.",
        409
      );
    }

    await validateEntitiesInTx(tx, input);

    const now = new Date();
    const updateData: Partial<typeof barangKeluar.$inferInsert> = {
      gudangId: input.gudangId,
      reason: input.reason,
      pelangganId: input.pelangganId,
      externalRef: input.externalRef,
      notes: input.notes,
      updatedAt: now,
    };
    if (input.issuedAt) {
      updateData.issuedAt = new Date(input.issuedAt);
    }

    await tx
      .update(barangKeluar)
      .set(updateData)
      .where(eq(barangKeluar.id, id));

    await tx
      .delete(barangKeluarItems)
      .where(eq(barangKeluarItems.barangKeluarId, id));

    await tx.insert(barangKeluarItems).values(
      input.items.map((item) => ({
        barangKeluarId: id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        quantity: item.quantity,
        hargaJualSatuan: item.hargaJualSatuan,
        subtotalJual: computeSubtotalJual(item.quantity, item.hargaJualSatuan),
        notes: item.notes,
      }))
    );
  });

  const detail = await getBarangKeluarById(id, db);
  if (!detail) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  return detail;
}

export async function postBarangKeluar(
  id: number,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail> {
  const approvalSettings = await getInventarisApprovalSettings(db);
  await db.transaction(async (tx) => {
    await submitOrPostBarangKeluarInTx(tx, id, actor, approvalSettings);
  });
  const detail = await getBarangKeluarById(id, db);
  if (!detail) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  return detail;
}

export async function withdrawBarangKeluar(
  id: number,
  actor: { id: number; username: string; isSuperAdmin?: boolean },
  note?: string | null,
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail> {
  await db.transaction(async (tx) => {
    // Lock persetujuan_requests before document row to match persetujuan.ts lock order (ADR-0002)
    try {
      await withdrawActiveApprovalInTx(tx, {
        documentType: "OUT",
        documentId: id,
        actor,
        note,
      });
    } catch (err) {
      if (err instanceof PersetujuanError) {
        throw new BarangKeluarError(err.message, err.status);
      }
      throw err;
    }

    const lockRes = await tx.execute<{
      id: number;
      status: string;
    }>(sql`
      SELECT id, status FROM barang_keluar WHERE id = ${id} FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
    }
    if (existing.status !== "MENUNGGU_PERSETUJUAN") {
      throw new BarangKeluarError(
        "Hanya dokumen Barang Keluar berstatus Menunggu Persetujuan yang dapat ditarik kembali.",
        409
      );
    }

    await tx
      .update(barangKeluar)
      .set({
        status: "DRAFT",
        updatedAt: new Date(),
      })
      .where(eq(barangKeluar.id, id));
  });

  const detail = await getBarangKeluarById(id, db);
  if (!detail) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  return detail;
}

export async function cancelBarangKeluar(
  id: number,
  cancelNote: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM barang_keluar
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "DITOLAK") {
      throw new BarangKeluarError(
        "Hanya dokumen Barang Keluar berstatus Draft atau Ditolak yang dapat dibatalkan.",
        409
      );
    }

    const now = new Date();
    await tx
      .update(barangKeluar)
      .set({
        status: "DIBATALKAN",
        cancelledBy: actor.id,
        cancelledAt: now,
        cancelNote,
        updatedAt: now,
      })
      .where(eq(barangKeluar.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "BARANG_KELUAR_CANCEL",
        details: `Batalkan Draft Barang Keluar ${existing.document_number}${cancelNote ? ` (${cancelNote})` : ""}`,
      },
      tx
    );
  });

  const detail = await getBarangKeluarById(id, db);
  if (!detail) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  return detail;
}

export async function voidBarangKeluar(
  id: number,
  voidNote: string,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangKeluarDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM barang_keluar
      WHERE id = ${id}
      FOR UPDATE
    `);

    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
    }
    if (existing.status === "DI_VOID") {
      throw new BarangKeluarError(
        "Dokumen Barang Keluar ini sudah di-VOID.",
        409
      );
    }
    if (existing.status !== "TERPOSTING") {
      throw new BarangKeluarError(
        "Hanya dokumen Barang Keluar berstatus Terposting yang dapat di-VOID.",
        409
      );
    }

    try {
      await voidDocumentMutationsInTx(tx, {
        documentType: "OUT",
        documentId: id,
        note: voidNote,
        userId: actor.id,
        username: actor.username,
        auditAction: "BARANG_KELUAR_VOID",
        auditDetails: `VOID dokumen Barang Keluar ${existing.document_number}: ${voidNote}`,
      });
    } catch (err) {
      if (err instanceof MutasiStokError) {
        throw new BarangKeluarError(err.message, err.status);
      }
      throw err;
    }

    const now = new Date();
    await tx
      .update(barangKeluar)
      .set({
        status: "DI_VOID",
        voidedBy: actor.id,
        voidedAt: now,
        voidNote,
        updatedAt: now,
      })
      .where(eq(barangKeluar.id, id));
  });

  const detail = await getBarangKeluarById(id, db);
  if (!detail) {
    throw new BarangKeluarError("Dokumen Barang Keluar tidak ditemukan.", 404);
  }
  return detail;
}

export interface ListRiwayatPengeluaranFilters {
  q?: string;
  gudangId?: number;
  pelangganId?: number;
  barangId?: number;
  reason?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  unpaginated?: boolean;
}

export interface ListRiwayatPengeluaranResult {
  items: RiwayatPengeluaranRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listRiwayatPengeluaran(
  filters: ListRiwayatPengeluaranFilters = {},
  db: AppDatabase = getDb()
): Promise<ListRiwayatPengeluaranResult> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = filters.unpaginated
    ? 5000
    : Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = filters.unpaginated ? 0 : (page - 1) * pageSize;

  const conditions: SQL[] = [eq(mutasiStok.type, "KELUAR")];

  const trimmedQ = (filters.q ?? "").trim();
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    conditions.push(
      or(
        ilike(mutasiStok.documentNumber, pattern),
        ilike(barang.kodeSku, pattern),
        ilike(barang.namaBarang, pattern),
        ilike(pelanggan.namaPelanggan, pattern),
        ilike(mutasiStok.note, pattern)
      )!
    );
  }

  if (filters.gudangId) {
    conditions.push(eq(mutasiStok.gudangId, filters.gudangId));
  }

  if (filters.pelangganId) {
    conditions.push(eq(barangKeluar.pelangganId, filters.pelangganId));
  }

  if (filters.barangId) {
    conditions.push(eq(mutasiStok.barangId, filters.barangId));
  }

  if (
    filters.reason &&
    (BARANG_KELUAR_REASONS as readonly string[]).includes(filters.reason)
  ) {
    conditions.push(eq(barangKeluar.reason, filters.reason));
  }

  const fromDate = parseDateFilterStart(filters.from);
  if (fromDate) {
    conditions.push(gte(mutasiStok.createdAt, fromDate));
  }

  const toDate = parseDateFilterEnd(filters.to);
  if (toDate) {
    conditions.push(lte(mutasiStok.createdAt, toDate));
  }

  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mutasiStok)
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .leftJoin(
      barangKeluar,
      and(
        eq(mutasiStok.documentType, "OUT"),
        eq(mutasiStok.documentId, barangKeluar.id)
      )
    )
    .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
    .where(whereClause);

  const total = countRow?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      mutasiId: mutasiStok.id,
      createdAt: mutasiStok.createdAt,
      docIssuedAt: barangKeluar.issuedAt,
      documentId: barangKeluar.id,
      documentNumber: mutasiStok.documentNumber,
      reason: barangKeluar.reason,
      gudangId: mutasiStok.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      lokasiKode: lokasiGudang.kodeLokasi,
      pelangganId: barangKeluar.pelangganId,
      pelangganKode: pelanggan.kodePelanggan,
      pelangganNama: pelanggan.namaPelanggan,
      barangId: mutasiStok.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      quantityDelta: mutasiStok.quantityDelta,
      hargaJualSatuan: barangKeluarItems.hargaJualSatuan,
      subtotalJual: barangKeluarItems.subtotalJual,
      unitCost: mutasiStok.unitCost,
      totalCostDelta: mutasiStok.totalCostDelta,
      note: mutasiStok.note,
      dibuatOlehUsername: users.username,
      isVoided: sql<boolean>`EXISTS (SELECT 1 FROM mutasi_stok v WHERE v.reference_mutasi_id = ${mutasiStok.id})`,
    })
    .from(mutasiStok)
    .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
    .leftJoin(lokasiGudang, eq(mutasiStok.lokasiId, lokasiGudang.id))
    .leftJoin(
      barangKeluar,
      and(
        eq(mutasiStok.documentType, "OUT"),
        eq(mutasiStok.documentId, barangKeluar.id)
      )
    )
    .leftJoin(
      barangKeluarItems,
      eq(barangKeluarItems.mutasiId, mutasiStok.id)
    )
    .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
    .where(whereClause)
    .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows.map((r) => {
      const absQtyCents = Math.abs(parseDecimalToCents(r.quantityDelta));
      const absCostStr =
        r.totalCostDelta !== null
          ? formatCentsBigIntToDecimal(
              parseDecimalToCentsBigInt(r.totalCostDelta) < 0n
                ? -parseDecimalToCentsBigInt(r.totalCostDelta)
                : parseDecimalToCentsBigInt(r.totalCostDelta)
            )
          : null;
      return {
        mutasiId: r.mutasiId,
        createdAt: r.createdAt.toISOString(),
        issuedAt: (r.docIssuedAt ?? r.createdAt).toISOString(),
        documentId: r.documentId ?? null,
        documentNumber: r.documentNumber ?? null,
        reason: (r.reason as BarangKeluarReason | null) ?? null,
        gudangId: r.gudangId,
        gudangKode: r.gudangKode,
        gudangNama: r.gudangNama,
        lokasiKode: r.lokasiKode ?? null,
        pelangganId: r.pelangganId ?? null,
        pelangganKode: r.pelangganKode ?? null,
        pelangganNama: r.pelangganNama ?? null,
        barangId: r.barangId,
        kodeSku: r.kodeSku,
        namaBarang: r.namaBarang,
        satuanName: r.satuanName,
        quantity: formatCentsToDecimal(absQtyCents),
        hargaJualSatuan: r.hargaJualSatuan ?? null,
        subtotalJual: r.subtotalJual ?? null,
        unitCost: r.unitCost ?? null,
        totalCost: absCostStr,
        note: r.note ?? null,
        dibuatOlehUsername: r.dibuatOlehUsername,
        isVoided: Boolean(r.isVoided),
        isLegacyV1: r.documentNumber === null,
      };
    }),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getPelangganRiwayat(
  pelangganId: number,
  options: { page?: number; pageSize?: number } = {},
  db: AppDatabase = getDb()
): Promise<PelangganRiwayatResponse | null> {
  const [pelRow] = await db
    .select({
      id: pelanggan.id,
      kodePelanggan: pelanggan.kodePelanggan,
      namaPelanggan: pelanggan.namaPelanggan,
      isArchived: pelanggan.isArchived,
    })
    .from(pelanggan)
    .where(eq(pelanggan.id, pelangganId))
    .limit(1);

  if (!pelRow) return null;

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 10));
  const offset = (page - 1) * pageSize;

  // Strictly TERPOSTING only (excludes DRAFT, DIBATALKAN, DI_VOID)
  const summaryRes = await db.execute<{
    total_pengiriman: number;
    total_kuantitas: string;
    total_nilai_jual: string;
  }>(sql`
    SELECT
      COUNT(DISTINCT bk.id)::int AS total_pengiriman,
      COALESCE(SUM(bki.quantity), 0)::numeric(12, 2)::text AS total_kuantitas,
      COALESCE(SUM(COALESCE(bki.subtotal_jual, 0)), 0)::numeric(18, 2)::text AS total_nilai_jual
    FROM barang_keluar bk
    LEFT JOIN barang_keluar_items bki ON bki.barang_keluar_id = bk.id
    WHERE bk.pelanggan_id = ${pelangganId}
      AND bk.status = 'TERPOSTING'
  `);

  const summaryRow = summaryRes.rows[0];
  const total = Number(summaryRow?.total_pengiriman ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const docs = await db
    .select({
      id: barangKeluar.id,
      documentNumber: barangKeluar.documentNumber,
      issuedAt: barangKeluar.issuedAt,
      postedAt: barangKeluar.postedAt,
      gudangId: barangKeluar.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      reason: barangKeluar.reason,
      externalRef: barangKeluar.externalRef,
      lineCount: sql<number>`(SELECT count(*)::int FROM barang_keluar_items bki WHERE bki.barang_keluar_id = ${barangKeluar.id})`,
      totalQuantity: sql<string>`(SELECT COALESCE(SUM(bki.quantity), 0)::numeric(12, 2)::text FROM barang_keluar_items bki WHERE bki.barang_keluar_id = ${barangKeluar.id})`,
      totalNilaiJual: sql<string | null>`(SELECT CASE WHEN COUNT(bki.subtotal_jual) = 0 THEN NULL ELSE COALESCE(SUM(bki.subtotal_jual), 0)::numeric(18, 2)::text END FROM barang_keluar_items bki WHERE bki.barang_keluar_id = ${barangKeluar.id})`,
    })
    .from(barangKeluar)
    .innerJoin(gudang, eq(barangKeluar.gudangId, gudang.id))
    .where(
      and(
        eq(barangKeluar.pelangganId, pelangganId),
        eq(barangKeluar.status, "TERPOSTING")
      )
    )
    .orderBy(desc(barangKeluar.issuedAt), desc(barangKeluar.id))
    .limit(pageSize)
    .offset(offset);

  return {
    pelanggan: pelRow,
    summary: {
      totalPengiriman: total,
      totalKuantitas: summaryRow?.total_kuantitas ?? "0.00",
      totalNilaiJual: summaryRow?.total_nilai_jual ?? "0.00",
    },
    items: docs.map((d) => ({
      id: d.id,
      documentNumber: d.documentNumber,
      issuedAt: d.issuedAt.toISOString(),
      postedAt: d.postedAt ? d.postedAt.toISOString() : null,
      gudangId: d.gudangId,
      gudangKode: d.gudangKode,
      gudangNama: d.gudangNama,
      reason: d.reason as BarangKeluarReason,
      externalRef: d.externalRef,
      lineCount: Number(d.lineCount ?? 0),
      totalQuantity: d.totalQuantity ?? "0.00",
      totalNilaiJual: d.totalNilaiJual ?? null,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}
