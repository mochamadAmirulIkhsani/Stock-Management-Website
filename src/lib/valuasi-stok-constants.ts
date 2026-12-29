/**
 * DB-free fixed-point integer arithmetic, formatters, and view types for
 * Moving Weighted Average (MWA) Valuasi Stok (ADR-0004).
 *
 * Scales:
 * - Quantity & Total Value (IDR): 2 decimal places (scale 100n, "cents")
 * - Unit Cost (Biaya Rata-Rata Satuan): 4 decimal places (scale 10000n, "micro")
 */

export const MAX_UNIT_COST_MICRO = 999999999999999999n; // 99,999,999,999,999.9999
export const MAX_VALUE_CENTS = 999999999999999999n; // 9,999,999,999,999,999.99

/**
 * Parses a decimal string with up to 2 decimal places into exact BigInt cents (scale 100n).
 */
export function parseDecimalToCentsBigInt(raw: string): bigint {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const cents = BigInt(wholePart || "0") * 100n + BigInt(paddedFrac);
  return negative ? -cents : cents;
}

/**
 * Formats exact BigInt cents (scale 100n) into a 2-decimal string (e.g. "12500.00").
 */
export function formatCentsBigIntToDecimal(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const frac = String(abs % 100n).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

/**
 * Parses a decimal string with up to 4 decimal places into exact BigInt micro-units (scale 10000n).
 */
export function parseUnitCostToMicro(raw: string): bigint {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const paddedFrac = (fracPart + "0000").slice(0, 4);
  const micro = BigInt(wholePart || "0") * 10000n + BigInt(paddedFrac);
  return negative ? -micro : micro;
}

/**
 * Formats exact BigInt micro-units (scale 10000n) into a 4-decimal string (e.g. "16666.6667").
 */
export function formatMicroToUnitCost(micro: bigint): string {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = abs / 10000n;
  const frac = String(abs % 10000n).padStart(4, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

/**
 * Multiplies quantity (scale 10^2) by unitCost (scale 10^4) and rounds half-up
 * (half away from zero) to total value in cents (scale 10^2).
 */
export function mulQtyAndUnitCostToValueCents(
  qtyCents: bigint,
  unitCostMicro: bigint
): bigint {
  const raw = qtyCents * unitCostMicro; // scale 10^6
  if (raw >= 0n) {
    return (raw + 5000n) / 10000n;
  }
  return -((-raw + 5000n) / 10000n);
}

/**
 * Divides non-negative total value (scale 10^2) by positive quantity (scale 10^2)
 * and rounds half-up to unit cost in micro-units (scale 10^4).
 */
export function divValueCentsByQtyCentsToUnitCostMicro(
  valueCents: bigint,
  qtyCents: bigint
): bigint {
  if (qtyCents <= 0n || valueCents <= 0n) {
    return 0n;
  }
  const numerator = valueCents * 10000n;
  const q = numerator / qtyCents;
  const r = numerator % qtyCents;
  return r * 2n >= qtyCents ? q + 1n : q;
}

export function formatIdrCurrency(
  raw: string | number | null | undefined,
  options?: { maxFractionDigits?: number; minFractionDigits?: number }
): string {
  if (raw === null || raw === undefined || raw === "") return "—";
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return String(raw);
  const minFractionDigits = options?.minFractionDigits ?? 0;
  const maxFractionDigits = options?.maxFractionDigits ?? 2;
  const absFormatted = Math.abs(num).toLocaleString("id-ID", {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  });
  return num < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

export function formatUnitCostIdr(
  raw: string | number | null | undefined
): string {
  return formatIdrCurrency(raw, {
    minFractionDigits: 0,
    maxFractionDigits: 4,
  });
}

export interface ValuasiWarehouseBreakdown {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  sisaStok: string;
  biayaRataRata: string;
  nilaiPersediaan: string;
  isCostUnset: boolean;
}

export interface ValuasiGlobalRow {
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  sisaStok: string;
  biayaRataRata: string;
  nilaiPersediaan: string;
  isCostUnset: boolean;
  warehouses: ValuasiWarehouseBreakdown[];
}

export interface ValuasiPerGudangRow {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  sisaStok: string;
  biayaRataRata: string;
  nilaiPersediaan: string;
  isCostUnset: boolean;
}

export interface ValuasiSummary {
  totalNilaiPersediaan: string;
  totalBarangBernilai: number;
  totalBiayaBelumDiatur: number;
  totalUnitStok: string;
}

export interface ValuasiStokResponse {
  mode: "global" | "per_gudang";
  asOf: string | null;
  summary: ValuasiSummary;
  items: ValuasiGlobalRow[] | ValuasiPerGudangRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
