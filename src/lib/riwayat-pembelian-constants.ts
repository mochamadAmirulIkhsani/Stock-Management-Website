/**
 * DB-free types and display metadata for Riwayat Pembelian (PO + RET) (#63).
 */

import {
  PO_STATUS_BADGE_CLASSES,
  PO_STATUS_LABELS,
  type PoStatus,
} from "@/lib/pesanan-pembelian-constants";
import {
  RETUR_PEMBELIAN_STATUS_META,
  type ReturPembelianStatus,
} from "@/lib/retur-pembelian-constants";

export const RIWAYAT_PEMBELIAN_DOC_TYPES = ["PO", "RET"] as const;
export type RiwayatPembelianDocType =
  (typeof RIWAYAT_PEMBELIAN_DOC_TYPES)[number];

export const RIWAYAT_PEMBELIAN_DOC_TYPE_LABELS: Record<
  RiwayatPembelianDocType,
  string
> = {
  PO: "Pesanan Pembelian",
  RET: "Retur Pembelian",
};

export const RIWAYAT_PEMBELIAN_STATUS_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "DRAFT", label: "Draft" },
  { value: "MENUNGGU_PERSETUJUAN", label: "Menunggu Persetujuan" },
  { value: "DITOLAK", label: "Ditolak" },
  { value: "DITERBITKAN", label: "Diterbitkan" },
  { value: "DITERIMA_SEBAGIAN", label: "Diterima Sebagian" },
  { value: "SELESAI", label: "Selesai" },
  { value: "TERPOSTING", label: "Terposting" },
  { value: "DIBATALKAN", label: "Dibatalkan" },
  { value: "DI_VOID", label: "Di-VOID" },
];

export function getRiwayatPembelianStatusLabel(
  documentType: RiwayatPembelianDocType,
  status: string
): string {
  if (documentType === "PO") {
    return PO_STATUS_LABELS[status as PoStatus] ?? status;
  }
  return (
    RETUR_PEMBELIAN_STATUS_META[status as ReturPembelianStatus]?.label ?? status
  );
}

export function getRiwayatPembelianStatusBadgeClass(
  documentType: RiwayatPembelianDocType,
  status: string
): string {
  if (documentType === "PO") {
    return (
      PO_STATUS_BADGE_CLASSES[status as PoStatus] ??
      "border-[#98989D]/40 bg-[#252525] text-[#98989D]"
    );
  }
  return (
    RETUR_PEMBELIAN_STATUS_META[status as ReturPembelianStatus]?.badgeClass ??
    "border-[#98989D]/40 bg-[#252525] text-[#98989D]"
  );
}

export interface RiwayatPembelianRow {
  documentType: RiwayatPembelianDocType;
  documentId: number;
  documentNumber: string;
  documentDate: string;
  pemasokId: number;
  pemasokKode: string;
  pemasokNama: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  status: string;
  statusLabel: string;
  itemCount: number;
  totalQuantity: string;
  totalValueIdr: string;
  referenceNumber: string | null;
  notes: string | null;
  createdByUsername: string;
  createdAt: string;
  detailHref: string;
}

export interface RiwayatPembelianResponse {
  items: RiwayatPembelianRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
