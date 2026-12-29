/**
 * DB-free constants, fixed-point BigInt pricing calculators, and TypeScript
 * interfaces for Pesanan Pembelian (PO).
 */

import {
  divValueCentsByQtyCentsToUnitCostMicro,
  formatCentsBigIntToDecimal,
  formatMicroToUnitCost,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

export const PO_STATUSES = [
  "DRAFT",
  "MENUNGGU_PERSETUJUAN",
  "DITOLAK",
  "DITERBITKAN",
  "DITERIMA_SEBAGIAN",
  "SELESAI",
  "DIBATALKAN",
] as const;

export type PoStatus = (typeof PO_STATUSES)[number];

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  DRAFT: "Draft",
  MENUNGGU_PERSETUJUAN: "Menunggu Persetujuan",
  DITOLAK: "Ditolak",
  DITERBITKAN: "Diterbitkan",
  DITERIMA_SEBAGIAN: "Diterima Sebagian",
  SELESAI: "Selesai",
  DIBATALKAN: "Dibatalkan",
};

export const PO_STATUS_BADGE_CLASSES: Record<PoStatus, string> = {
  DRAFT: "border-[#98989D]/40 bg-[#252525] text-[#98989D]",
  MENUNGGU_PERSETUJUAN: "border-[#00E5FF]/40 bg-[#00E5FF]/15 text-[#00E5FF]",
  DITOLAK: "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]",
  DITERBITKAN: "border-[#0A84FF]/40 bg-[#0A84FF]/15 text-[#409CFF]",
  DITERIMA_SEBAGIAN: "border-[#FFB300]/40 bg-[#FFB300]/15 text-[#FFB300]",
  SELESAI: "border-[#32D74B]/50 bg-[#32D74B]/20 text-[#32D74B]",
  DIBATALKAN: "border-[#98989D]/30 bg-[#1B1B1B] text-[#78787D] line-through",
};

export const PO_DISCOUNT_TYPES = ["NONE", "PERCENT", "NOMINAL"] as const;
export type PoDiscountType = (typeof PO_DISCOUNT_TYPES)[number];

export const PO_DISCOUNT_TYPE_LABELS: Record<PoDiscountType, string> = {
  NONE: "Tanpa Diskon",
  PERCENT: "Persen (%)",
  NOMINAL: "Nominal (Rp)",
};

export interface PoLinePricingResult {
  grossSubtotalCents: bigint;
  netUnitPriceMicro: bigint;
  lineSubtotalNetCents: bigint;
  netUnitPrice: string;
  lineSubtotalNet: string;
  error?: string;
}

function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r * 2n >= denominator ? q + 1n : q;
}

/**
 * Exact fixed-point BigInt calculation for a single PO line item.
 * - PERCENT: netUnitPrice = unitPrice * (100 - discountPercent) / 100 (4dp)
 * - NOMINAL: lineSubtotalNet = gross - discountNominal; netUnitPrice = lineSubtotalNet / qty (4dp)
 * - PPN is never included in netUnitPrice (for downstream MWA costing per ADR-0004).
 */
export function calculatePoLinePricing(input: {
  quantityOrdered: string;
  unitPrice: string;
  discountType: PoDiscountType;
  discountValue: string;
}): PoLinePricingResult {
  const qtyCents = parseDecimalToCentsBigInt(input.quantityOrdered);
  const unitPriceMicro = parseUnitCostToMicro(input.unitPrice);
  const discountValCents = parseDecimalToCentsBigInt(
    input.discountType === "NONE" ? "0" : input.discountValue
  );

  if (qtyCents <= 0n) {
    return {
      grossSubtotalCents: 0n,
      netUnitPriceMicro: 0n,
      lineSubtotalNetCents: 0n,
      netUnitPrice: "0.0000",
      lineSubtotalNet: "0.00",
      error: "Jumlah pesanan harus lebih dari 0.",
    };
  }
  if (unitPriceMicro < 0n) {
    return {
      grossSubtotalCents: 0n,
      netUnitPriceMicro: 0n,
      lineSubtotalNetCents: 0n,
      netUnitPrice: "0.0000",
      lineSubtotalNet: "0.00",
      error: "Harga satuan tidak boleh negatif.",
    };
  }
  if (discountValCents < 0n) {
    return {
      grossSubtotalCents: 0n,
      netUnitPriceMicro: 0n,
      lineSubtotalNetCents: 0n,
      netUnitPrice: "0.0000",
      lineSubtotalNet: "0.00",
      error: "Nilai diskon tidak boleh negatif.",
    };
  }

  const grossSubtotalCents = mulQtyAndUnitCostToValueCents(
    qtyCents,
    unitPriceMicro
  );

  if (input.discountType === "NONE") {
    return {
      grossSubtotalCents,
      netUnitPriceMicro: unitPriceMicro,
      lineSubtotalNetCents: grossSubtotalCents,
      netUnitPrice: formatMicroToUnitCost(unitPriceMicro),
      lineSubtotalNet: formatCentsBigIntToDecimal(grossSubtotalCents),
    };
  }

  if (input.discountType === "PERCENT") {
    // discountValCents represents percent * 100 (basis points, 100.00% = 10000n)
    if (discountValCents > 10000n) {
      return {
        grossSubtotalCents,
        netUnitPriceMicro: 0n,
        lineSubtotalNetCents: 0n,
        netUnitPrice: "0.0000",
        lineSubtotalNet: "0.00",
        error: "Diskon persen tidak boleh melebihi 100%.",
      };
    }
    const netUnitPriceMicro = roundHalfUpDiv(
      unitPriceMicro * (10000n - discountValCents),
      10000n
    );
    const lineSubtotalNetCents = mulQtyAndUnitCostToValueCents(
      qtyCents,
      netUnitPriceMicro
    );
    return {
      grossSubtotalCents,
      netUnitPriceMicro,
      lineSubtotalNetCents,
      netUnitPrice: formatMicroToUnitCost(netUnitPriceMicro),
      lineSubtotalNet: formatCentsBigIntToDecimal(lineSubtotalNetCents),
    };
  }

  // NOMINAL discount
  if (discountValCents > grossSubtotalCents) {
    return {
      grossSubtotalCents,
      netUnitPriceMicro: 0n,
      lineSubtotalNetCents: 0n,
      netUnitPrice: "0.0000",
      lineSubtotalNet: "0.00",
      error: "Diskon nominal tidak boleh melebihi subtotal baris.",
    };
  }
  const lineSubtotalNetCents = grossSubtotalCents - discountValCents;
  const netUnitPriceMicro = divValueCentsByQtyCentsToUnitCostMicro(
    lineSubtotalNetCents,
    qtyCents
  );
  return {
    grossSubtotalCents,
    netUnitPriceMicro,
    lineSubtotalNetCents,
    netUnitPrice: formatMicroToUnitCost(netUnitPriceMicro),
    lineSubtotalNet: formatCentsBigIntToDecimal(lineSubtotalNetCents),
  };
}

export interface PoTotalsResult {
  subtotalNetCents: bigint;
  ppnAmountCents: bigint;
  grandTotalCents: bigint;
  subtotalNet: string;
  ppnAmount: string;
  grandTotal: string;
}

export function calculatePoTotals(
  lineSubtotalsNetCents: readonly bigint[],
  ppnPercentRaw: string
): PoTotalsResult {
  let subtotalNetCents = 0n;
  for (const c of lineSubtotalsNetCents) {
    subtotalNetCents += c;
  }
  const ppnBps = parseDecimalToCentsBigInt(ppnPercentRaw || "0");
  const clampedBps = ppnBps < 0n ? 0n : ppnBps > 10000n ? 10000n : ppnBps;
  const ppnAmountCents = roundHalfUpDiv(subtotalNetCents * clampedBps, 10000n);
  const grandTotalCents = subtotalNetCents + ppnAmountCents;

  return {
    subtotalNetCents,
    ppnAmountCents,
    grandTotalCents,
    subtotalNet: formatCentsBigIntToDecimal(subtotalNetCents),
    ppnAmount: formatCentsBigIntToDecimal(ppnAmountCents),
    grandTotal: formatCentsBigIntToDecimal(grandTotalCents),
  };
}

export interface PesananPembelianListItem {
  id: number;
  documentNumber: string;
  pemasokId: number;
  pemasokKode: string;
  pemasokNama: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  poDate: string;
  expectedDate: string;
  status: PoStatus;
  isShortClosed: boolean;
  itemCount: number;
  subtotalNet: string;
  ppnAmount: string;
  grandTotal: string;
  createdByUsername: string;
  createdAt: string;
}

export interface PesananPembelianItemView {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantityOrdered: string;
  quantityReceived: string;
  quantityReturned: string;
  quantityRemaining: string;
  unitPrice: string;
  discountType: PoDiscountType;
  discountValue: string;
  netUnitPrice: string;
  lineSubtotalNet: string;
  notes: string | null;
  prSources: Array<{
    prId: number;
    prDocumentNumber: string;
    prItemId: number;
    quantityConverted: string;
  }>;
}

export interface PesananPembelianDetailView {
  id: number;
  documentNumber: string;
  pemasokId: number;
  pemasokKode: string;
  pemasokNama: string;
  pemasokContactPerson: string | null;
  pemasokPhone: string | null;
  pemasokEmail: string | null;
  pemasokAddress: string | null;
  pemasokNpwp: string | null;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  poDate: string;
  expectedDate: string;
  paymentTermsDays: number;
  ppnPercent: string;
  subtotalNet: string;
  ppnAmount: string;
  grandTotal: string;
  notes: string | null;
  status: PoStatus;
  isShortClosed: boolean;
  shortCloseNote: string | null;
  shortClosedBy: number | null;
  shortClosedAt: string | null;
  createdBy: number;
  createdByUsername: string;
  submittedBy: number | null;
  submittedAt: string | null;
  approvedBy: number | null;
  approvedAt: string | null;
  issuedAt: string | null;
  cancelledBy: number | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  rejectedReason: string | null;
  revisionCount: number;
  hasPostedBarangMasuk: boolean;
  linkedReceipts: Array<{
    id: number;
    documentNumber: string;
    receivedAt: string;
    status: string;
    totalQuantity: string;
    totalValue: string;
  }>;
  createdAt: string;
  updatedAt: string;
  items: PesananPembelianItemView[];
}
