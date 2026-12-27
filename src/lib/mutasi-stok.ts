import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import { barang, mutasiStok, type Barang, type MutasiStok } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { parsePositiveIntId } from "@/lib/master-data";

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

export const opnameCreateSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  actualQuantity: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
      message: "Jumlah fisik harus berupa angka non-negatif (maksimal 2 angka desimal).",
    })
    .refine((val) => parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS, {
      message: "Jumlah melebihi batas maksimum.",
    }),
  note: z
    .string({ required_error: "Catatan stok opname wajib diisi." })
    .trim()
    .min(1, "Catatan stok opname wajib diisi.")
    .max(500, "Catatan maksimal 500 karakter."),
});

export interface RecordStockOpnameInput {
  barangId: number;
  actualQuantity: string;
  note: string;
  userId: number;
  username: string;
}

export async function recordStockOpname(
  db: AppDatabase,
  input: RecordStockOpnameInput
): Promise<RecordStockMutationResult> {
  const actualCents = parseDecimalToCents(input.actualQuantity);

  return db.transaction(async (tx) => {
    const lockResult = await tx.execute<{
      id: number;
      kode_sku: string;
      nama_barang: string;
      sisa_stok: string;
      is_archived: boolean;
    }>(
      sql`SELECT id, kode_sku, nama_barang, sisa_stok, is_archived FROM barang WHERE id = ${input.barangId} FOR UPDATE`
    );

    const lockedRow = lockResult.rows[0];
    if (!lockedRow) {
      throw new MutasiStokError("Barang tidak ditemukan.", 404);
    }

    if (lockedRow.is_archived) {
      throw new MutasiStokError(
        "Barang sudah diarsipkan dan tidak dapat di-opname.",
        409
      );
    }

    const currentCents = parseDecimalToCents(String(lockedRow.sisa_stok));
    const deltaCents = actualCents - currentCents;

    const quantityDeltaStr = formatCentsToDecimal(deltaCents);
    const resultingBalanceStr = formatCentsToDecimal(actualCents);

    const [createdMutasi] = await tx
      .insert(mutasiStok)
      .values({
        barangId: input.barangId,
        type: "OPNAME",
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

    await recordAuditLog(
      {
        actorUserId: input.userId,
        actorUsername: input.username,
        action: "STOK_OPNAME",
        details: `[${lockedRow.kode_sku}] ${lockedRow.nama_barang}: sistem ${formatCentsToDecimal(currentCents)} -> fisik ${resultingBalanceStr} (selisih ${deltaCents >= 0 ? "+" : ""}${quantityDeltaStr}). Catatan: ${input.note}`,
      },
      tx
    );

    return {
      mutasi: createdMutasi,
      barang: updatedBarang,
    };
  });
}

export const voidMutasiSchema = z.object({
  note: z
    .string({ required_error: "Catatan VOID wajib diisi." })
    .trim()
    .min(1, "Catatan VOID wajib diisi.")
    .max(500, "Catatan maksimal 500 karakter."),
});

export interface VoidStockMutationInput {
  mutasiId: number;
  note: string;
  userId: number;
  username: string;
}

export async function voidStockMutation(
  db: AppDatabase,
  input: VoidStockMutationInput
): Promise<RecordStockMutationResult> {
  try {
    return await db.transaction(async (tx) => {
      const targetResult = await tx.execute<{
        id: number;
        barang_id: number;
        type: string;
        quantity_delta: string;
      }>(
        sql`SELECT id, barang_id, type, quantity_delta FROM mutasi_stok WHERE id = ${input.mutasiId} FOR UPDATE`
      );

      const targetRow = targetResult.rows[0];
      if (!targetRow) {
        throw new MutasiStokError("Mutasi stok tidak ditemukan.", 404);
      }

      if (targetRow.type === "VOID") {
        throw new MutasiStokError("Mutasi VOID tidak dapat di-void lagi.", 409);
      }

      const existingVoid = await tx.execute<{ id: number }>(
        sql`SELECT id FROM mutasi_stok WHERE reference_mutasi_id = ${input.mutasiId} LIMIT 1`
      );
      if (existingVoid.rows[0]) {
        throw new MutasiStokError("Mutasi ini sudah pernah di-void.", 409);
      }

      const lockResult = await tx.execute<{
        id: number;
        kode_sku: string;
        nama_barang: string;
        sisa_stok: string;
        is_archived: boolean;
      }>(
        sql`SELECT id, kode_sku, nama_barang, sisa_stok, is_archived FROM barang WHERE id = ${targetRow.barang_id} FOR UPDATE`
      );

      const lockedBarang = lockResult.rows[0];
      if (!lockedBarang) {
        throw new MutasiStokError("Barang tidak ditemukan.", 404);
      }

      if (lockedBarang.is_archived) {
        throw new MutasiStokError(
          "Barang sudah diarsipkan dan tidak dapat di-void.",
          409
        );
      }

      const currentCents = parseDecimalToCents(String(lockedBarang.sisa_stok));
      const reversalDeltaCents = -parseDecimalToCents(String(targetRow.quantity_delta));
      const resultingCents = currentCents + reversalDeltaCents;

      if (resultingCents < 0) {
        throw new MutasiStokError(
          `Tidak dapat melakukan VOID karena akan menyebabkan sisa stok negatif. Sisa stok saat ini: ${formatCentsToDecimal(currentCents)}.`,
          409
        );
      }

      if (resultingCents > MAX_NUMERIC_12_2_CENTS) {
        throw new MutasiStokError("Hasil sisa stok melebihi batas maksimum.", 400);
      }

      const quantityDeltaStr = formatCentsToDecimal(reversalDeltaCents);
      const resultingBalanceStr = formatCentsToDecimal(resultingCents);

      const [createdMutasi] = await tx
        .insert(mutasiStok)
        .values({
          barangId: targetRow.barang_id,
          type: "VOID",
          quantityDelta: quantityDeltaStr,
          resultingBalance: resultingBalanceStr,
          note: input.note,
          referenceMutasiId: input.mutasiId,
          dibuatOleh: input.userId,
        })
        .returning();

      const [updatedBarang] = await tx
        .update(barang)
        .set({
          sisaStok: resultingBalanceStr,
          updatedAt: new Date(),
        })
        .where(eq(barang.id, targetRow.barang_id))
        .returning();

      await recordAuditLog(
        {
          actorUserId: input.userId,
          actorUsername: input.username,
          action: "MUTASI_VOID",
          details: `VOID mutasi #${input.mutasiId} (${targetRow.type} ${targetRow.quantity_delta}) pada [${lockedBarang.kode_sku}] ${lockedBarang.nama_barang}; sisa stok ${formatCentsToDecimal(currentCents)} -> ${resultingBalanceStr}. Catatan: ${input.note}`,
        },
        tx
      );

      return {
        mutasi: createdMutasi,
        barang: updatedBarang,
      };
    });
  } catch (err) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: string }).code === "23505"
    ) {
      throw new MutasiStokError("Mutasi ini sudah pernah di-void.", 409);
    }
    throw err;
  }
}

const ALLOWED_MUTASI_TYPES = new Set(["MASUK", "KELUAR", "OPNAME", "VOID"]);
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateBound(raw: string, bound: "start" | "end"): Date | null {
  if (DATE_ONLY_RE.test(raw)) {
    const suffix = bound === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
    const parsed = new Date(`${raw}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export type MutasiStokFilterResult =
  | { ok: true; whereClause: SQL | undefined }
  | { ok: false; error: string };

/**
 * Builds the shared Drizzle WHERE clause for Mutasi Stok listing and report exports.
 */
export function buildMutasiStokFilters(
  searchParams: URLSearchParams
): MutasiStokFilterResult {
  const barangIdParam = searchParams.get("barangId")?.trim() ?? "";
  const typeParam = searchParams.get("type")?.trim().toUpperCase() ?? "";
  const dibuatOlehParam = searchParams.get("dibuatOleh")?.trim() ?? "";
  const startDateParam = searchParams.get("startDate")?.trim() ?? "";
  const endDateParam = searchParams.get("endDate")?.trim() ?? "";

  const conditions: SQL[] = [];

  if (barangIdParam) {
    const bId = parsePositiveIntId(barangIdParam);
    if (!bId) {
      return { ok: false, error: "Filter barang tidak valid." };
    }
    conditions.push(eq(mutasiStok.barangId, bId));
  }

  if (typeParam) {
    if (!ALLOWED_MUTASI_TYPES.has(typeParam)) {
      return { ok: false, error: "Filter jenis mutasi tidak valid." };
    }
    conditions.push(
      eq(mutasiStok.type, typeParam as "MASUK" | "KELUAR" | "OPNAME" | "VOID")
    );
  }

  if (dibuatOlehParam) {
    const actorId = parsePositiveIntId(dibuatOlehParam);
    if (!actorId) {
      return { ok: false, error: "Filter pembuat tidak valid." };
    }
    conditions.push(eq(mutasiStok.dibuatOleh, actorId));
  }

  if (startDateParam) {
    const startDate = parseDateBound(startDateParam, "start");
    if (!startDate) {
      return { ok: false, error: "Format tanggal mulai tidak valid." };
    }
    conditions.push(gte(mutasiStok.createdAt, startDate));
  }

  if (endDateParam) {
    const endDate = parseDateBound(endDateParam, "end");
    if (!endDate) {
      return { ok: false, error: "Format tanggal akhir tidak valid." };
    }
    conditions.push(lte(mutasiStok.createdAt, endDate));
  }

  return {
    ok: true,
    whereClause: conditions.length > 0 ? and(...conditions) : undefined,
  };
}
