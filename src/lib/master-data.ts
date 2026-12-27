import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";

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
