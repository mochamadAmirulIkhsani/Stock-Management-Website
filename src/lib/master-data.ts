import { and, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import { barang } from "@/db/schema";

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
  satuanId: z
    .number({ required_error: "Satuan wajib dipilih." })
    .int("Satuan tidak valid.")
    .positive("Satuan wajib dipilih."),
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
    satuanId: z.number().int("Satuan tidak valid.").positive("Satuan tidak valid.").optional(),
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
  const statusParam = (searchParams.get("status")?.trim() ?? "semua").toLowerCase();
  const archivedParam = (searchParams.get("archived")?.trim() ?? "false").toLowerCase();

  const conditions: SQL[] = [];

  if (q) {
    const pattern = `%${q}%`;
    conditions.push(or(ilike(barang.kodeSku, pattern), ilike(barang.namaBarang, pattern))!);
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
