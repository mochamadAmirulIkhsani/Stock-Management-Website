import {
  TRANSFER_MODES,
  TRANSFER_MODE_LABELS,
  type TransferMode,
} from "@/lib/gudang-constants";

export { TRANSFER_MODES, TRANSFER_MODE_LABELS, type TransferMode };

export const TRANSFER_STATUSES = [
  "DRAFT",
  "MENUNGGU_PERSETUJUAN",
  "DITOLAK",
  "DALAM_PERJALANAN",
  "DITERIMA",
  "DIBATALKAN",
  "VOID",
] as const;

export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  DRAFT: "Draft",
  MENUNGGU_PERSETUJUAN: "Menunggu Persetujuan",
  DITOLAK: "Ditolak",
  DALAM_PERJALANAN: "Dalam Perjalanan",
  DITERIMA: "Diterima",
  DIBATALKAN: "Dibatalkan",
  VOID: "VOID",
};

export const TRANSFER_STATUS_BADGE_CLASSES: Record<TransferStatus, string> = {
  DRAFT: "bg-[#2C2C2E] text-[#E5E5EA] border-[#3A3A3C]",
  MENUNGGU_PERSETUJUAN: "bg-[#00E5FF]/15 text-[#00E5FF] border-[#00E5FF]/40",
  DITOLAK: "bg-[#FF453A]/15 text-[#FF453A] border-[#FF453A]/40",
  DALAM_PERJALANAN: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  DITERIMA: "bg-[#32D74B]/15 text-[#32D74B] border-[#32D74B]/30",
  DIBATALKAN: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
  VOID: "bg-[#FF453A]/15 text-[#FF453A] border-[#FF453A]/30",
};

export interface TransferStokLineView {
  id: number;
  transferStokId: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantity: string;
  notes: string | null;
  mutasiKeluarId: number | null;
  mutasiMasukId: number | null;
  sourceAvailableStok: string;
}

export interface TransferStokMutasiView {
  id: number;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  type: string;
  quantityDelta: string;
  resultingBalance: string;
  note: string | null;
  referenceMutasiId: number | null;
  dibuatOlehName: string;
  createdAt: string;
}

export interface TransferStokSummaryView {
  id: number;
  documentNumber: string;
  sourceGudangId: number;
  sourceGudangKode: string;
  sourceGudangNama: string;
  destGudangId: number;
  destGudangKode: string;
  destGudangNama: string;
  mode: TransferMode;
  status: TransferStatus;
  submittedBy?: number | null;
  submittedAt?: string | null;
  rejectedReason?: string | null;
  revisionCount?: number;
  notes: string | null;
  itemCount: number;
  totalQuantity: string;
  createdBy: number;
  createdByName: string;
  dispatchedBy: number | null;
  dispatchedByName: string | null;
  dispatchedAt: string | null;
  receivedBy: number | null;
  receivedByName: string | null;
  receivedAt: string | null;
  cancelledBy: number | null;
  cancelledByName: string | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  voidedBy: number | null;
  voidedByName: string | null;
  voidedAt: string | null;
  voidNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransferStokDetailView extends TransferStokSummaryView {
  items: TransferStokLineView[];
  mutasiEntries: TransferStokMutasiView[];
}
