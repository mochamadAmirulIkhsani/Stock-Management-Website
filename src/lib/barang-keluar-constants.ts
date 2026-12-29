/**
 * DB-free constants, labels, and TypeScript interfaces for Barang Keluar (OUT),
 * Riwayat Pengeluaran, and Riwayat Pelanggan.
 */

export const BARANG_KELUAR_REASONS = [
  "PENJUALAN",
  "PEMAKAIAN_INTERNAL",
  "SAMPEL_PROMOSI",
  "LAINNYA",
] as const;

export type BarangKeluarReason = (typeof BARANG_KELUAR_REASONS)[number];

export const BARANG_KELUAR_REASON_LABELS: Record<BarangKeluarReason, string> = {
  PENJUALAN: "Penjualan / Pengiriman Pelanggan",
  PEMAKAIAN_INTERNAL: "Pemakaian Internal",
  SAMPEL_PROMOSI: "Sampel / Promosi",
  LAINNYA: "Pengeluaran Lainnya",
};

export const BARANG_KELUAR_STATUSES = [
  "DRAFT",
  "MENUNGGU_PERSETUJUAN",
  "DITOLAK",
  "TERPOSTING",
  "DIBATALKAN",
  "DI_VOID",
] as const;

export type BarangKeluarStatus = (typeof BARANG_KELUAR_STATUSES)[number];

export const BARANG_KELUAR_STATUS_LABELS: Record<BarangKeluarStatus, string> = {
  DRAFT: "Draft",
  MENUNGGU_PERSETUJUAN: "Menunggu Persetujuan",
  DITOLAK: "Ditolak",
  TERPOSTING: "Terposting",
  DIBATALKAN: "Dibatalkan",
  DI_VOID: "Di-VOID",
};

export const BARANG_KELUAR_STATUS_BADGE_CLASSES: Record<
  BarangKeluarStatus,
  string
> = {
  DRAFT: "border-[#FF9F0A]/40 bg-[#FF9F0A]/15 text-[#FF9F0A]",
  MENUNGGU_PERSETUJUAN: "border-[#00E5FF]/40 bg-[#00E5FF]/15 text-[#00E5FF]",
  DITOLAK: "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]",
  TERPOSTING: "border-[#32D74B]/40 bg-[#32D74B]/15 text-[#32D74B]",
  DIBATALKAN: "border-[#98989D]/40 bg-[#252525] text-[#98989D]",
  DI_VOID: "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]",
};

export interface BarangKeluarListItem {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  reason: BarangKeluarReason;
  pelangganId: number | null;
  pelangganKode: string | null;
  pelangganNama: string | null;
  issuedAt: string;
  externalRef: string | null;
  notes: string | null;
  status: BarangKeluarStatus;
  lineCount: number;
  totalQuantity: string;
  totalNilaiJual: string | null;
  createdByUsername: string;
  createdAt: string;
  postedAt: string | null;
  cancelledAt: string | null;
  voidedAt: string | null;
}

export interface BarangKeluarLineDetail {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  lokasiId: number | null;
  lokasiKode: string | null;
  lokasiNama: string | null;
  quantity: string;
  hargaJualSatuan: string | null;
  subtotalJual: string | null;
  notes: string | null;
  mutasiId: number | null;
  unitCost: string | null;
  totalCostDelta: string | null;
}

export interface BarangKeluarDetail {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  reason: BarangKeluarReason;
  pelangganId: number | null;
  pelangganKode: string | null;
  pelangganNama: string | null;
  issuedAt: string;
  externalRef: string | null;
  notes: string | null;
  status: BarangKeluarStatus;
  submittedBy?: number | null;
  submittedAt?: string | null;
  rejectedReason?: string | null;
  revisionCount?: number;
  createdBy: number;
  createdByUsername: string;
  postedBy: number | null;
  postedByUsername: string | null;
  postedAt: string | null;
  cancelledBy: number | null;
  cancelledByUsername: string | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  voidedBy: number | null;
  voidedByUsername: string | null;
  voidedAt: string | null;
  voidNote: string | null;
  createdAt: string;
  updatedAt: string;
  totalQuantity: string;
  totalNilaiJual: string | null;
  items: BarangKeluarLineDetail[];
}

export interface RiwayatPengeluaranRow {
  mutasiId: number;
  createdAt: string;
  issuedAt: string;
  documentId: number | null;
  documentNumber: string | null;
  reason: BarangKeluarReason | null;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  lokasiKode: string | null;
  pelangganId: number | null;
  pelangganKode: string | null;
  pelangganNama: string | null;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantity: string;
  hargaJualSatuan: string | null;
  subtotalJual: string | null;
  unitCost: string | null;
  totalCost: string | null;
  note: string | null;
  dibuatOlehUsername: string;
  isVoided: boolean;
  isLegacyV1: boolean;
}

export interface PelangganRiwayatSummary {
  totalPengiriman: number;
  totalKuantitas: string;
  totalNilaiJual: string;
}

export interface PelangganRiwayatDocItem {
  id: number;
  documentNumber: string;
  issuedAt: string;
  postedAt: string | null;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  reason: BarangKeluarReason;
  externalRef: string | null;
  lineCount: number;
  totalQuantity: string;
  totalNilaiJual: string | null;
}

export interface PelangganRiwayatResponse {
  pelanggan: {
    id: number;
    kodePelanggan: string;
    namaPelanggan: string;
    isArchived: boolean;
  };
  summary: PelangganRiwayatSummary;
  items: PelangganRiwayatDocItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
