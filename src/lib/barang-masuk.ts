import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  barang,
  barangMasuk,
  barangMasukItems,
  gudang,
  lokasiGudang,
  mutasiStok,
  pemasok,
  satuan,
  stokGudang,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  BARANG_MASUK_SOURCE_TYPES,
  BARANG_MASUK_STATUSES,
  type BarangMasukDetail,
  type BarangMasukLineDetail,
  type BarangMasukListItem,
  type BarangMasukSourceType,
  type BarangMasukStatus,
  type RiwayatPenerimaanResponse,
  type RiwayatPenerimaanRow,
} from "@/lib/barang-masuk-constants";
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
  formatCentsBigIntToDecimal,
  formatMicroToUnitCost,
  MAX_UNIT_COST_MICRO,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

const MAX_NUMERIC_12_2_CENTS = 999999999999;

export class BarangMasukError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "BarangMasukError";
    this.status = status;
  }
}

export const barangMasukLineSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  lokasiId: z
    .union([
      z.number().int("ID lokasi gudang tidak valid.").positive("ID lokasi gudang tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  quantity: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
      message:
        "Jumlah harus berupa angka desimal positif (maksimal 2 angka di belakang koma).",
    })
    .refine((val) => parseDecimalToCents(val) > 0, {
      message: "Jumlah barang masuk harus lebih dari 0.",
    })
    .refine((val) => parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS, {
      message: "Jumlah barang masuk melebihi batas maksimum.",
    })
    .transform((val) => formatCentsToDecimal(parseDecimalToCents(val))),
  hargaBeliSatuan: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,4})?$/.test(val), {
      message:
        "Harga beli satuan harus berupa angka non-negatif (maksimal 4 angka di belakang koma).",
    })
    .refine((val) => {
      const micro = parseUnitCostToMicro(val);
      return micro >= 0n && micro <= MAX_UNIT_COST_MICRO;
    }, {
      message: "Harga beli satuan tidak boleh negatif dan tidak boleh melebihi batas maksimum.",
    })
    .transform((val) => formatMicroToUnitCost(parseUnitCostToMicro(val))),
  notes: z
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

const receivedAtSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => val === null || !Number.isNaN(new Date(val).getTime()), {
    message: "Tanggal penerimaan tidak valid.",
  });

export const barangMasukBaseSchema = z.object({
  gudangId: z
    .number({ required_error: "Gudang tujuan wajib dipilih." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid."),
  sourceType: z
    .enum(BARANG_MASUK_SOURCE_TYPES, {
      errorMap: () => ({ message: "Sumber penerimaan tidak valid." }),
    })
    .optional()
    .default("LANGSUNG"),
  pemasokId: z
    .union([
      z.number().int("ID pemasok tidak valid.").positive("ID pemasok tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  receivedAt: receivedAtSchema,
  externalRef: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 120, {
      message: "Nomor referensi eksternal maksimal 120 karakter.",
    }),
  notes: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan dokumen maksimal 500 karakter.",
    }),
  items: z
    .array(barangMasukLineSchema)
    .min(1, "Minimal satu baris barang wajib diisi.")
    .max(200, "Maksimal 200 baris barang per dokumen."),
});

export const barangMasukCreateSchema = barangMasukBaseSchema.extend({
  postImmediately: z.boolean().optional().default(false),
});

export const barangMasukUpdateSchema = barangMasukBaseSchema;

export const barangMasukCancelSchema = z.object({
  note: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan pembatalan maksimal 500 karakter.",
    }),
});

export const barangMasukVoidSchema = z.object({
  note: z
    .string({ required_error: "Alasan VOID wajib diisi." })
    .trim()
    .min(1, "Alasan VOID wajib diisi.")
    .max(500, "Alasan VOID maksimal 500 karakter."),
});

export type BarangMasukCreateInput = z.infer<typeof barangMasukCreateSchema>;
export type BarangMasukUpdateInput = z.infer<typeof barangMasukUpdateSchema>;

export interface ListBarangMasukFilters {
  q?: string;
  status?: string;
  gudangId?: number;
  pemasokId?: number;
  sourceType?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface ListBarangMasukResult {
  items: BarangMasukListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ListRiwayatPenerimaanFilters {
  q?: string;
  gudangId?: number;
  pemasokId?: number;
  barangId?: number;
  from?: string;
  to?: string;
  status?: string;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
}

function parseDateBound(raw: string | undefined, endOfDay: boolean): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
    const parsed = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function computeLineSubtotal(quantity: string, hargaBeliSatuan: string): string {
  const qtyCents = parseDecimalToCentsBigInt(quantity);
  const unitCostMicro = parseUnitCostToMicro(hargaBeliSatuan);
  const valueCents = mulQtyAndUnitCostToValueCents(qtyCents, unitCostMicro);
  return formatCentsBigIntToDecimal(valueCents);
}

async function validateBarangMasukReferencesInTx(
  tx: LedgerTx,
  input: {
    gudangId: number;
    pemasokId: number | null;
    items: ReadonlyArray<{ barangId: number; lokasiId: number | null }>;
  }
): Promise<void> {
  const [gRow] = await tx
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      isArchived: gudang.isArchived,
    })
    .from(gudang)
    .where(eq(gudang.id, input.gudangId))
    .limit(1);

  if (!gRow) {
    throw new BarangMasukError("Gudang tujuan tidak ditemukan.", 404);
  }
  if (gRow.isArchived) {
    throw new BarangMasukError(
      `Gudang [${gRow.kodeGudang}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  if (input.pemasokId !== null) {
    const [pRow] = await tx
      .select({
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        isArchived: pemasok.isArchived,
      })
      .from(pemasok)
      .where(eq(pemasok.id, input.pemasokId))
      .limit(1);

    if (!pRow) {
      throw new BarangMasukError("Pemasok tidak ditemukan.", 404);
    }
    if (pRow.isArchived) {
      throw new BarangMasukError(
        `Pemasok [${pRow.kodePemasok}] sudah diarsipkan dan tidak dapat digunakan.`,
        409
      );
    }
  }

  const uniqueBarangIds = Array.from(
    new Set(input.items.map((item) => item.barangId))
  );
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
    const bRow = barangMap.get(bId);
    if (!bRow) {
      throw new BarangMasukError("Barang tidak ditemukan.", 404);
    }
    if (bRow.isArchived) {
      throw new BarangMasukError(
        `Barang [${bRow.kodeSku}] sudah diarsipkan dan tidak dapat dipilih.`,
        409
      );
    }
  }

  const uniqueLokasiIds = Array.from(
    new Set(
      input.items
        .map((item) => item.lokasiId)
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
      const lRow = lokasiMap.get(lId);
      if (!lRow) {
        throw new BarangMasukError("Lokasi Gudang tidak ditemukan.", 400);
      }
      if (lRow.gudangId !== input.gudangId) {
        throw new BarangMasukError(
          `Lokasi Gudang [${lRow.kodeLokasi}] tidak termasuk dalam Gudang tujuan yang dipilih.`,
          400
        );
      }
    }
  }
}

export async function listBarangMasuk(
  filters: ListBarangMasukFilters = {},
  db: AppDatabase = getDb()
): Promise<ListBarangMasukResult> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  const trimmedQ = (filters.q ?? "").trim();
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    conditions.push(
      or(
        ilike(barangMasuk.documentNumber, pattern),
        ilike(barangMasuk.externalRef, pattern),
        ilike(barangMasuk.notes, pattern),
        ilike(pemasok.namaPemasok, pattern)
      )!
    );
  }

  if (
    filters.status &&
    (BARANG_MASUK_STATUSES as readonly string[]).includes(filters.status)
  ) {
    conditions.push(eq(barangMasuk.status, filters.status));
  }

  if (
    filters.sourceType &&
    (BARANG_MASUK_SOURCE_TYPES as readonly string[]).includes(
      filters.sourceType
    )
  ) {
    conditions.push(eq(barangMasuk.sourceType, filters.sourceType));
  }

  if (filters.gudangId) {
    conditions.push(eq(barangMasuk.gudangId, filters.gudangId));
  }

  if (filters.pemasokId) {
    conditions.push(eq(barangMasuk.pemasokId, filters.pemasokId));
  }

  const fromDate = parseDateBound(filters.from, false);
  if (fromDate) {
    conditions.push(gte(barangMasuk.receivedAt, fromDate));
  }

  const toDate = parseDateBound(filters.to, true);
  if (toDate) {
    conditions.push(lte(barangMasuk.receivedAt, toDate));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(barangMasuk)
    .leftJoin(pemasok, eq(barangMasuk.pemasokId, pemasok.id))
    .where(whereClause);

  const total = countRow?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      id: barangMasuk.id,
      documentNumber: barangMasuk.documentNumber,
      gudangId: barangMasuk.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      sourceType: barangMasuk.sourceType,
      pesananPembelianId: barangMasuk.pesananPembelianId,
      pemasokId: barangMasuk.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      receivedAt: barangMasuk.receivedAt,
      externalRef: barangMasuk.externalRef,
      notes: barangMasuk.notes,
      status: barangMasuk.status,
      createdByUsername: users.username,
      createdAt: barangMasuk.createdAt,
      postedAt: barangMasuk.postedAt,
      cancelledAt: barangMasuk.cancelledAt,
      voidedAt: barangMasuk.voidedAt,
      lineCount: sql<number>`(SELECT count(*)::int FROM barang_masuk_items bmi WHERE bmi.barang_masuk_id = ${barangMasuk.id})`,
      totalQuantity: sql<string>`(SELECT COALESCE(SUM(bmi.quantity), 0)::numeric(12, 2)::text FROM barang_masuk_items bmi WHERE bmi.barang_masuk_id = ${barangMasuk.id})`,
      totalValue: sql<string>`(SELECT COALESCE(SUM(bmi.subtotal), 0)::numeric(18, 2)::text FROM barang_masuk_items bmi WHERE bmi.barang_masuk_id = ${barangMasuk.id})`,
    })
    .from(barangMasuk)
    .innerJoin(gudang, eq(barangMasuk.gudangId, gudang.id))
    .leftJoin(pemasok, eq(barangMasuk.pemasokId, pemasok.id))
    .innerJoin(users, eq(barangMasuk.createdBy, users.id))
    .where(whereClause)
    .orderBy(desc(barangMasuk.receivedAt), desc(barangMasuk.id))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows.map((row) => ({
      id: row.id,
      documentNumber: row.documentNumber,
      gudangId: row.gudangId,
      gudangKode: row.gudangKode,
      gudangNama: row.gudangNama,
      sourceType: row.sourceType as BarangMasukSourceType,
      pesananPembelianId: row.pesananPembelianId,
      pemasokId: row.pemasokId,
      pemasokKode: row.pemasokKode ?? null,
      pemasokNama: row.pemasokNama ?? null,
      receivedAt: row.receivedAt.toISOString(),
      externalRef: row.externalRef,
      notes: row.notes,
      status: row.status as BarangMasukStatus,
      lineCount: Number(row.lineCount ?? 0),
      totalQuantity: String(row.totalQuantity ?? "0.00"),
      totalValue: String(row.totalValue ?? "0.00"),
      createdByUsername: row.createdByUsername,
      createdAt: row.createdAt.toISOString(),
      postedAt: row.postedAt ? row.postedAt.toISOString() : null,
      cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getBarangMasukById(
  id: number,
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail | null> {
  const [header] = await db
    .select({
      id: barangMasuk.id,
      documentNumber: barangMasuk.documentNumber,
      gudangId: barangMasuk.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      sourceType: barangMasuk.sourceType,
      pesananPembelianId: barangMasuk.pesananPembelianId,
      pemasokId: barangMasuk.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      receivedAt: barangMasuk.receivedAt,
      externalRef: barangMasuk.externalRef,
      notes: barangMasuk.notes,
      status: barangMasuk.status,
      createdBy: barangMasuk.createdBy,
      postedBy: barangMasuk.postedBy,
      postedAt: barangMasuk.postedAt,
      cancelledBy: barangMasuk.cancelledBy,
      cancelledAt: barangMasuk.cancelledAt,
      cancelNote: barangMasuk.cancelNote,
      voidedBy: barangMasuk.voidedBy,
      voidedAt: barangMasuk.voidedAt,
      voidNote: barangMasuk.voidNote,
      createdAt: barangMasuk.createdAt,
      updatedAt: barangMasuk.updatedAt,
    })
    .from(barangMasuk)
    .innerJoin(gudang, eq(barangMasuk.gudangId, gudang.id))
    .leftJoin(pemasok, eq(barangMasuk.pemasokId, pemasok.id))
    .where(eq(barangMasuk.id, id))
    .limit(1);

  if (!header) return null;

  const actorIds = Array.from(
    new Set(
      [
        header.createdBy,
        header.postedBy,
        header.cancelledBy,
        header.voidedBy,
      ].filter((v): v is number => v !== null)
    )
  );
  const actorRows =
    actorIds.length > 0
      ? await db
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(inArray(users.id, actorIds))
      : [];
  const usernameById = new Map(actorRows.map((u) => [u.id, u.username]));

  const lineRows = await db
    .select({
      id: barangMasukItems.id,
      barangId: barangMasukItems.barangId,
      kodeSku: barang.kodeSku,
      barcode: barang.barcode,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      lokasiId: barangMasukItems.lokasiId,
      lokasiKode: lokasiGudang.kodeLokasi,
      lokasiNama: lokasiGudang.namaLokasi,
      pesananPembelianItemId: barangMasukItems.pesananPembelianItemId,
      quantity: barangMasukItems.quantity,
      hargaBeliSatuan: barangMasukItems.hargaBeliSatuan,
      subtotal: barangMasukItems.subtotal,
      notes: barangMasukItems.notes,
      mutasiId: barangMasukItems.mutasiId,
      currentWarehouseStock: stokGudang.sisaStok,
    })
    .from(barangMasukItems)
    .innerJoin(barang, eq(barangMasukItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .leftJoin(lokasiGudang, eq(barangMasukItems.lokasiId, lokasiGudang.id))
    .leftJoin(
      stokGudang,
      and(
        eq(stokGudang.gudangId, header.gudangId),
        eq(stokGudang.barangId, barangMasukItems.barangId)
      )
    )
    .where(eq(barangMasukItems.barangMasukId, header.id))
    .orderBy(asc(barangMasukItems.id));

  const mutationRows = await db
    .select({
      id: mutasiStok.id,
      barangId: mutasiStok.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      type: mutasiStok.type,
      quantityDelta: mutasiStok.quantityDelta,
      resultingBalance: mutasiStok.resultingBalance,
      unitCost: mutasiStok.unitCost,
      totalCostDelta: mutasiStok.totalCostDelta,
      resultingUnitCost: mutasiStok.resultingUnitCost,
      resultingTotalValue: mutasiStok.resultingTotalValue,
      note: mutasiStok.note,
      referenceMutasiId: mutasiStok.referenceMutasiId,
      createdAt: mutasiStok.createdAt,
    })
    .from(mutasiStok)
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .where(
      and(
        eq(mutasiStok.documentType, "INB"),
        eq(mutasiStok.documentId, header.id)
      )
    )
    .orderBy(asc(mutasiStok.id));

  let totalQtyCents = 0n;
  let totalValueCents = 0n;
  const items: BarangMasukLineDetail[] = lineRows.map((line) => {
    totalQtyCents += parseDecimalToCentsBigInt(String(line.quantity));
    totalValueCents += parseDecimalToCentsBigInt(String(line.subtotal));
    return {
      id: line.id,
      barangId: line.barangId,
      kodeSku: line.kodeSku,
      barcode: line.barcode ?? null,
      namaBarang: line.namaBarang,
      satuanName: line.satuanName,
      lokasiId: line.lokasiId,
      lokasiKode: line.lokasiKode ?? null,
      lokasiNama: line.lokasiNama ?? null,
      pesananPembelianItemId: line.pesananPembelianItemId,
      quantity: String(line.quantity),
      hargaBeliSatuan: String(line.hargaBeliSatuan),
      subtotal: String(line.subtotal),
      notes: line.notes ?? null,
      mutasiId: line.mutasiId,
      currentWarehouseStock: String(line.currentWarehouseStock ?? "0.00"),
    };
  });

  return {
    id: header.id,
    documentNumber: header.documentNumber,
    gudangId: header.gudangId,
    gudangKode: header.gudangKode,
    gudangNama: header.gudangNama,
    sourceType: header.sourceType as BarangMasukSourceType,
    pesananPembelianId: header.pesananPembelianId,
    pemasokId: header.pemasokId,
    pemasokKode: header.pemasokKode ?? null,
    pemasokNama: header.pemasokNama ?? null,
    receivedAt: header.receivedAt.toISOString(),
    externalRef: header.externalRef,
    notes: header.notes,
    status: header.status as BarangMasukStatus,
    totalQuantity: formatCentsBigIntToDecimal(totalQtyCents),
    totalValue: formatCentsBigIntToDecimal(totalValueCents),
    createdByUsername: usernameById.get(header.createdBy) ?? "—",
    postedByUsername: header.postedBy
      ? (usernameById.get(header.postedBy) ?? "—")
      : null,
    postedAt: header.postedAt ? header.postedAt.toISOString() : null,
    cancelledByUsername: header.cancelledBy
      ? (usernameById.get(header.cancelledBy) ?? "—")
      : null,
    cancelledAt: header.cancelledAt ? header.cancelledAt.toISOString() : null,
    cancelNote: header.cancelNote,
    voidedByUsername: header.voidedBy
      ? (usernameById.get(header.voidedBy) ?? "—")
      : null,
    voidedAt: header.voidedAt ? header.voidedAt.toISOString() : null,
    voidNote: header.voidNote,
    createdAt: header.createdAt.toISOString(),
    updatedAt: header.updatedAt.toISOString(),
    items,
    mutations: mutationRows.map((m) => ({
      id: m.id,
      barangId: m.barangId,
      kodeSku: m.kodeSku,
      namaBarang: m.namaBarang,
      type: m.type,
      quantityDelta: String(m.quantityDelta),
      resultingBalance: String(m.resultingBalance),
      unitCost: m.unitCost !== null ? String(m.unitCost) : null,
      totalCostDelta:
        m.totalCostDelta !== null ? String(m.totalCostDelta) : null,
      resultingUnitCost:
        m.resultingUnitCost !== null ? String(m.resultingUnitCost) : null,
      resultingTotalValue:
        m.resultingTotalValue !== null ? String(m.resultingTotalValue) : null,
      note: m.note,
      referenceMutasiId: m.referenceMutasiId,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

async function postBarangMasukInTx(
  tx: LedgerTx,
  id: number,
  actor: { id: number; username: string }
): Promise<void> {
  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    pemasok_id: number | null;
    notes: string | null;
    status: string;
  }>(sql`
    SELECT id, document_number, gudang_id, pemasok_id, notes, status
    FROM barang_masuk
    WHERE id = ${id}
    FOR UPDATE
  `);

  const header = lockRes.rows[0];
  if (!header) {
    throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
  }
  if (header.status !== "DRAFT") {
    throw new BarangMasukError(
      "Hanya dokumen berstatus Draft yang dapat diposting.",
      409
    );
  }

  const lines = await tx
    .select()
    .from(barangMasukItems)
    .where(eq(barangMasukItems.barangMasukId, id))
    .orderBy(asc(barangMasukItems.id));

  if (lines.length === 0) {
    throw new BarangMasukError(
      "Dokumen Barang Masuk harus memiliki minimal satu baris barang.",
      400
    );
  }

  await validateBarangMasukReferencesInTx(tx, {
    gudangId: header.gudang_id,
    pemasokId: header.pemasok_id,
    items: lines.map((l) => ({
      barangId: l.barangId,
      lokasiId: l.lokasiId,
    })),
  });

  let postResult;
  try {
    postResult = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines: lines.map((line) => ({
        gudangId: header.gudang_id,
        barangId: line.barangId,
        lokasiId: line.lokasiId,
        type: "MASUK" as const,
        quantityDeltaCents: parseDecimalToCents(String(line.quantity)),
        unitCostMicro: parseUnitCostToMicro(String(line.hargaBeliSatuan)),
        note: line.notes ?? header.notes ?? null,
        documentNumber: header.document_number,
        documentType: "INB",
        documentId: header.id,
      })),
    });
  } catch (err) {
    if (err instanceof MutasiStokError) {
      throw new BarangMasukError(err.message, err.status);
    }
    throw err;
  }

  const now = new Date();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const mut = postResult.mutasi[i];
    if (mut) {
      await tx
        .update(barangMasukItems)
        .set({ mutasiId: mut.id })
        .where(eq(barangMasukItems.id, line.id));
    }

    if (line.lokasiId !== null) {
      await tx
        .update(stokGudang)
        .set({ lokasiId: line.lokasiId, updatedAt: now })
        .where(
          and(
            eq(stokGudang.gudangId, header.gudang_id),
            eq(stokGudang.barangId, line.barangId)
          )
        );
    }
  }

  await tx
    .update(barangMasuk)
    .set({
      status: "TERPOSTING",
      postedBy: actor.id,
      postedAt: now,
      updatedAt: now,
    })
    .where(eq(barangMasuk.id, id));

  await recordAuditLog(
    {
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "BARANG_MASUK_POST",
      details: `Memposting Barang Masuk ${header.document_number} (${lines.length} baris barang).`,
    },
    tx
  );
}

export async function createBarangMasuk(
  input: BarangMasukCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail> {
  if (input.sourceType === "PESANAN_PEMBELIAN") {
    throw new BarangMasukError(
      "Penerimaan dari Pesanan Pembelian belum didukung pada Milestone 3. Gunakan sumber Penerimaan Langsung.",
      400
    );
  }

  const createdId = await db.transaction(async (tx) => {
    await validateBarangMasukReferencesInTx(tx, {
      gudangId: input.gudangId,
      pemasokId: input.pemasokId,
      items: input.items,
    });

    const { documentNumber } = await generateDocumentNumber(tx, "INB");
    const now = new Date();
    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : now;

    const [created] = await tx
      .insert(barangMasuk)
      .values({
        documentNumber,
        gudangId: input.gudangId,
        sourceType: input.sourceType,
        pesananPembelianId: null,
        pemasokId: input.pemasokId,
        receivedAt,
        externalRef: input.externalRef,
        notes: input.notes,
        status: "DRAFT",
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: barangMasuk.id });

    await tx.insert(barangMasukItems).values(
      input.items.map((item) => ({
        barangMasukId: created!.id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        pesananPembelianItemId: null,
        quantity: item.quantity,
        hargaBeliSatuan: item.hargaBeliSatuan,
        subtotal: computeLineSubtotal(item.quantity, item.hargaBeliSatuan),
        notes: item.notes,
      }))
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "BARANG_MASUK_CREATE",
        details: `Membuat draf Barang Masuk ${documentNumber} (${input.items.length} baris barang).`,
      },
      tx
    );

    if (input.postImmediately) {
      await postBarangMasukInTx(tx, created!.id, actor);
    }

    return created!.id;
  });

  const detail = await getBarangMasukById(createdId, db);
  if (!detail) {
    throw new BarangMasukError("Gagal memuat dokumen Barang Masuk.", 500);
  }
  return detail;
}

export async function updateBarangMasukDraft(
  id: number,
  input: BarangMasukUpdateInput,
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail> {
  if (input.sourceType === "PESANAN_PEMBELIAN") {
    throw new BarangMasukError(
      "Penerimaan dari Pesanan Pembelian belum didukung pada Milestone 3. Gunakan sumber Penerimaan Langsung.",
      400
    );
  }

  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{ id: number; status: string }>(sql`
      SELECT id, status FROM barang_masuk WHERE id = ${id} FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT") {
      throw new BarangMasukError(
        "Hanya dokumen berstatus Draft yang dapat diubah.",
        409
      );
    }

    await validateBarangMasukReferencesInTx(tx, {
      gudangId: input.gudangId,
      pemasokId: input.pemasokId,
      items: input.items,
    });

    const now = new Date();
    await tx
      .update(barangMasuk)
      .set({
        gudangId: input.gudangId,
        sourceType: input.sourceType,
        pemasokId: input.pemasokId,
        ...(input.receivedAt ? { receivedAt: new Date(input.receivedAt) } : {}),
        externalRef: input.externalRef,
        notes: input.notes,
        updatedAt: now,
      })
      .where(eq(barangMasuk.id, id));

    await tx
      .delete(barangMasukItems)
      .where(eq(barangMasukItems.barangMasukId, id));

    await tx.insert(barangMasukItems).values(
      input.items.map((item) => ({
        barangMasukId: id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        pesananPembelianItemId: null,
        quantity: item.quantity,
        hargaBeliSatuan: item.hargaBeliSatuan,
        subtotal: computeLineSubtotal(item.quantity, item.hargaBeliSatuan),
        notes: item.notes,
      }))
    );
  });

  const detail = await getBarangMasukById(id, db);
  if (!detail) {
    throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
  }
  return detail;
}

export async function postBarangMasuk(
  id: number,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail> {
  await db.transaction(async (tx) => {
    await postBarangMasukInTx(tx, id, actor);
  });

  const detail = await getBarangMasukById(id, db);
  if (!detail) {
    throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
  }
  return detail;
}

export async function cancelBarangMasukDraft(
  id: number,
  cancelNote: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status FROM barang_masuk WHERE id = ${id} FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT") {
      throw new BarangMasukError(
        "Hanya dokumen berstatus Draft yang dapat dibatalkan.",
        409
      );
    }

    const now = new Date();
    await tx
      .update(barangMasuk)
      .set({
        status: "DIBATALKAN",
        cancelledBy: actor.id,
        cancelledAt: now,
        cancelNote,
        updatedAt: now,
      })
      .where(eq(barangMasuk.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "BARANG_MASUK_CANCEL",
        details: `Membatalkan draf Barang Masuk ${existing.document_number}.${cancelNote ? ` Catatan: ${cancelNote}` : ""}`,
      },
      tx
    );
  });

  const detail = await getBarangMasukById(id, db);
  if (!detail) {
    throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
  }
  return detail;
}

export async function voidBarangMasuk(
  id: number,
  voidNote: string,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status FROM barang_masuk WHERE id = ${id} FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
    }
    if (existing.status === "DI_VOID") {
      throw new BarangMasukError("Dokumen ini sudah pernah di-VOID.", 409);
    }
    if (existing.status !== "TERPOSTING") {
      throw new BarangMasukError(
        "Hanya dokumen berstatus Terposting yang dapat di-VOID.",
        409
      );
    }

    try {
      await voidDocumentMutationsInTx(tx, {
        documentType: "INB",
        documentId: id,
        note: voidNote,
        userId: actor.id,
        username: actor.username,
        auditAction: "BARANG_MASUK_VOID",
        auditDetails: `VOID dokumen Barang Masuk ${existing.document_number}. Alasan: ${voidNote}`,
      });
    } catch (err) {
      if (err instanceof MutasiStokError) {
        throw new BarangMasukError(err.message, err.status);
      }
      throw err;
    }

    const now = new Date();
    await tx
      .update(barangMasuk)
      .set({
        status: "DI_VOID",
        voidedBy: actor.id,
        voidedAt: now,
        voidNote,
        updatedAt: now,
      })
      .where(eq(barangMasuk.id, id));
  });

  const detail = await getBarangMasukById(id, db);
  if (!detail) {
    throw new BarangMasukError("Dokumen Barang Masuk tidak ditemukan.", 404);
  }
  return detail;
}

export async function listRiwayatPenerimaan(
  filters: ListRiwayatPenerimaanFilters = {},
  db: AppDatabase = getDb()
): Promise<RiwayatPenerimaanResponse> {
  const exportAll = filters.exportAll === true;
  const page = exportAll ? 1 : Math.max(1, filters.page ?? 1);
  const pageSize = exportAll
    ? 10000
    : Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [eq(mutasiStok.type, "MASUK")];

  const trimmedQ = (filters.q ?? "").trim();
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    conditions.push(
      or(
        ilike(mutasiStok.documentNumber, pattern),
        ilike(barang.kodeSku, pattern),
        ilike(barang.namaBarang, pattern),
        ilike(pemasok.namaPemasok, pattern),
        ilike(mutasiStok.note, pattern),
        ilike(barangMasuk.externalRef, pattern)
      )!
    );
  }

  if (filters.gudangId) {
    conditions.push(eq(mutasiStok.gudangId, filters.gudangId));
  }

  if (filters.pemasokId) {
    conditions.push(eq(barangMasuk.pemasokId, filters.pemasokId));
  }

  if (filters.barangId) {
    conditions.push(eq(mutasiStok.barangId, filters.barangId));
  }

  const fromDate = parseDateBound(filters.from, false);
  if (fromDate) {
    conditions.push(gte(mutasiStok.createdAt, fromDate));
  }

  const toDate = parseDateBound(filters.to, true);
  if (toDate) {
    conditions.push(lte(mutasiStok.createdAt, toDate));
  }

  if (filters.status === "LEGACY") {
    conditions.push(isNull(mutasiStok.documentNumber));
  } else if (filters.status === "DI_VOID") {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM mutasi_stok v WHERE v.reference_mutasi_id = ${mutasiStok.id} AND v.type = 'VOID')`
    );
  } else if (filters.status === "TERPOSTING") {
    conditions.push(
      sql`${mutasiStok.documentNumber} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mutasi_stok v WHERE v.reference_mutasi_id = ${mutasiStok.id} AND v.type = 'VOID')`
    );
  }

  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mutasiStok)
    .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .leftJoin(
      barangMasuk,
      and(
        eq(mutasiStok.documentType, "INB"),
        eq(mutasiStok.documentId, barangMasuk.id)
      )
    )
    .leftJoin(pemasok, eq(barangMasuk.pemasokId, pemasok.id))
    .where(whereClause);

  const total = countRow?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      mutasiId: mutasiStok.id,
      createdAt: mutasiStok.createdAt,
      receivedAt: barangMasuk.receivedAt,
      documentId: mutasiStok.documentId,
      documentNumber: mutasiStok.documentNumber,
      gudangId: mutasiStok.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      lokasiId: mutasiStok.lokasiId,
      lokasiKode: lokasiGudang.kodeLokasi,
      lokasiNama: lokasiGudang.namaLokasi,
      pemasokId: barangMasuk.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      barangId: mutasiStok.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      quantity: mutasiStok.quantityDelta,
      unitCost: mutasiStok.unitCost,
      totalCostDelta: mutasiStok.totalCostDelta,
      resultingBalance: mutasiStok.resultingBalance,
      note: mutasiStok.note,
      externalRef: barangMasuk.externalRef,
      createdByUsername: users.username,
      isVoided: sql<boolean>`EXISTS (SELECT 1 FROM mutasi_stok v WHERE v.reference_mutasi_id = ${mutasiStok.id} AND v.type = 'VOID')`,
      isLegacyV1: sql<boolean>`(${mutasiStok.documentNumber} IS NULL)`,
    })
    .from(mutasiStok)
    .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
    .leftJoin(lokasiGudang, eq(mutasiStok.lokasiId, lokasiGudang.id))
    .leftJoin(
      barangMasuk,
      and(
        eq(mutasiStok.documentType, "INB"),
        eq(mutasiStok.documentId, barangMasuk.id)
      )
    )
    .leftJoin(pemasok, eq(barangMasuk.pemasokId, pemasok.id))
    .where(whereClause)
    .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
    .limit(pageSize)
    .offset(offset);

  const items: RiwayatPenerimaanRow[] = rows.map((row) => ({
    mutasiId: row.mutasiId,
    createdAt: row.createdAt.toISOString(),
    receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
    documentId: row.documentId,
    documentNumber: row.documentNumber,
    gudangId: row.gudangId,
    gudangKode: row.gudangKode,
    gudangNama: row.gudangNama,
    lokasiId: row.lokasiId,
    lokasiKode: row.lokasiKode ?? null,
    lokasiNama: row.lokasiNama ?? null,
    pemasokId: row.pemasokId ?? null,
    pemasokKode: row.pemasokKode ?? null,
    pemasokNama: row.pemasokNama ?? null,
    barangId: row.barangId,
    kodeSku: row.kodeSku,
    namaBarang: row.namaBarang,
    satuanName: row.satuanName,
    quantity: String(row.quantity),
    unitCost: row.unitCost !== null ? String(row.unitCost) : null,
    totalCostDelta:
      row.totalCostDelta !== null ? String(row.totalCostDelta) : null,
    resultingBalance: String(row.resultingBalance),
    note: row.note,
    externalRef: row.externalRef ?? null,
    createdByUsername: row.createdByUsername,
    isVoided: Boolean(row.isVoided),
    isLegacyV1: Boolean(row.isLegacyV1),
  }));

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}
