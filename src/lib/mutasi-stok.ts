import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import {
  barang,
  gudang,
  mutasiStok,
  stokGudang,
  type Barang,
  type Gudang,
  type MutasiStok,
} from "@/db/schema";
import { recordAuditLog, type AuditAction } from "@/lib/audit";
import { parsePositiveIntId } from "@/lib/master-data";
import { evaluateLowStockAlertsInTx } from "@/lib/notifications";
import {
  divValueCentsByQtyCentsToUnitCostMicro,
  formatCentsBigIntToDecimal,
  formatMicroToUnitCost,
  MAX_UNIT_COST_MICRO,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

export type LedgerTx = Pick<
  AppDatabase,
  "select" | "insert" | "update" | "execute"
>;

export type MutasiType =
  | "MASUK"
  | "KELUAR"
  | "OPNAME"
  | "PENYESUAIAN"
  | "TRANSFER_KELUAR"
  | "TRANSFER_MASUK"
  | "REVALUASI"
  | "RETUR_PEMBELIAN"
  | "VOID";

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

export class MutasiStokError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "MutasiStokError";
    this.status = status;
  }
}

export async function resolveDefaultGudang(
  txOrDb: LedgerTx
): Promise<Pick<Gudang, "id" | "kodeGudang" | "namaGudang">> {
  const [row] = await txOrDb
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      namaGudang: gudang.namaGudang,
    })
    .from(gudang)
    .where(and(eq(gudang.isDefault, true), eq(gudang.isArchived, false)))
    .limit(1);

  if (!row) {
    throw new MutasiStokError("Gudang default aktif tidak ditemukan.", 409);
  }
  return row;
}

export interface StockMutationLineInput {
  gudangId: number;
  barangId: number;
  lokasiId?: number | null;
  type: Exclude<MutasiType, "VOID" | "REVALUASI">;
  quantityDeltaCents: number;
  /** Optional explicit unit cost (4-decimal fixed-point micro-units) for MASUK, TRANSFER_MASUK, or positive PENYESUAIAN/OPNAME. */
  unitCostMicro?: bigint | null;
  /** Optional pairing key inside a single postWarehouseMutationsInTx call so TRANSFER_MASUK inherits the exact cost locked by TRANSFER_KELUAR. */
  transferCostKey?: string;
  note: string | null;
  documentNumber?: string | null;
  documentType?: string | null;
  documentId?: number | null;
}

export interface PostWarehouseMutationsInput {
  userId: number;
  lines: readonly StockMutationLineInput[];
}

export interface PostWarehouseMutationsResult {
  mutasi: MutasiStok[];
  updatedBarangById: Map<number, Barang>;
  updatedStokGudangCents: Map<string, number>;
}

interface WarehouseValuationState {
  qtyCents: bigint;
  unitCostMicro: bigint;
  totalValueCents: bigint;
}

interface ValuationSnapshot {
  unitCostMicro: bigint;
  totalCostDeltaCents: bigint;
  resultingUnitCostMicro: bigint;
  resultingTotalValueCents: bigint;
}

function applyMwaAddition(
  state: WarehouseValuationState,
  deltaQtyCents: bigint,
  resultingQtyCents: bigint,
  unitCostMicro: bigint
): ValuationSnapshot {
  const totalCostDeltaCents = mulQtyAndUnitCostToValueCents(
    deltaQtyCents,
    unitCostMicro
  );
  const resultingTotalValueCents = state.totalValueCents + totalCostDeltaCents;
  const resultingUnitCostMicro =
    resultingQtyCents > 0n
      ? divValueCentsByQtyCentsToUnitCostMicro(
          resultingTotalValueCents,
          resultingQtyCents
        )
      : 0n;
  return {
    unitCostMicro,
    totalCostDeltaCents,
    resultingUnitCostMicro,
    resultingTotalValueCents,
  };
}

function applyMwaDeduction(
  state: WarehouseValuationState,
  deltaQtyCents: bigint,
  resultingQtyCents: bigint
): ValuationSnapshot {
  const unitCostMicro = state.unitCostMicro;
  if (resultingQtyCents === 0n) {
    return {
      unitCostMicro,
      totalCostDeltaCents: -state.totalValueCents,
      resultingUnitCostMicro: 0n,
      resultingTotalValueCents: 0n,
    };
  }
  const deduct = mulQtyAndUnitCostToValueCents(-deltaQtyCents, unitCostMicro);
  if (state.totalValueCents - deduct <= 0n) {
    return {
      unitCostMicro,
      totalCostDeltaCents: -state.totalValueCents,
      resultingUnitCostMicro: 0n,
      resultingTotalValueCents: 0n,
    };
  }
  return {
    unitCostMicro,
    totalCostDeltaCents: -deduct,
    resultingUnitCostMicro: state.unitCostMicro,
    resultingTotalValueCents: state.totalValueCents - deduct,
  };
}

function computeVoidValuationSnapshot(
  state: WarehouseValuationState,
  resultingQtyCents: bigint,
  origUnitCostRaw: string | null,
  origTotalCostDeltaRaw: string | null
): ValuationSnapshot {
  if (origUnitCostRaw === null || origTotalCostDeltaRaw === null) {
    // Legacy v1/M2 row with NULL valuation snapshot
    const resultingTotalValueCents =
      resultingQtyCents === 0n ? 0n : state.totalValueCents;
    const resultingUnitCostMicro =
      resultingQtyCents === 0n
        ? 0n
        : divValueCentsByQtyCentsToUnitCostMicro(
            resultingTotalValueCents,
            resultingQtyCents
          );
    return {
      unitCostMicro: 0n,
      totalCostDeltaCents: 0n,
      resultingUnitCostMicro,
      resultingTotalValueCents,
    };
  }

  const unitCostMicro = parseUnitCostToMicro(String(origUnitCostRaw));
  const totalCostDeltaCents = -parseDecimalToCentsBigInt(
    String(origTotalCostDeltaRaw)
  );

  if (resultingQtyCents === 0n) {
    return {
      unitCostMicro,
      totalCostDeltaCents,
      resultingUnitCostMicro: 0n,
      resultingTotalValueCents: 0n,
    };
  }

  const rawNewValue = state.totalValueCents + totalCostDeltaCents;
  if (rawNewValue <= 0n) {
    // Non-negative valuation clamp when sisa_stok > 0
    return {
      unitCostMicro,
      totalCostDeltaCents,
      resultingUnitCostMicro: 0n,
      resultingTotalValueCents: 0n,
    };
  }

  return {
    unitCostMicro,
    totalCostDeltaCents,
    resultingUnitCostMicro: divValueCentsByQtyCentsToUnitCostMicro(
      rawNewValue,
      resultingQtyCents
    ),
    resultingTotalValueCents: rawNewValue,
  };
}

function pairKey(gudangId: number, barangId: number): string {
  return `${gudangId}:${barangId}`;
}

/**
 * Reusable multi-warehouse stock ledger & MWA valuation engine.
 * Acquires deterministic FOR UPDATE locks in ascending `barang_id`, `gudang_id`,
 * and `(gudang_id, barang_id)` order, rejects any negative per-warehouse balance,
 * appends immutable `mutasi_stok` entries with 4 valuation snapshot columns,
 * updates `stok_gudang.sisa_stok`, `biaya_rata_rata`, and `nilai_persediaan`,
 * and atomically synchronizes global `barang.sisa_stok = SUM(stok_gudang.sisa_stok)`.
 */
export async function postWarehouseMutationsInTx(
  tx: LedgerTx,
  input: PostWarehouseMutationsInput
): Promise<PostWarehouseMutationsResult> {
  if (input.lines.length === 0) {
    return {
      mutasi: [],
      updatedBarangById: new Map(),
      updatedStokGudangCents: new Map(),
    };
  }

  const uniqueBarangIds = Array.from(
    new Set(input.lines.map((l) => l.barangId))
  ).sort((a, b) => a - b);

  const uniqueGudangIds = Array.from(
    new Set(input.lines.map((l) => l.gudangId))
  ).sort((a, b) => a - b);

  const uniquePairs = Array.from(
    new Map(
      input.lines.map((l) => [
        pairKey(l.gudangId, l.barangId),
        { gudangId: l.gudangId, barangId: l.barangId },
      ])
    ).values()
  ).sort((a, b) =>
    a.gudangId !== b.gudangId
      ? a.gudangId - b.gudangId
      : a.barangId - b.barangId
  );

  // 1. Lock barang rows in ascending id order
  const barangLockRes = await tx.execute<{
    id: number;
    kode_sku: string;
    nama_barang: string;
    is_archived: boolean;
    harga_beli_default: string | null;
  }>(sql`
    SELECT id, kode_sku, nama_barang, is_archived, harga_beli_default
    FROM barang
    WHERE id IN (${sql.join(
      uniqueBarangIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);

  const barangById = new Map(barangLockRes.rows.map((r) => [r.id, r]));
  for (const bId of uniqueBarangIds) {
    const row = barangById.get(bId);
    if (!row) {
      throw new MutasiStokError("Barang tidak ditemukan.", 404);
    }
    if (row.is_archived) {
      throw new MutasiStokError(
        `Barang [${row.kode_sku}] sudah diarsipkan dan tidak dapat dimutasi.`,
        409
      );
    }
  }

  // 2. Lock gudang rows in ascending id order
  const gudangLockRes = await tx.execute<{
    id: number;
    kode_gudang: string;
    nama_gudang: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_gudang, nama_gudang, is_archived
    FROM gudang
    WHERE id IN (${sql.join(
      uniqueGudangIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);

  const gudangById = new Map(gudangLockRes.rows.map((r) => [r.id, r]));
  for (const gId of uniqueGudangIds) {
    const row = gudangById.get(gId);
    if (!row) {
      throw new MutasiStokError("Gudang tidak ditemukan.", 404);
    }
    if (row.is_archived) {
      throw new MutasiStokError(
        `Gudang [${row.kode_gudang}] sudah diarsipkan dan tidak dapat digunakan.`,
        409
      );
    }
  }

  // 3. Upsert missing stok_gudang rows then lock in deterministic ascending (gudang_id, barang_id) order
  for (const pair of uniquePairs) {
    await tx
      .insert(stokGudang)
      .values({
        gudangId: pair.gudangId,
        barangId: pair.barangId,
        sisaStok: "0.00",
        biayaRataRata: "0.0000",
        nilaiPersediaan: "0.00",
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  const pairCondition = sql.join(
    uniquePairs.map(
      (p) => sql`(gudang_id = ${p.gudangId} AND barang_id = ${p.barangId})`
    ),
    sql` OR `
  );

  const stokLockRes = await tx.execute<{
    id: number;
    gudang_id: number;
    barang_id: number;
    sisa_stok: string;
    biaya_rata_rata: string;
    nilai_persediaan: string;
  }>(sql`
    SELECT id, gudang_id, barang_id, sisa_stok, biaya_rata_rata, nilai_persediaan
    FROM stok_gudang
    WHERE ${pairCondition}
    ORDER BY gudang_id ASC, barang_id ASC
    FOR UPDATE
  `);

  const runningState = new Map<string, WarehouseValuationState>();
  const runningCents = new Map<string, number>();
  for (const row of stokLockRes.rows) {
    const key = pairKey(row.gudang_id, row.barang_id);
    const qtyCentsNum = parseDecimalToCents(String(row.sisa_stok));
    runningCents.set(key, qtyCentsNum);
    runningState.set(key, {
      qtyCents: BigInt(qtyCentsNum),
      unitCostMicro: parseUnitCostToMicro(String(row.biaya_rata_rata ?? "0.0000")),
      totalValueCents: parseDecimalToCentsBigInt(String(row.nilai_persediaan ?? "0.00")),
    });
  }

  // 4. Validate, compute MWA snapshots, and insert mutasi_stok rows
  const createdMutasi: MutasiStok[] = [];
  const transferCostByKey = new Map<string, bigint>();

  for (const line of input.lines) {
    const key = pairKey(line.gudangId, line.barangId);
    const state = runningState.get(key) ?? {
      qtyCents: 0n,
      unitCostMicro: 0n,
      totalValueCents: 0n,
    };
    const currentCents = Number(state.qtyCents);
    const resultingCents = currentCents + line.quantityDeltaCents;

    if (resultingCents < 0) {
      const b = barangById.get(line.barangId);
      const g = gudangById.get(line.gudangId);
      throw new MutasiStokError(
        `Stok tidak mencukupi untuk ${b ? `[${b.kode_sku}] ` : ""}di ${g?.nama_gudang ?? "gudang"}. Sisa stok saat ini: ${formatCentsToDecimal(currentCents)}.`,
        409
      );
    }

    if (resultingCents > MAX_NUMERIC_12_2_CENTS) {
      throw new MutasiStokError(
        "Hasil sisa stok melebihi batas maksimum.",
        400
      );
    }

    const deltaQty = BigInt(line.quantityDeltaCents);
    const resultingQty = BigInt(resultingCents);
    const bRow = barangById.get(line.barangId);
    const defaultBuyMicro =
      bRow && bRow.harga_beli_default !== null
        ? parseUnitCostToMicro(String(bRow.harga_beli_default))
        : 0n;

    let snapshot: ValuationSnapshot;

    if (line.type === "MASUK") {
      const unitCostMicro =
        line.unitCostMicro !== undefined && line.unitCostMicro !== null
          ? line.unitCostMicro
          : defaultBuyMicro;
      snapshot = applyMwaAddition(state, deltaQty, resultingQty, unitCostMicro);
    } else if (
      line.type === "KELUAR" ||
      line.type === "TRANSFER_KELUAR" ||
      line.type === "RETUR_PEMBELIAN"
    ) {
      snapshot = applyMwaDeduction(state, deltaQty, resultingQty);
      if (line.type === "TRANSFER_KELUAR" && line.transferCostKey) {
        transferCostByKey.set(line.transferCostKey, snapshot.unitCostMicro);
      }
    } else if (line.type === "TRANSFER_MASUK") {
      const unitCostMicro =
        line.unitCostMicro !== undefined && line.unitCostMicro !== null
          ? line.unitCostMicro
          : line.transferCostKey
            ? (transferCostByKey.get(line.transferCostKey) ?? 0n)
            : 0n;
      snapshot = applyMwaAddition(state, deltaQty, resultingQty, unitCostMicro);
    } else {
      // PENYESUAIAN or OPNAME
      if (deltaQty < 0n) {
        snapshot = applyMwaDeduction(state, deltaQty, resultingQty);
      } else if (deltaQty > 0n) {
        const unitCostMicro =
          line.unitCostMicro !== undefined && line.unitCostMicro !== null
            ? line.unitCostMicro
            : state.unitCostMicro > 0n
              ? state.unitCostMicro
              : defaultBuyMicro;
        snapshot = applyMwaAddition(
          state,
          deltaQty,
          resultingQty,
          unitCostMicro
        );
      } else {
        snapshot = {
          unitCostMicro: state.unitCostMicro,
          totalCostDeltaCents: 0n,
          resultingUnitCostMicro: state.unitCostMicro,
          resultingTotalValueCents: state.totalValueCents,
        };
      }
    }

    const {
      unitCostMicro,
      totalCostDeltaCents,
      resultingUnitCostMicro,
      resultingTotalValueCents,
    } = snapshot;

    runningCents.set(key, resultingCents);
    runningState.set(key, {
      qtyCents: resultingQty,
      unitCostMicro: resultingUnitCostMicro,
      totalValueCents: resultingTotalValueCents,
    });

    const [inserted] = await tx
      .insert(mutasiStok)
      .values({
        gudangId: line.gudangId,
        lokasiId: line.lokasiId ?? null,
        barangId: line.barangId,
        type: line.type,
        quantityDelta: formatCentsToDecimal(line.quantityDeltaCents),
        resultingBalance: formatCentsToDecimal(resultingCents),
        unitCost: formatMicroToUnitCost(unitCostMicro),
        totalCostDelta: formatCentsBigIntToDecimal(totalCostDeltaCents),
        resultingUnitCost: formatMicroToUnitCost(resultingUnitCostMicro),
        resultingTotalValue: formatCentsBigIntToDecimal(resultingTotalValueCents),
        note: line.note,
        documentNumber: line.documentNumber ?? null,
        documentType: line.documentType ?? null,
        documentId: line.documentId ?? null,
        dibuatOleh: input.userId,
      })
      .returning();

    createdMutasi.push(inserted!);
  }

  // 5. Update stok_gudang rows (sisa_stok + biaya_rata_rata + nilai_persediaan)
  const now = new Date();
  for (const pair of uniquePairs) {
    const key = pairKey(pair.gudangId, pair.barangId);
    const finalState = runningState.get(key) ?? {
      qtyCents: 0n,
      unitCostMicro: 0n,
      totalValueCents: 0n,
    };
    await tx
      .update(stokGudang)
      .set({
        sisaStok: formatCentsBigIntToDecimal(finalState.qtyCents),
        biayaRataRata: formatMicroToUnitCost(finalState.unitCostMicro),
        nilaiPersediaan: formatCentsBigIntToDecimal(finalState.totalValueCents),
        updatedAt: now,
      })
      .where(
        and(
          eq(stokGudang.gudangId, pair.gudangId),
          eq(stokGudang.barangId, pair.barangId)
        )
      );
  }

  // 6. Synchronize global barang.sisa_stok = SUM(stok_gudang.sisa_stok)
  const updatedBarangById = new Map<number, Barang>();
  for (const bId of uniqueBarangIds) {
    const sumRes = await tx.execute<{ total: string }>(sql`
      SELECT COALESCE(SUM(sisa_stok), 0)::numeric(12, 2)::text AS total
      FROM stok_gudang
      WHERE barang_id = ${bId}
    `);
    const totalStr = sumRes.rows[0]?.total ?? "0.00";
    const [updatedBarang] = await tx
      .update(barang)
      .set({
        sisaStok: totalStr,
        updatedAt: now,
      })
      .where(eq(barang.id, bId))
      .returning();
    if (updatedBarang) {
      updatedBarangById.set(bId, updatedBarang);
    }
  }

  // 7. Evaluate low/out-of-stock notifications (per-Gudang & global)
  const pairDeltas = new Map<
    string,
    { gudangId: number; barangId: number; netDeltaCents: number }
  >();
  const barangDeltas = new Map<number, number>();
  for (const line of input.lines) {
    const key = pairKey(line.gudangId, line.barangId);
    const existingPair = pairDeltas.get(key);
    pairDeltas.set(key, {
      gudangId: line.gudangId,
      barangId: line.barangId,
      netDeltaCents: (existingPair?.netDeltaCents ?? 0) + line.quantityDeltaCents,
    });
    barangDeltas.set(
      line.barangId,
      (barangDeltas.get(line.barangId) ?? 0) + line.quantityDeltaCents
    );
  }
  await evaluateLowStockAlertsInTx(tx, { pairDeltas, barangDeltas });

  return {
    mutasi: createdMutasi,
    updatedBarangById,
    updatedStokGudangCents: runningCents,
  };
}

export interface VoidDocumentMutationsInput {
  documentType: string;
  documentId: number;
  note: string;
  userId: number;
  username: string;
  auditAction?: AuditAction;
  auditDetails?: string;
}

export interface VoidDocumentMutationsResult {
  voidMutasi: MutasiStok[];
  updatedBarangById: Map<number, Barang>;
}

/**
 * Reusable document-level atomic VOID engine.
 * Reverses all non-VOID mutasi_stok rows belonging to `(documentType, documentId)`
 * in a single transaction, or rejects atomically if any `(gudang_id, barang_id)`
 * balance would become negative or if any row was already voided.
 */
export async function voidDocumentMutationsInTx(
  tx: LedgerTx,
  input: VoidDocumentMutationsInput
): Promise<VoidDocumentMutationsResult> {
  const targetRes = await tx.execute<{
    id: number;
    gudang_id: number;
    lokasi_id: number | null;
    barang_id: number;
    type: string;
    quantity_delta: string;
    unit_cost: string | null;
    total_cost_delta: string | null;
    document_number: string | null;
    document_type: string | null;
    document_id: number | null;
  }>(sql`
    SELECT id, gudang_id, lokasi_id, barang_id, type, quantity_delta, unit_cost, total_cost_delta, document_number, document_type, document_id
    FROM mutasi_stok
    WHERE document_type = ${input.documentType}
      AND document_id = ${input.documentId}
      AND type <> 'VOID'
    ORDER BY id ASC
    FOR UPDATE
  `);

  const targetRows = targetRes.rows;
  if (targetRows.length === 0) {
    throw new MutasiStokError(
      "Tidak ada mutasi stok yang dapat di-VOID untuk dokumen ini.",
      404
    );
  }

  const targetIds = targetRows.map((r) => r.id);
  const existingVoidRes = await tx.execute<{ reference_mutasi_id: number }>(sql`
    SELECT reference_mutasi_id
    FROM mutasi_stok
    WHERE reference_mutasi_id IN (${sql.join(
      targetIds.map((id) => sql`${id}`),
      sql`, `
    )})
    LIMIT 1
  `);
  if (existingVoidRes.rows[0]) {
    throw new MutasiStokError("Dokumen ini sudah pernah di-VOID.", 409);
  }

  const uniqueBarangIds = Array.from(
    new Set(targetRows.map((r) => r.barang_id))
  ).sort((a, b) => a - b);

  const uniqueGudangIds = Array.from(
    new Set(targetRows.map((r) => r.gudang_id))
  ).sort((a, b) => a - b);

  const uniquePairs = Array.from(
    new Map(
      targetRows.map((r) => [
        pairKey(r.gudang_id, r.barang_id),
        { gudangId: r.gudang_id, barangId: r.barang_id },
      ])
    ).values()
  ).sort((a, b) =>
    a.gudangId !== b.gudangId
      ? a.gudangId - b.gudangId
      : a.barangId - b.barangId
  );

  // Lock barang rows in ascending order
  const barangLockRes = await tx.execute<{
    id: number;
    kode_sku: string;
    nama_barang: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_sku, nama_barang, is_archived
    FROM barang
    WHERE id IN (${sql.join(
      uniqueBarangIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);
  const barangById = new Map(barangLockRes.rows.map((r) => [r.id, r]));
  for (const bId of uniqueBarangIds) {
    const b = barangById.get(bId);
    if (!b) {
      throw new MutasiStokError("Barang tidak ditemukan.", 404);
    }
    if (b.is_archived) {
      throw new MutasiStokError(
        `Barang [${b.kode_sku}] sudah diarsipkan dan tidak dapat di-VOID.`,
        409
      );
    }
  }

  // Lock affected gudang rows in ascending id order
  const gudangLockRes = await tx.execute<{
    id: number;
    kode_gudang: string;
    nama_gudang: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_gudang, nama_gudang, is_archived
    FROM gudang
    WHERE id IN (${sql.join(
      uniqueGudangIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);
  const gudangById = new Map(gudangLockRes.rows.map((r) => [r.id, r]));
  for (const gId of uniqueGudangIds) {
    const g = gudangById.get(gId);
    if (!g) {
      throw new MutasiStokError("Gudang tidak ditemukan.", 404);
    }
    if (g.is_archived) {
      throw new MutasiStokError(
        `Gudang [${g.kode_gudang}] sudah diarsipkan dan tidak dapat menerima pembalikan VOID.`,
        409
      );
    }
  }

  // Upsert & lock stok_gudang in ascending (gudang_id, barang_id) order
  for (const pair of uniquePairs) {
    await tx
      .insert(stokGudang)
      .values({
        gudangId: pair.gudangId,
        barangId: pair.barangId,
        sisaStok: "0.00",
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  const pairCondition = sql.join(
    uniquePairs.map(
      (p) => sql`(gudang_id = ${p.gudangId} AND barang_id = ${p.barangId})`
    ),
    sql` OR `
  );

  const stokLockRes = await tx.execute<{
    gudang_id: number;
    barang_id: number;
    sisa_stok: string;
    biaya_rata_rata: string;
    nilai_persediaan: string;
  }>(sql`
    SELECT gudang_id, barang_id, sisa_stok, biaya_rata_rata, nilai_persediaan
    FROM stok_gudang
    WHERE ${pairCondition}
    ORDER BY gudang_id ASC, barang_id ASC
    FOR UPDATE
  `);

  const runningState = new Map<string, WarehouseValuationState>();
  for (const row of stokLockRes.rows) {
    runningState.set(pairKey(row.gudang_id, row.barang_id), {
      qtyCents: BigInt(parseDecimalToCents(String(row.sisa_stok))),
      unitCostMicro: parseUnitCostToMicro(String(row.biaya_rata_rata ?? "0.0000")),
      totalValueCents: parseDecimalToCentsBigInt(
        String(row.nilai_persediaan ?? "0.00")
      ),
    });
  }

  // Apply positive reversals first so multi-line reversals on the same (gudang, barang)
  // never fail spuriously on intermediate ordering when the net balance is non-negative.
  const orderedReversals = [...targetRows].sort((a, b) => {
    const revA = -parseDecimalToCents(String(a.quantity_delta));
    const revB = -parseDecimalToCents(String(b.quantity_delta));
    if (revA >= 0 && revB < 0) return -1;
    if (revA < 0 && revB >= 0) return 1;
    return a.id - b.id;
  });

  const voidMutasi: MutasiStok[] = [];
  for (const row of orderedReversals) {
    const key = pairKey(row.gudang_id, row.barang_id);
    const state = runningState.get(key) ?? {
      qtyCents: 0n,
      unitCostMicro: 0n,
      totalValueCents: 0n,
    };
    const currentCents = Number(state.qtyCents);
    const reversalCents = -parseDecimalToCents(String(row.quantity_delta));
    const resultingCents = currentCents + reversalCents;

    if (resultingCents < 0) {
      const b = barangById.get(row.barang_id);
      throw new MutasiStokError(
        `Tidak dapat melakukan VOID dokumen karena sisa stok ${b ? `[${b.kode_sku}] ` : ""}akan menjadi negatif. Sisa stok saat ini: ${formatCentsToDecimal(currentCents)}.`,
        409
      );
    }

    if (resultingCents > MAX_NUMERIC_12_2_CENTS) {
      throw new MutasiStokError("Hasil sisa stok melebihi batas maksimum.", 400);
    }

    const resultingQty = BigInt(resultingCents);
    const snapshot = computeVoidValuationSnapshot(
      state,
      resultingQty,
      row.unit_cost,
      row.total_cost_delta
    );

    runningState.set(key, {
      qtyCents: resultingQty,
      unitCostMicro: snapshot.resultingUnitCostMicro,
      totalValueCents: snapshot.resultingTotalValueCents,
    });

    const [createdVoid] = await tx
      .insert(mutasiStok)
      .values({
        gudangId: row.gudang_id,
        lokasiId: row.lokasi_id,
        barangId: row.barang_id,
        type: "VOID",
        quantityDelta: formatCentsToDecimal(reversalCents),
        resultingBalance: formatCentsToDecimal(resultingCents),
        unitCost: formatMicroToUnitCost(snapshot.unitCostMicro),
        totalCostDelta: formatCentsBigIntToDecimal(snapshot.totalCostDeltaCents),
        resultingUnitCost: formatMicroToUnitCost(snapshot.resultingUnitCostMicro),
        resultingTotalValue: formatCentsBigIntToDecimal(
          snapshot.resultingTotalValueCents
        ),
        note: input.note,
        documentNumber: row.document_number,
        documentType: row.document_type,
        documentId: row.document_id,
        referenceMutasiId: row.id,
        dibuatOleh: input.userId,
      })
      .returning();

    voidMutasi.push(createdVoid!);
  }

  const now = new Date();
  for (const pair of uniquePairs) {
    const key = pairKey(pair.gudangId, pair.barangId);
    const finalState = runningState.get(key) ?? {
      qtyCents: 0n,
      unitCostMicro: 0n,
      totalValueCents: 0n,
    };
    await tx
      .update(stokGudang)
      .set({
        sisaStok: formatCentsBigIntToDecimal(finalState.qtyCents),
        biayaRataRata: formatMicroToUnitCost(finalState.unitCostMicro),
        nilaiPersediaan: formatCentsBigIntToDecimal(finalState.totalValueCents),
        updatedAt: now,
      })
      .where(
        and(
          eq(stokGudang.gudangId, pair.gudangId),
          eq(stokGudang.barangId, pair.barangId)
        )
      );
  }

  const updatedBarangById = new Map<number, Barang>();
  for (const bId of uniqueBarangIds) {
    const sumRes = await tx.execute<{ total: string }>(sql`
      SELECT COALESCE(SUM(sisa_stok), 0)::numeric(12, 2)::text AS total
      FROM stok_gudang
      WHERE barang_id = ${bId}
    `);
    const totalStr = sumRes.rows[0]?.total ?? "0.00";
    const [updatedBarang] = await tx
      .update(barang)
      .set({
        sisaStok: totalStr,
        updatedAt: now,
      })
      .where(eq(barang.id, bId))
      .returning();
    if (updatedBarang) {
      updatedBarangById.set(bId, updatedBarang);
    }
  }

  const docNum = targetRows[0]?.document_number ?? `${input.documentType}#${input.documentId}`;
  await recordAuditLog(
    {
      actorUserId: input.userId,
      actorUsername: input.username,
      action: input.auditAction ?? "MUTASI_VOID",
      details:
        input.auditDetails ??
        `VOID dokumen ${docNum} (${voidMutasi.length} baris mutasi). Catatan: ${input.note}`,
    },
    tx
  );

  const voidPairDeltas = new Map<
    string,
    { gudangId: number; barangId: number; netDeltaCents: number }
  >();
  const voidBarangDeltas = new Map<number, number>();
  for (const row of orderedReversals) {
    const reversalCents = -parseDecimalToCents(String(row.quantity_delta));
    const key = pairKey(row.gudang_id, row.barang_id);
    const prev = voidPairDeltas.get(key);
    voidPairDeltas.set(key, {
      gudangId: row.gudang_id,
      barangId: row.barang_id,
      netDeltaCents: (prev?.netDeltaCents ?? 0) + reversalCents,
    });
    voidBarangDeltas.set(
      row.barang_id,
      (voidBarangDeltas.get(row.barang_id) ?? 0) + reversalCents
    );
  }
  await evaluateLowStockAlertsInTx(tx, {
    pairDeltas: voidPairDeltas,
    barangDeltas: voidBarangDeltas,
  });

  return {
    voidMutasi,
    updatedBarangById,
  };
}

export const optionalUnitCostSchema = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const str = typeof val === "number" ? String(val) : val.trim();
    return str === "" ? null : str;
  })
  .refine((val) => val === null || /^\d+(\.\d{1,4})?$/.test(val), {
    message:
      "Biaya satuan harus berupa angka non-negatif (maksimal 4 angka desimal).",
  })
  .refine((val) => val === null || parseUnitCostToMicro(val) <= MAX_UNIT_COST_MICRO, {
    message: "Biaya satuan melebihi batas maksimum.",
  })
  .transform((val) =>
    val === null ? null : formatMicroToUnitCost(parseUnitCostToMicro(val))
  );

export const mutasiCreateSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  gudangId: z
    .number({ invalid_type_error: "ID gudang tidak valid." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid.")
    .optional(),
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
      message: "Catatan maksimal 500 karakter.",
    }),
});

export interface RecordStockMutationInput {
  barangId: number;
  gudangId?: number;
  type: "MASUK" | "KELUAR";
  quantity: string;
  unitCost?: string | null;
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
  const unitCostMicro =
    input.type === "MASUK" && input.unitCost !== undefined && input.unitCost !== null
      ? parseUnitCostToMicro(input.unitCost)
      : null;

  return db.transaction(async (tx) => {
    const targetGudangId =
      input.gudangId ?? (await resolveDefaultGudang(tx)).id;

    const result = await postWarehouseMutationsInTx(tx, {
      userId: input.userId,
      lines: [
        {
          gudangId: targetGudangId,
          barangId: input.barangId,
          type: input.type,
          quantityDeltaCents: deltaCents,
          unitCostMicro,
          note: input.note,
        },
      ],
    });

    const createdMutasi = result.mutasi[0]!;
    const updatedBarang = result.updatedBarangById.get(input.barangId)!;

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
  gudangId: z
    .number({ invalid_type_error: "ID gudang tidak valid." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid.")
    .optional(),
  actualQuantity: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
      message:
        "Jumlah fisik harus berupa angka non-negatif (maksimal 2 angka desimal).",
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
  gudangId?: number;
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
    const targetGudangId =
      input.gudangId ?? (await resolveDefaultGudang(tx)).id;

    const lockBarangRes = await tx.execute<{
      id: number;
      kode_sku: string;
      nama_barang: string;
      is_archived: boolean;
    }>(
      sql`SELECT id, kode_sku, nama_barang, is_archived FROM barang WHERE id = ${input.barangId} FOR UPDATE`
    );

    const lockedBarang = lockBarangRes.rows[0];
    if (!lockedBarang) {
      throw new MutasiStokError("Barang tidak ditemukan.", 404);
    }

    if (lockedBarang.is_archived) {
      throw new MutasiStokError(
        "Barang sudah diarsipkan dan tidak dapat di-opname.",
        409
      );
    }

    const lockGudangRes = await tx.execute<{
      id: number;
      kode_gudang: string;
      nama_gudang: string;
      is_archived: boolean;
    }>(
      sql`SELECT id, kode_gudang, nama_gudang, is_archived FROM gudang WHERE id = ${targetGudangId} FOR UPDATE`
    );
    const lockedGudang = lockGudangRes.rows[0];
    if (!lockedGudang) {
      throw new MutasiStokError("Gudang tidak ditemukan.", 404);
    }
    if (lockedGudang.is_archived) {
      throw new MutasiStokError(
        "Gudang sudah diarsipkan dan tidak dapat di-opname.",
        409
      );
    }

    await tx
      .insert(stokGudang)
      .values({
        gudangId: targetGudangId,
        barangId: input.barangId,
        sisaStok: "0.00",
        updatedAt: new Date(),
      })
      .onConflictDoNothing();

    const stokLockRes = await tx.execute<{ sisa_stok: string }>(sql`
      SELECT sisa_stok FROM stok_gudang
      WHERE gudang_id = ${targetGudangId} AND barang_id = ${input.barangId}
      FOR UPDATE
    `);

    const currentCents = parseDecimalToCents(
      String(stokLockRes.rows[0]?.sisa_stok ?? "0.00")
    );
    const deltaCents = actualCents - currentCents;

    const quantityDeltaStr = formatCentsToDecimal(deltaCents);
    const resultingBalanceStr = formatCentsToDecimal(actualCents);

    const posted = await postWarehouseMutationsInTx(tx, {
      userId: input.userId,
      lines: [
        {
          gudangId: targetGudangId,
          barangId: input.barangId,
          type: "OPNAME",
          quantityDeltaCents: deltaCents,
          note: input.note,
        },
      ],
    });

    const createdMutasi = posted.mutasi[0]!;
    const updatedBarang = posted.updatedBarangById.get(input.barangId)!;

    await recordAuditLog(
      {
        actorUserId: input.userId,
        actorUsername: input.username,
        action: "STOK_OPNAME",
        details: `[${lockedBarang.kode_sku}] ${lockedBarang.nama_barang} (${lockedGudang.nama_gudang}): sistem ${formatCentsToDecimal(currentCents)} -> fisik ${resultingBalanceStr} (selisih ${deltaCents >= 0 ? "+" : ""}${quantityDeltaStr}). Catatan: ${input.note}`,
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
        gudang_id: number;
        lokasi_id: number | null;
        barang_id: number;
        type: string;
        quantity_delta: string;
        unit_cost: string | null;
        total_cost_delta: string | null;
        document_number: string | null;
        document_type: string | null;
        document_id: number | null;
      }>(
        sql`SELECT id, gudang_id, lokasi_id, barang_id, type, quantity_delta, unit_cost, total_cost_delta, document_number, document_type, document_id FROM mutasi_stok WHERE id = ${input.mutasiId} FOR UPDATE`
      );

      const targetRow = targetResult.rows[0];
      if (!targetRow) {
        throw new MutasiStokError("Mutasi stok tidak ditemukan.", 404);
      }

      if (targetRow.type === "VOID") {
        throw new MutasiStokError("Mutasi VOID tidak dapat di-void lagi.", 409);
      }

      if (
        targetRow.document_number !== null &&
        targetRow.document_type !== null &&
        targetRow.document_id !== null
      ) {
        throw new MutasiStokError(
          `Mutasi ini bagian dari dokumen ${targetRow.document_number} dan harus di-VOID secara atomik melalui dokumen asalnya.`,
          409
        );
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
        is_archived: boolean;
      }>(
        sql`SELECT id, kode_sku, nama_barang, is_archived FROM barang WHERE id = ${targetRow.barang_id} FOR UPDATE`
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

      const gudangLockRes = await tx.execute<{
        id: number;
        kode_gudang: string;
        nama_gudang: string;
        is_archived: boolean;
      }>(
        sql`SELECT id, kode_gudang, nama_gudang, is_archived FROM gudang WHERE id = ${targetRow.gudang_id} FOR UPDATE`
      );
      const lockedGudang = gudangLockRes.rows[0];
      if (!lockedGudang) {
        throw new MutasiStokError("Gudang tidak ditemukan.", 404);
      }
      if (lockedGudang.is_archived) {
        throw new MutasiStokError(
          `Gudang [${lockedGudang.kode_gudang}] sudah diarsipkan dan tidak dapat menerima pembalikan VOID.`,
          409
        );
      }

      await tx
        .insert(stokGudang)
        .values({
          gudangId: targetRow.gudang_id,
          barangId: targetRow.barang_id,
          sisaStok: "0.00",
          updatedAt: new Date(),
        })
        .onConflictDoNothing();

      const stokLockRes = await tx.execute<{
        sisa_stok: string;
        biaya_rata_rata: string;
        nilai_persediaan: string;
      }>(sql`
        SELECT sisa_stok, biaya_rata_rata, nilai_persediaan FROM stok_gudang
        WHERE gudang_id = ${targetRow.gudang_id} AND barang_id = ${targetRow.barang_id}
        FOR UPDATE
      `);

      const currentCents = parseDecimalToCents(
        String(stokLockRes.rows[0]?.sisa_stok ?? "0.00")
      );
      const currentState: WarehouseValuationState = {
        qtyCents: BigInt(currentCents),
        unitCostMicro: parseUnitCostToMicro(
          String(stokLockRes.rows[0]?.biaya_rata_rata ?? "0.0000")
        ),
        totalValueCents: parseDecimalToCentsBigInt(
          String(stokLockRes.rows[0]?.nilai_persediaan ?? "0.00")
        ),
      };
      const reversalDeltaCents = -parseDecimalToCents(
        String(targetRow.quantity_delta)
      );
      const resultingCents = currentCents + reversalDeltaCents;

      if (resultingCents < 0) {
        throw new MutasiStokError(
          `Tidak dapat melakukan VOID karena akan menyebabkan sisa stok negatif. Sisa stok saat ini: ${formatCentsToDecimal(currentCents)}.`,
          409
        );
      }

      if (resultingCents > MAX_NUMERIC_12_2_CENTS) {
        throw new MutasiStokError(
          "Hasil sisa stok melebihi batas maksimum.",
          400
        );
      }

      const snapshot = computeVoidValuationSnapshot(
        currentState,
        BigInt(resultingCents),
        targetRow.unit_cost,
        targetRow.total_cost_delta
      );

      const quantityDeltaStr = formatCentsToDecimal(reversalDeltaCents);
      const resultingBalanceStr = formatCentsToDecimal(resultingCents);
      const now = new Date();

      const [createdMutasi] = await tx
        .insert(mutasiStok)
        .values({
          gudangId: targetRow.gudang_id,
          lokasiId: targetRow.lokasi_id,
          barangId: targetRow.barang_id,
          type: "VOID",
          quantityDelta: quantityDeltaStr,
          resultingBalance: resultingBalanceStr,
          unitCost: formatMicroToUnitCost(snapshot.unitCostMicro),
          totalCostDelta: formatCentsBigIntToDecimal(snapshot.totalCostDeltaCents),
          resultingUnitCost: formatMicroToUnitCost(
            snapshot.resultingUnitCostMicro
          ),
          resultingTotalValue: formatCentsBigIntToDecimal(
            snapshot.resultingTotalValueCents
          ),
          note: input.note,
          referenceMutasiId: input.mutasiId,
          dibuatOleh: input.userId,
        })
        .returning();

      await tx
        .update(stokGudang)
        .set({
          sisaStok: resultingBalanceStr,
          biayaRataRata: formatMicroToUnitCost(snapshot.resultingUnitCostMicro),
          nilaiPersediaan: formatCentsBigIntToDecimal(
            snapshot.resultingTotalValueCents
          ),
          updatedAt: now,
        })
        .where(
          and(
            eq(stokGudang.gudangId, targetRow.gudang_id),
            eq(stokGudang.barangId, targetRow.barang_id)
          )
        );

      const sumRes = await tx.execute<{ total: string }>(sql`
        SELECT COALESCE(SUM(sisa_stok), 0)::numeric(12, 2)::text AS total
        FROM stok_gudang
        WHERE barang_id = ${targetRow.barang_id}
      `);

      const [updatedBarang] = await tx
        .update(barang)
        .set({
          sisaStok: sumRes.rows[0]?.total ?? "0.00",
          updatedAt: now,
        })
        .where(eq(barang.id, targetRow.barang_id))
        .returning();

      await evaluateLowStockAlertsInTx(tx, {
        pairDeltas: new Map([
          [
            pairKey(targetRow.gudang_id, targetRow.barang_id),
            {
              gudangId: targetRow.gudang_id,
              barangId: targetRow.barang_id,
              netDeltaCents: reversalDeltaCents,
            },
          ],
        ]),
        barangDeltas: new Map([[targetRow.barang_id, reversalDeltaCents]]),
      });

      await recordAuditLog(
        {
          actorUserId: input.userId,
          actorUsername: input.username,
          action: "MUTASI_VOID",
          details: `VOID mutasi #${input.mutasiId} (${targetRow.type} ${targetRow.quantity_delta}) pada [${lockedBarang.kode_sku}] ${lockedBarang.nama_barang}; sisa stok gudang ${formatCentsToDecimal(currentCents)} -> ${resultingBalanceStr}. Catatan: ${input.note}`,
        },
        tx
      );

      return {
        mutasi: createdMutasi!,
        barang: updatedBarang!,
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

export const revaluasiBiayaSchema = z.object({
  gudangId: z
    .number({ required_error: "Gudang wajib dipilih." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid."),
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  newUnitCost: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,4})?$/.test(val), {
      message:
        "Biaya rata-rata satuan baru harus berupa angka non-negatif (maksimal 4 angka desimal).",
    })
    .refine((val) => parseUnitCostToMicro(val) <= MAX_UNIT_COST_MICRO, {
      message: "Biaya rata-rata satuan melebihi batas maksimum.",
    })
    .transform((val) => formatMicroToUnitCost(parseUnitCostToMicro(val))),
  note: z
    .string({ required_error: "Catatan alasan revaluasi biaya wajib diisi." })
    .trim()
    .min(1, "Catatan alasan revaluasi biaya wajib diisi.")
    .max(500, "Catatan maksimal 500 karakter."),
});

export interface RevalueWarehouseStockInput {
  gudangId: number;
  barangId: number;
  newUnitCost: string;
  note: string;
  userId: number;
  username: string;
}

export interface RevalueWarehouseStockResult {
  mutasi: MutasiStok;
  stokGudang: {
    gudangId: number;
    barangId: number;
    sisaStok: string;
    biayaRataRata: string;
    nilaiPersediaan: string;
  };
}

/**
 * Controlled Revaluasi Biaya (ADR-0004):
 * Updates `biaya_rata_rata` and `nilai_persediaan` for `(gudangId, barangId)`
 * without changing `sisa_stok` (`quantity_delta = 0.00`), appending an immutable
 * `REVALUASI` row to `mutasi_stok` and recording an audit log entry.
 */
export async function revalueWarehouseStockInTx(
  tx: LedgerTx,
  input: RevalueWarehouseStockInput
): Promise<RevalueWarehouseStockResult> {
  const trimmedNote = input.note.trim();
  if (!trimmedNote) {
    throw new MutasiStokError(
      "Catatan alasan revaluasi biaya wajib diisi.",
      400
    );
  }

  // 1. Lock barang
  const barangLockRes = await tx.execute<{
    id: number;
    kode_sku: string;
    nama_barang: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_sku, nama_barang, is_archived
    FROM barang
    WHERE id = ${input.barangId}
    FOR UPDATE
  `);
  const lockedBarang = barangLockRes.rows[0];
  if (!lockedBarang) {
    throw new MutasiStokError("Barang tidak ditemukan.", 404);
  }
  if (lockedBarang.is_archived) {
    throw new MutasiStokError(
      `Barang [${lockedBarang.kode_sku}] sudah diarsipkan dan tidak dapat direvaluasi.`,
      409
    );
  }

  // 2. Lock gudang
  const gudangLockRes = await tx.execute<{
    id: number;
    kode_gudang: string;
    nama_gudang: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_gudang, nama_gudang, is_archived
    FROM gudang
    WHERE id = ${input.gudangId}
    FOR UPDATE
  `);
  const lockedGudang = gudangLockRes.rows[0];
  if (!lockedGudang) {
    throw new MutasiStokError("Gudang tidak ditemukan.", 404);
  }
  if (lockedGudang.is_archived) {
    throw new MutasiStokError(
      `Gudang [${lockedGudang.kode_gudang}] sudah diarsipkan dan tidak dapat direvaluasi.`,
      409
    );
  }

  // 3. Lock stok_gudang and require sisa_stok > 0
  const stokLockRes = await tx.execute<{
    id: number;
    sisa_stok: string;
    biaya_rata_rata: string;
    nilai_persediaan: string;
    lokasi_id: number | null;
  }>(sql`
    SELECT id, sisa_stok, biaya_rata_rata, nilai_persediaan, lokasi_id
    FROM stok_gudang
    WHERE gudang_id = ${input.gudangId} AND barang_id = ${input.barangId}
    FOR UPDATE
  `);
  const lockedStok = stokLockRes.rows[0];
  const currentQtyCents = lockedStok
    ? BigInt(parseDecimalToCents(String(lockedStok.sisa_stok)))
    : 0n;

  if (!lockedStok || currentQtyCents <= 0n) {
    throw new MutasiStokError(
      `Revaluasi biaya tidak dapat dilakukan karena sisa stok [${lockedBarang.kode_sku}] di ${lockedGudang.nama_gudang} adalah 0.`,
      409
    );
  }

  const oldUnitCostStr = String(lockedStok.biaya_rata_rata ?? "0.0000");
  const oldValueCents = parseDecimalToCentsBigInt(
    String(lockedStok.nilai_persediaan ?? "0.00")
  );
  const newUnitCostMicro = parseUnitCostToMicro(input.newUnitCost);
  const newTotalValueCents = mulQtyAndUnitCostToValueCents(
    currentQtyCents,
    newUnitCostMicro
  );
  const totalCostDeltaCents = newTotalValueCents - oldValueCents;

  const sisaStokStr = formatCentsBigIntToDecimal(currentQtyCents);
  const newUnitCostStr = formatMicroToUnitCost(newUnitCostMicro);
  const newTotalValueStr = formatCentsBigIntToDecimal(newTotalValueCents);
  const totalCostDeltaStr = formatCentsBigIntToDecimal(totalCostDeltaCents);
  const now = new Date();

  const [createdMutasi] = await tx
    .insert(mutasiStok)
    .values({
      gudangId: input.gudangId,
      lokasiId: lockedStok.lokasi_id,
      barangId: input.barangId,
      type: "REVALUASI",
      quantityDelta: "0.00",
      resultingBalance: sisaStokStr,
      unitCost: newUnitCostStr,
      totalCostDelta: totalCostDeltaStr,
      resultingUnitCost: newUnitCostStr,
      resultingTotalValue: newTotalValueStr,
      note: trimmedNote,
      dibuatOleh: input.userId,
    })
    .returning();

  await tx
    .update(stokGudang)
    .set({
      biayaRataRata: newUnitCostStr,
      nilaiPersediaan: newTotalValueStr,
      updatedAt: now,
    })
    .where(eq(stokGudang.id, lockedStok.id));

  await recordAuditLog(
    {
      actorUserId: input.userId,
      actorUsername: input.username,
      action: "VALUASI_REVALUASI",
      details: `Revaluasi Biaya [${lockedBarang.kode_sku}] ${lockedBarang.nama_barang} di ${lockedGudang.nama_gudang}: biaya satuan ${oldUnitCostStr} -> ${newUnitCostStr} (stok ${sisaStokStr}, nilai persediaan ${formatCentsBigIntToDecimal(oldValueCents)} -> ${newTotalValueStr}). Catatan: ${trimmedNote}`,
    },
    tx
  );

  return {
    mutasi: createdMutasi!,
    stokGudang: {
      gudangId: input.gudangId,
      barangId: input.barangId,
      sisaStok: sisaStokStr,
      biayaRataRata: newUnitCostStr,
      nilaiPersediaan: newTotalValueStr,
    },
  };
}

export async function revalueWarehouseStock(
  db: AppDatabase,
  input: RevalueWarehouseStockInput
): Promise<RevalueWarehouseStockResult> {
  return db.transaction(async (tx) => revalueWarehouseStockInTx(tx, input));
}

const ALLOWED_MUTASI_TYPES = new Set<MutasiType>([
  "MASUK",
  "KELUAR",
  "OPNAME",
  "PENYESUAIAN",
  "TRANSFER_KELUAR",
  "TRANSFER_MASUK",
  "REVALUASI",
  "RETUR_PEMBELIAN",
  "VOID",
]);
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
  const gudangIdParam = searchParams.get("gudangId")?.trim() ?? "";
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

  if (gudangIdParam) {
    const gId = parsePositiveIntId(gudangIdParam);
    if (!gId) {
      return { ok: false, error: "Filter gudang tidak valid." };
    }
    conditions.push(eq(mutasiStok.gudangId, gId));
  }

  if (typeParam) {
    if (!ALLOWED_MUTASI_TYPES.has(typeParam as MutasiType)) {
      return { ok: false, error: "Filter jenis mutasi tidak valid." };
    }
    conditions.push(eq(mutasiStok.type, typeParam as MutasiType));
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
