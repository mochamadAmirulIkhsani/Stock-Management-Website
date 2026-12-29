/**
 * DB-free constants, labels, and TypeScript interfaces for
 * Permintaan Pembelian (PR).
 */

export const PR_STATUSES = [
  "DRAFT",
  "MENUNGGU_PERSETUJUAN",
  "DISETUJUI",
  "DITOLAK",
  "DIKONVERSI_SEBAGIAN",
  "DIKONVERSI",
  "DIBATALKAN",
] as const;

export type PrStatus = (typeof PR_STATUSES)[number];

export const PR_STATUS_LABELS: Record<PrStatus, string> = {
  DRAFT: "Draft",
  MENUNGGU_PERSETUJUAN: "Menunggu Persetujuan",
  DISETUJUI: "Disetujui",
  DITOLAK: "Ditolak",
  DIKONVERSI_SEBAGIAN: "Dikonversi Sebagian",
  DIKONVERSI: "Dikonversi",
  DIBATALKAN: "Dibatalkan",
};

export const PR_STATUS_BADGE_CLASSES: Record<PrStatus, string> = {
  DRAFT: "border-[#98989D]/40 bg-[#252525] text-[#98989D]",
  MENUNGGU_PERSETUJUAN: "border-[#00E5FF]/40 bg-[#00E5FF]/15 text-[#00E5FF]",
  DISETUJUI: "border-[#32D74B]/40 bg-[#32D74B]/15 text-[#32D74B]",
  DITOLAK: "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]",
  DIKONVERSI_SEBAGIAN: "border-[#FFB300]/40 bg-[#FFB300]/15 text-[#FFB300]",
  DIKONVERSI: "border-[#32D74B]/50 bg-[#32D74B]/20 text-[#32D74B]",
  DIBATALKAN: "border-[#98989D]/30 bg-[#1B1B1B] text-[#78787D] line-through",
};

export interface PermintaanPembelianListItem {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  neededByDate: string | null;
  suggestedPemasokId: number | null;
  suggestedPemasokNama: string | null;
  status: PrStatus;
  itemCount: number;
  totalEstimatedIdr: string;
  createdByUsername: string;
  createdAt: string;
}

export interface PermintaanPembelianItemView {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantityRequested: string;
  quantityConverted: string;
  quantityRemaining: string;
  estimatedUnitPrice: string | null;
  estimatedSubtotal: string | null;
  notes: string | null;
}

export interface PermintaanPembelianLinkedPoView {
  poId: number;
  poDocumentNumber: string;
  poStatus: string;
  pemasokNama: string;
  quantityConverted: string;
}

export interface PermintaanPembelianDetailView {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  neededByDate: string | null;
  suggestedPemasokId: number | null;
  suggestedPemasokKode: string | null;
  suggestedPemasokNama: string | null;
  notes: string | null;
  status: PrStatus;
  createdBy: number;
  createdByUsername: string;
  submittedBy: number | null;
  submittedAt: string | null;
  approvedBy: number | null;
  approvedAt: string | null;
  cancelledBy: number | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  rejectedReason: string | null;
  revisionCount: number;
  totalEstimatedIdr: string;
  createdAt: string;
  updatedAt: string;
  items: PermintaanPembelianItemView[];
  linkedPos: PermintaanPembelianLinkedPoView[];
}
