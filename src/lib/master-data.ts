import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import { barang, gudang, stokGudang } from "@/db/schema";
import { escapeIlike } from "@/lib/sql-utils";

export const masterNameSchema = z.object({
  name: z
    .string({ required_error: "Nama wajib diisi." })
    .trim()
    .min(1, "Nama tidak boleh kosong.")
    .max(100, "Nama maksimal 100 karakter."),
});

const stokMinimumField = z
  .union([z.string(), z.number()])
  .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
  .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
    message: "Stok minimum harus berupa angka non-negatif (maksimal 2 angka desimal).",
  })
  .transform((val) => Number(val).toFixed(2))
  .refine((val) => Number(val) <= 9999999999.99, {
    message: "Stok minimum melebihi batas maksimum.",
  });

const optionalNullableText = (maxLen: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine((val) => val === undefined || val === null || val.length <= maxLen, {
      message: `${label} maksimal ${maxLen} karakter.`,
    });

const optionalNullableIdrPrice = (label: string) =>
  z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === "number") {
        if (!Number.isFinite(val)) return "__INVALID__";
        return String(val);
      }
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine(
      (val) =>
        val === undefined ||
        val === null ||
        /^\d+(\.\d{1,2})?$/.test(val),
      {
        message: `${label} harus berupa angka non-negatif (maksimal 2 angka desimal).`,
      }
    )
    .transform((val) => {
      if (val === undefined || val === null) return val;
      return Number(val).toFixed(2);
    })
    .refine(
      (val) =>
        val === undefined || val === null || Number(val) <= 999999999999.99,
      {
        message: `${label} melebihi batas maksimum.`,
      }
    );

export const barangCreateSchema = z.object({
  kodeSku: z
    .string({ required_error: "Kode SKU wajib diisi." })
    .trim()
    .min(1, "Kode SKU tidak boleh kosong.")
    .max(100, "Kode SKU maksimal 100 karakter."),
  namaBarang: z
    .string({ required_error: "Nama barang wajib diisi." })
    .trim()
    .min(1, "Nama barang tidak boleh kosong.")
    .max(200, "Nama barang maksimal 200 karakter."),
  kategoriId: z
    .union([z.number().int().positive(), z.null()])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  merekId: z
    .union([z.number().int().positive(), z.null()])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  satuanId: z
    .number({ required_error: "Satuan wajib dipilih." })
    .int("Satuan tidak valid.")
    .positive("Satuan wajib dipilih."),
  barcode: optionalNullableText(100, "Barcode").transform((val) =>
    val === undefined ? null : val
  ),
  deskripsi: optionalNullableText(1000, "Deskripsi").transform((val) =>
    val === undefined ? null : val
  ),
  hargaBeliDefault: optionalNullableIdrPrice("Harga beli default").transform(
    (val) => (val === undefined ? null : val)
  ),
  hargaJualDefault: optionalNullableIdrPrice("Harga jual default").transform(
    (val) => (val === undefined ? null : val)
  ),
  stokMinimum: stokMinimumField.optional().default("0.00"),
});

export const barangUpdateSchema = z
  .object({
    kodeSku: z
      .string()
      .trim()
      .min(1, "Kode SKU tidak boleh kosong.")
      .max(100, "Kode SKU maksimal 100 karakter.")
      .optional(),
    namaBarang: z
      .string()
      .trim()
      .min(1, "Nama barang tidak boleh kosong.")
      .max(200, "Nama barang maksimal 200 karakter.")
      .optional(),
    kategoriId: z.union([z.number().int().positive(), z.null()]).optional(),
    merekId: z.union([z.number().int().positive(), z.null()]).optional(),
    satuanId: z.number().int("Satuan tidak valid.").positive("Satuan tidak valid.").optional(),
    barcode: optionalNullableText(100, "Barcode"),
    deskripsi: optionalNullableText(1000, "Deskripsi"),
    hargaBeliDefault: optionalNullableIdrPrice("Harga beli default"),
    hargaJualDefault: optionalNullableIdrPrice("Harga jual default"),
    stokMinimum: stokMinimumField.optional(),
    isArchived: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null) {
    const rec = err as { code?: unknown; cause?: unknown };
    if (typeof rec.code === "string") return rec.code;
    if (typeof rec.cause === "object" && rec.cause !== null) {
      const causeCode = (rec.cause as { code?: unknown }).code;
      if (typeof causeCode === "string") return causeCode;
    }
  }
  return undefined;
}

export function getPgConstraintName(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null) {
    const rec = err as { constraint?: unknown; cause?: unknown };
    if (typeof rec.constraint === "string") return rec.constraint;
    if (typeof rec.cause === "object" && rec.cause !== null) {
      const causeConstraint = (rec.cause as { constraint?: unknown }).constraint;
      if (typeof causeConstraint === "string") return causeConstraint;
    }
  }
  return undefined;
}

export interface BarangStokGudangBreakdown {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
  sisaStok: string;
}

export async function fetchStokPerGudangMap(
  db: AppDatabase,
  barangIds: number[]
): Promise<Map<number, BarangStokGudangBreakdown[]>> {
  const map = new Map<number, BarangStokGudangBreakdown[]>();
  if (barangIds.length === 0) return map;

  const rows = await db
    .select({
      barangId: stokGudang.barangId,
      gudangId: gudang.id,
      kodeGudang: gudang.kodeGudang,
      namaGudang: gudang.namaGudang,
      isDefault: gudang.isDefault,
      sisaStok: stokGudang.sisaStok,
    })
    .from(stokGudang)
    .innerJoin(gudang, eq(stokGudang.gudangId, gudang.id))
    .where(and(inArray(stokGudang.barangId, barangIds), eq(gudang.isArchived, false)))
    .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id));

  for (const row of rows) {
    const list = map.get(row.barangId) ?? [];
    list.push({
      gudangId: row.gudangId,
      kodeGudang: row.kodeGudang,
      namaGudang: row.namaGudang,
      isDefault: row.isDefault,
      sisaStok: row.sisaStok,
    });
    map.set(row.barangId, list);
  }

  return map;
}

export async function hasBarangMutasiStok(db: AppDatabase, barangId: number): Promise<boolean> {
  const regResult = await db.execute<{ reg: string | null }>(
    sql`SELECT to_regclass('public.mutasi_stok')::text AS reg`
  );
  const exists = regResult.rows[0]?.reg;
  if (!exists) {
    return false;
  }

  const mutasiResult = await db.execute<{ found: number }>(
    sql`SELECT 1 AS found FROM mutasi_stok WHERE barang_id = ${barangId} LIMIT 1`
  );
  return mutasiResult.rows.length > 0;
}

export type BarangFilterResult =
  | { ok: true; whereClause: SQL | undefined }
  | { ok: false; error: string };

/**
 * Builds the shared Drizzle WHERE clause for Barang listing and Sisa Stok report exports.
 */
export function buildBarangFilters(searchParams: URLSearchParams): BarangFilterResult {
  const q = searchParams.get("q")?.trim() ?? "";
  const kategoriIdParam = searchParams.get("kategoriId")?.trim() ?? "";
  const merekIdParam = searchParams.get("merekId")?.trim() ?? "";
  const statusParam = (searchParams.get("status")?.trim() ?? "semua").toLowerCase();
  const archivedParam = (searchParams.get("archived")?.trim() ?? "false").toLowerCase();

  const conditions: SQL[] = [];

  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(barang.kodeSku, pattern),
        ilike(barang.namaBarang, pattern),
        ilike(barang.barcode, pattern)
      )!
    );
  }

  if (kategoriIdParam === "none") {
    conditions.push(isNull(barang.kategoriId));
  } else if (kategoriIdParam) {
    const katId = parsePositiveIntId(kategoriIdParam);
    if (!katId) {
      return { ok: false, error: "Filter kategori tidak valid." };
    }
    conditions.push(eq(barang.kategoriId, katId));
  }

  if (merekIdParam === "none") {
    conditions.push(isNull(barang.merekId));
  } else if (merekIdParam) {
    const mrkId = parsePositiveIntId(merekIdParam);
    if (!mrkId) {
      return { ok: false, error: "Filter merek tidak valid." };
    }
    conditions.push(eq(barang.merekId, mrkId));
  }

  if (archivedParam === "true") {
    conditions.push(eq(barang.isArchived, true));
  } else if (archivedParam === "false") {
    conditions.push(eq(barang.isArchived, false));
  } else if (archivedParam !== "all") {
    return { ok: false, error: "Filter arsip tidak valid." };
  }

  if (statusParam === "habis") {
    conditions.push(sql`${barang.sisaStok} <= 0`);
  } else if (statusParam === "menipis" || statusParam === "stok_menipis") {
    conditions.push(sql`${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum}`);
  } else if (statusParam === "aman") {
    conditions.push(sql`${barang.sisaStok} > ${barang.stokMinimum}`);
  } else if (statusParam !== "semua") {
    return { ok: false, error: "Filter status stok tidak valid." };
  }

  return {
    ok: true,
    whereClause: conditions.length > 0 ? and(...conditions) : undefined,
  };
}
