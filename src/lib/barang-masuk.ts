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
  pesananPembelian,
  pesananPembelianItems,
  returPembelian,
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
  pesananPembelianItemId: z
    .union([
      z
        .number()
        .int("ID baris Pesanan Pembelian tidak valid.")
        .positive("ID baris Pesanan Pembelian tidak valid."),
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
  pesananPembelianId: z
    .union([
      z
        .number()
        .int("ID Pesanan Pembelian tidak valid.")
        .positive("ID Pesanan Pembelian tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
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
  pesananPembelianId?: number;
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

function recalculatePoStatus(
  poItems: ReadonlyArray<{ orderedCents: bigint; receivedCents: bigint }>,
  isShortClosed: boolean
): "DITERBITKAN" | "DITERIMA_SEBAGIAN" | "SELESAI" {
  if (isShortClosed) return "SELESAI";
  let anyReceived = false;
  let allReceived = poItems.length > 0;
  for (const item of poItems) {
    if (item.receivedCents > 0n) anyReceived = true;
    if (item.receivedCents < item.orderedCents) allReceived = false;
  }
  if (allReceived) return "SELESAI";
  if (anyReceived) return "DITERIMA_SEBAGIAN";
  return "DITERBITKAN";
}

async function validateAndResolvePoLinesInTx(
  tx: LedgerTx,
  input: {
    sourceType: BarangMasukSourceType;
    pesananPembelianId: number | null;
    gudangId: number;
    pemasokId: number | null;
    items: ReadonlyArray<{
      barangId: number;
      lokasiId: number | null;
      pesananPembelianItemId: number | null;
      quantity: string;
      hargaBeliSatuan: string;
      notes: string | null;
    }>;
  }
): Promise<
  Array<{
    barangId: number;
    lokasiId: number | null;
    pesananPembelianItemId: number | null;
    quantity: string;
    hargaBeliSatuan: string;
    notes: string | null;
  }>
> {
  if (input.sourceType === "LANGSUNG") {
    if (input.pesananPembelianId !== null) {
      throw new BarangMasukError(
        "Penerimaan Langsung tidak boleh menautkan Pesanan Pembelian.",
        400
      );
    }
    for (const item of input.items) {
      if (item.pesananPembelianItemId !== null) {
        throw new BarangMasukError(
          "Baris Penerimaan Langsung tidak boleh menautkan baris Pesanan Pembelian.",
          400
        );
      }
    }
    return [...input.items];
  }

  if (input.pesananPembelianId === null) {
    throw new BarangMasukError(
      "Pesanan Pembelian wajib dipilih untuk sumber penerimaan Dari Pesanan Pembelian.",
      400
    );
  }

  const [po] = await tx
    .select({
      id: pesananPembelian.id,
      documentNumber: pesananPembelian.documentNumber,
      gudangId: pesananPembelian.gudangId,
      pemasokId: pesananPembelian.pemasokId,
      status: pesananPembelian.status,
      isShortClosed: pesananPembelian.isShortClosed,
    })
    .from(pesananPembelian)
    .where(eq(pesananPembelian.id, input.pesananPembelianId))
    .limit(1);

  if (!po) {
    throw new BarangMasukError("Pesanan Pembelian tidak ditemukan.", 404);
  }

  if (
    po.isShortClosed ||
    (po.status !== "DITERBITKAN" && po.status !== "DITERIMA_SEBAGIAN")
  ) {
    throw new BarangMasukError(
      `Pesanan Pembelian ${po.documentNumber} tidak dapat diterima (harus berstatus Diterbitkan atau Diterima Sebagian dan tidak di-Short-Close).`,
      409
    );
  }

  if (input.gudangId !== po.gudangId) {
    throw new BarangMasukError(
      `Gudang tujuan harus sesuai dengan Gudang pada Pesanan Pembelian ${po.documentNumber}.`,
      400
    );
  }

  if (input.pemasokId !== po.pemasokId) {
    throw new BarangMasukError(
      `Pemasok harus sesuai dengan Pemasok pada Pesanan Pembelian ${po.documentNumber}.`,
      400
    );
  }

  const poItems = await tx
    .select({
      id: pesananPembelianItems.id,
      barangId: pesananPembelianItems.barangId,
      quantityOrdered: pesananPembelianItems.quantityOrdered,
      quantityReceived: pesananPembelianItems.quantityReceived,
      netUnitPrice: pesananPembelianItems.netUnitPrice,
    })
    .from(pesananPembelianItems)
    .where(eq(pesananPembelianItems.pesananPembelianId, po.id));

  const poItemMap = new Map(poItems.map((row) => [row.id, row]));
  const sumByPoItem = new Map<number, bigint>();

  const resolved = input.items.map((item, idx) => {
    if (item.pesananPembelianItemId === null) {
      throw new BarangMasukError(
        `Baris #${idx + 1}: Baris Pesanan Pembelian wajib ditautkan.`,
        400
      );
    }
    const poItem = poItemMap.get(item.pesananPembelianItemId);
    if (!poItem) {
      throw new BarangMasukError(
        `Baris #${idx + 1}: Baris Pesanan Pembelian tidak ditemukan pada PO ${po.documentNumber}.`,
        400
      );
    }
    if (poItem.barangId !== item.barangId) {
      throw new BarangMasukError(
        `Baris #${idx + 1}: Barang tidak sesuai dengan baris Pesanan Pembelian.`,
        400
      );
    }
    const qtyCents = parseDecimalToCentsBigInt(item.quantity);
    sumByPoItem.set(
      poItem.id,
      (sumByPoItem.get(poItem.id) ?? 0n) + qtyCents
    );
    return {
      ...item,
      // Authoritative MWA costing: always use net PO unit price (excluding PPN)
      hargaBeliSatuan: String(poItem.netUnitPrice),
    };
  });

  for (const [poItemId, addCents] of sumByPoItem.entries()) {
    const poItem = poItemMap.get(poItemId)!;
    const orderedCents = parseDecimalToCentsBigInt(String(poItem.quantityOrdered));
    const receivedCents = parseDecimalToCentsBigInt(String(poItem.quantityReceived));
    if (receivedCents + addCents > orderedCents) {
      throw new BarangMasukError(
        `Jumlah penerimaan melebihi sisa kuota Pesanan Pembelian ${po.documentNumber}.`,
        409
      );
    }
  }

  return resolved;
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
        ilike(pemasok.namaPemasok, pattern),
        ilike(pesananPembelian.documentNumber, pattern)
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

  if (filters.pesananPembelianId) {
    conditions.push(
      eq(barangMasuk.pesananPembelianId, filters.pesananPembelianId)
    );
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
    .leftJoin(
      pesananPembelian,
      eq(barangMasuk.pesananPembelianId, pesananPembelian.id)
    )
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
      pesananPembelianNumber: pesananPembelian.documentNumber,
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
    .leftJoin(
      pesananPembelian,
      eq(barangMasuk.pesananPembelianId, pesananPembelian.id)
    )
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
      pesananPembelianNumber: row.pesananPembelianNumber ?? null,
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
      pesananPembelianNumber: pesananPembelian.documentNumber,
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
    .leftJoin(
      pesananPembelian,
      eq(barangMasuk.pesananPembelianId, pesananPembelian.id)
    )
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
    pesananPembelianNumber: header.pesananPembelianNumber ?? null,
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
    source_type: string;
    pesanan_pembelian_id: number | null;
    pemasok_id: number | null;
    notes: string | null;
    status: string;
  }>(sql`
    SELECT id, document_number, gudang_id, source_type, pesanan_pembelian_id, pemasok_id, notes, status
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

  // Lock parent PO & its lines deterministically when receiving against a PO
  let lockedPo: {
    id: number;
    document_number: string;
    gudang_id: number;
    pemasok_id: number;
    status: string;
    is_short_closed: boolean;
  } | null = null;
  const lockedPoItemsById = new Map<
    number,
    {
      id: number;
      barang_id: number;
      quantity_ordered: string;
      quantity_received: string;
      net_unit_price: string;
    }
  >();
  const incomingByPoItem = new Map<number, bigint>();

  if (header.source_type === "PESANAN_PEMBELIAN") {
    if (header.pesanan_pembelian_id === null) {
      throw new BarangMasukError(
        "Dokumen Barang Masuk tertaut PO tidak memiliki ID Pesanan Pembelian.",
        400
      );
    }

    const poLockRes = await tx.execute<{
      id: number;
      document_number: string;
      gudang_id: number;
      pemasok_id: number;
      status: string;
      is_short_closed: boolean;
    }>(sql`
      SELECT id, document_number, gudang_id, pemasok_id, status, is_short_closed
      FROM pesanan_pembelian
      WHERE id = ${header.pesanan_pembelian_id}
      FOR UPDATE
    `);

    lockedPo = poLockRes.rows[0] ?? null;
    if (!lockedPo) {
      throw new BarangMasukError("Pesanan Pembelian tidak ditemukan.", 404);
    }
    if (
      lockedPo.is_short_closed ||
      (lockedPo.status !== "DITERBITKAN" &&
        lockedPo.status !== "DITERIMA_SEBAGIAN")
    ) {
      throw new BarangMasukError(
        `Pesanan Pembelian ${lockedPo.document_number} tidak dapat diterima (status saat ini: ${lockedPo.status}${lockedPo.is_short_closed ? ", Short-Close" : ""}).`,
        409
      );
    }
    if (
      Number(lockedPo.gudang_id) !== header.gudang_id ||
      Number(lockedPo.pemasok_id) !== header.pemasok_id
    ) {
      throw new BarangMasukError(
        `Gudang atau Pemasok pada dokumen tidak sesuai dengan Pesanan Pembelian ${lockedPo.document_number}.`,
        400
      );
    }

    const poItemsLockRes = await tx.execute<{
      id: number;
      barang_id: number;
      quantity_ordered: string;
      quantity_received: string;
      net_unit_price: string;
    }>(sql`
      SELECT id, barang_id, quantity_ordered, quantity_received, net_unit_price
      FROM pesanan_pembelian_items
      WHERE pesanan_pembelian_id = ${lockedPo.id}
      ORDER BY id ASC
      FOR UPDATE
    `);

    for (const row of poItemsLockRes.rows) {
      lockedPoItemsById.set(Number(row.id), {
        id: Number(row.id),
        barang_id: Number(row.barang_id),
        quantity_ordered: String(row.quantity_ordered),
        quantity_received: String(row.quantity_received),
        net_unit_price: String(row.net_unit_price),
      });
    }

    for (const line of lines) {
      if (line.pesananPembelianItemId === null) {
        throw new BarangMasukError(
          "Setiap baris penerimaan tertaut PO wajib merujuk ke baris Pesanan Pembelian.",
          400
        );
      }
      const poItem = lockedPoItemsById.get(line.pesananPembelianItemId);
      if (!poItem || poItem.barang_id !== line.barangId) {
        throw new BarangMasukError(
          `Baris Pesanan Pembelian tidak valid pada PO ${lockedPo.document_number}.`,
          400
        );
      }
      const qtyCents = parseDecimalToCentsBigInt(String(line.quantity));
      incomingByPoItem.set(
        poItem.id,
        (incomingByPoItem.get(poItem.id) ?? 0n) + qtyCents
      );
    }

    for (const [poItemId, addCents] of incomingByPoItem.entries()) {
      const poItem = lockedPoItemsById.get(poItemId)!;
      const orderedCents = parseDecimalToCentsBigInt(poItem.quantity_ordered);
      const receivedCents = parseDecimalToCentsBigInt(poItem.quantity_received);
      if (receivedCents + addCents > orderedCents) {
        throw new BarangMasukError(
          `Penerimaan ditolak: jumlah diterima melebihi batas pesanan pada PO ${lockedPo.document_number}.`,
          409
        );
      }
    }
  }

  let postResult;
  try {
    postResult = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines: lines.map((line) => {
        const poItem =
          line.pesananPembelianItemId !== null
            ? lockedPoItemsById.get(line.pesananPembelianItemId)
            : undefined;
        const unitCostStr = poItem
          ? poItem.net_unit_price
          : String(line.hargaBeliSatuan);
        return {
          gudangId: header.gudang_id,
          barangId: line.barangId,
          lokasiId: line.lokasiId,
          type: "MASUK" as const,
          quantityDeltaCents: parseDecimalToCents(String(line.quantity)),
          unitCostMicro: parseUnitCostToMicro(unitCostStr),
          note: line.notes ?? header.notes ?? null,
          documentNumber: header.document_number,
          documentType: "INB",
          documentId: header.id,
        };
      }),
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

  if (lockedPo) {
    const updatedPoItems: Array<{ orderedCents: bigint; receivedCents: bigint }> =
      [];
    for (const poItem of lockedPoItemsById.values()) {
      const orderedCents = parseDecimalToCentsBigInt(poItem.quantity_ordered);
      const prevReceivedCents = parseDecimalToCentsBigInt(
        poItem.quantity_received
      );
      const addCents = incomingByPoItem.get(poItem.id) ?? 0n;
      const nextReceivedCents = prevReceivedCents + addCents;
      if (addCents > 0n) {
        await tx
          .update(pesananPembelianItems)
          .set({
            quantityReceived: formatCentsBigIntToDecimal(nextReceivedCents),
          })
          .where(eq(pesananPembelianItems.id, poItem.id));
      }
      updatedPoItems.push({
        orderedCents,
        receivedCents: nextReceivedCents,
      });
    }

    const nextPoStatus = recalculatePoStatus(
      updatedPoItems,
      lockedPo.is_short_closed
    );
    await tx
      .update(pesananPembelian)
      .set({ status: nextPoStatus, updatedAt: now })
      .where(eq(pesananPembelian.id, lockedPo.id));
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
      details: `Memposting Barang Masuk ${header.document_number} (${lines.length} baris barang)${lockedPo ? ` untuk PO ${lockedPo.document_number}` : ""}.`,
    },
    tx
  );
}

export async function createBarangMasuk(
  input: BarangMasukCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<BarangMasukDetail> {
  const createdId = await db.transaction(async (tx) => {
    await validateBarangMasukReferencesInTx(tx, {
      gudangId: input.gudangId,
      pemasokId: input.pemasokId,
      items: input.items,
    });

    const resolvedItems = await validateAndResolvePoLinesInTx(tx, {
      sourceType: input.sourceType,
      pesananPembelianId: input.pesananPembelianId,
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
        pesananPembelianId:
          input.sourceType === "PESANAN_PEMBELIAN"
            ? input.pesananPembelianId
            : null,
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
      resolvedItems.map((item) => ({
        barangMasukId: created!.id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        pesananPembelianItemId:
          input.sourceType === "PESANAN_PEMBELIAN"
            ? item.pesananPembelianItemId
            : null,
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
        details: `Membuat draf Barang Masuk ${documentNumber} (${resolvedItems.length} baris barang).`,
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

    const resolvedItems = await validateAndResolvePoLinesInTx(tx, {
      sourceType: input.sourceType,
      pesananPembelianId: input.pesananPembelianId,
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
        pesananPembelianId:
          input.sourceType === "PESANAN_PEMBELIAN"
            ? input.pesananPembelianId
            : null,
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
      resolvedItems.map((item) => ({
        barangMasukId: id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        pesananPembelianItemId:
          input.sourceType === "PESANAN_PEMBELIAN"
            ? item.pesananPembelianItemId
            : null,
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
      source_type: string;
      pesanan_pembelian_id: number | null;
      status: string;
    }>(sql`
      SELECT id, document_number, source_type, pesanan_pembelian_id, status
      FROM barang_masuk
      WHERE id = ${id}
      FOR UPDATE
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

    // Reject VOID if any posted Retur Pembelian references this Barang Masuk
    const [postedRetur] = await tx
      .select({ documentNumber: returPembelian.documentNumber })
      .from(returPembelian)
      .where(
        and(
          eq(returPembelian.barangMasukId, id),
          eq(returPembelian.status, "TERPOSTING")
        )
      )
      .limit(1);
    if (postedRetur) {
      throw new BarangMasukError(
        `Barang Masuk ${existing.document_number} tidak dapat di-VOID karena masih memiliki Retur Pembelian terposting (${postedRetur.documentNumber}). Lakukan VOID pada Retur Pembelian terlebih dahulu.`,
        409
      );
    }

    // Lock PO & lines in the same order as postBarangMasukInTx to prevent deadlocks
    let lockedPo: { id: number; is_short_closed: boolean } | null = null;
    let lockedPoItems: Array<{
      id: number;
      quantity_ordered: string;
      quantity_received: string;
      quantity_returned: string;
    }> = [];
    const voidedByPoItem = new Map<number, bigint>();

    if (
      existing.source_type === "PESANAN_PEMBELIAN" &&
      existing.pesanan_pembelian_id !== null
    ) {
      const poLockRes = await tx.execute<{
        id: number;
        is_short_closed: boolean;
      }>(sql`
        SELECT id, is_short_closed
        FROM pesanan_pembelian
        WHERE id = ${existing.pesanan_pembelian_id}
        FOR UPDATE
      `);
      lockedPo = poLockRes.rows[0] ?? null;

      if (lockedPo) {
        const poItemsLockRes = await tx.execute<{
          id: number;
          quantity_ordered: string;
          quantity_received: string;
          quantity_returned: string;
        }>(sql`
          SELECT id, quantity_ordered, quantity_received, quantity_returned
          FROM pesanan_pembelian_items
          WHERE pesanan_pembelian_id = ${lockedPo.id}
          ORDER BY id ASC
          FOR UPDATE
        `);
        lockedPoItems = poItemsLockRes.rows.map((r) => ({
          id: Number(r.id),
          quantity_ordered: String(r.quantity_ordered),
          quantity_received: String(r.quantity_received),
          quantity_returned: String(r.quantity_returned),
        }));

        const inbLines = await tx
          .select({
            pesananPembelianItemId: barangMasukItems.pesananPembelianItemId,
            quantity: barangMasukItems.quantity,
          })
          .from(barangMasukItems)
          .where(eq(barangMasukItems.barangMasukId, id));

        for (const line of inbLines) {
          if (line.pesananPembelianItemId !== null) {
            const qtyCents = parseDecimalToCentsBigInt(String(line.quantity));
            voidedByPoItem.set(
              line.pesananPembelianItemId,
              (voidedByPoItem.get(line.pesananPembelianItemId) ?? 0n) + qtyCents
            );
          }
        }

        // Prevent quantity_received from dropping below quantity_returned on PO lines
        for (const poItem of lockedPoItems) {
          const subCents = voidedByPoItem.get(poItem.id) ?? 0n;
          if (subCents === 0n) continue;
          const curReceivedCents = parseDecimalToCentsBigInt(
            poItem.quantity_received
          );
          const curReturnedCents = parseDecimalToCentsBigInt(
            poItem.quantity_returned
          );
          if (curReceivedCents - subCents < curReturnedCents) {
            throw new BarangMasukError(
              `Barang Masuk ${existing.document_number} tidak dapat di-VOID karena jumlah diterima pada Pesanan Pembelian akan lebih kecil dari jumlah yang sudah diretur. Lakukan VOID pada Retur Pembelian terkait terlebih dahulu.`,
              409
            );
          }
        }
      }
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
    if (lockedPo) {
      const updatedPoItems: Array<{
        orderedCents: bigint;
        receivedCents: bigint;
      }> = [];
      for (const poItem of lockedPoItems) {
        const orderedCents = parseDecimalToCentsBigInt(poItem.quantity_ordered);
        const curReceivedCents = parseDecimalToCentsBigInt(
          poItem.quantity_received
        );
        const subCents = voidedByPoItem.get(poItem.id) ?? 0n;
        const nextReceivedCents =
          curReceivedCents > subCents ? curReceivedCents - subCents : 0n;
        if (subCents > 0n) {
          await tx
            .update(pesananPembelianItems)
            .set({
              quantityReceived: formatCentsBigIntToDecimal(nextReceivedCents),
            })
            .where(eq(pesananPembelianItems.id, poItem.id));
        }
        updatedPoItems.push({
          orderedCents,
          receivedCents: nextReceivedCents,
        });
      }

      const nextPoStatus = recalculatePoStatus(
        updatedPoItems,
        lockedPo.is_short_closed
      );
      await tx
        .update(pesananPembelian)
        .set({ status: nextPoStatus, updatedAt: now })
        .where(eq(pesananPembelian.id, lockedPo.id));
    }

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
