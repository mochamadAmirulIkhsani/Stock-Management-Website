/**
 * DB-free types and formatting helpers for Kinerja Pemasok (#63).
 */

export interface KinerjaPemasokRow {
  pemasokId: number;
  kodePemasok: string;
  namaPemasok: string;
  isArchived: boolean;
  onTimeDeliveryRate: number | null;
  onTimePoCount: number;
  deliveredPoCount: number;
  fulfillmentRate: number | null;
  totalOrderedQty: string;
  totalReceivedQtyPo: string;
  returnRate: number | null;
  totalReturnedQty: string;
  totalReceivedQtyInb: string;
  activeCompletedPoCount: number;
  totalPoValueIdr: string;
}

export interface KinerjaPemasokResponse {
  items: KinerjaPemasokRow[];
  summary: {
    supplierCount: number;
    totalActiveCompletedPoCount: number;
    totalPoValueIdr: string;
  };
  filters: {
    from: string | null;
    to: string | null;
    q: string | null;
    pemasokId: number | null;
  };
}

export function formatRatePercent(rate: number | null): string {
  if (rate === null) return "-";
  return `${rate.toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}
