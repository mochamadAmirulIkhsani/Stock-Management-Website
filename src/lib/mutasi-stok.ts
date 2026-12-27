import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import { barang, mutasiStok, type Barang, type MutasiStok } from "@/db/schema";

const MAX_NUMERIC_12_2_CENTS = 999999999999; // 9,999,999,999.99 * 100

/**
 * Parses a positive or non-negative decimal string (up to 2 decimal places)
 * into exact integer cents to avoid IEEE-754 floating-point drift.
 */
export function parseDecimalToCents(raw: string): number {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const cents = Number(wholePart) * 100 + Number(paddedFrac);
  return negative ? -cents : cents;
}

export function formatCentsToDecimal(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export const mutasiCreateSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  type: z.enum(["MASUK", "KELUAR"], {
    errorMap: () => ({ message: "Jenis mutasi harus MASUK atau KELUAR." }),
  }),
  quantity: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
      message: "Jumlah harus berupa angka positif (maksimal 2 angka desimal).",
    })
    .refine((val) => parseDecimalToCents(val) > 0, {
      message: "Jumlah mutasi harus lebih besar dari 0.",
    })
    .refine((val) => parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS, {
      message: "Jumlah melebihi batas maksimum.",
    }),
  note: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan maksimal 500 karakter.",
    }),
});

export class MutasiStokError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "MutasiStokError";
    this.status = status;
  }
}

export interface RecordStockMutationInput {
  barangId: number;
  type: "MASUK" | "KELUAR";
  quantity: string;
  note: string | null;
  userId: number;
}

export interface RecordStockMutationResult {
  mutasi: MutasiStok;
  barang: Barang;
}

export async function recordStockMutation(
  db: AppDatabase,
  input: RecordStockMutationInput
): Promise<RecordStockMutationResult> {
  const qtyCents = parseDecimalToCents(input.quantity);
  const deltaCents = input.type === "MASUK" ? qtyCents : -qtyCents;

  return db.transaction(async (tx) => {
    const lockResult = await tx.execute<{
      id: number;
      sisa_stok: string;
      is_archived: boolean;
    }>(
      sql`SELECT id, sisa_stok, is_archived FROM barang WHERE id = ${input.barangId} FOR UPDATE`
    );

    const lockedRow = lockResult.rows[0];
    if (!lockedRow) {
      throw new MutasiStokError("Barang tidak ditemukan.", 404);
    }

    if (lockedRow.is_archived) {
      throw new MutasiStokError(
        "Barang sudah diarsipkan dan tidak dapat dimutasi.",
        409
      );
    }

    const currentCents = parseDecimalToCents(String(lockedRow.sisa_stok));
    const resultingCents = currentCents + deltaCents;

    if (resultingCents < 0) {
      throw new MutasiStokError(
        `Stok tidak mencukupi. Sisa stok saat ini: ${formatCentsToDecimal(currentCents)}.`,
        409
      );
    }

    if (resultingCents > MAX_NUMERIC_12_2_CENTS) {
      throw new MutasiStokError(
        "Hasil sisa stok melebihi batas maksimum.",
        400
      );
    }

    const quantityDeltaStr = formatCentsToDecimal(deltaCents);
    const resultingBalanceStr = formatCentsToDecimal(resultingCents);

    const [createdMutasi] = await tx
      .insert(mutasiStok)
      .values({
        barangId: input.barangId,
        type: input.type,
        quantityDelta: quantityDeltaStr,
        resultingBalance: resultingBalanceStr,
        note: input.note,
        dibuatOleh: input.userId,
      })
      .returning();

    const [updatedBarang] = await tx
      .update(barang)
      .set({
        sisaStok: resultingBalanceStr,
        updatedAt: new Date(),
      })
      .where(eq(barang.id, input.barangId))
      .returning();

    return {
      mutasi: createdMutasi,
      barang: updatedBarang,
    };
  });
}
