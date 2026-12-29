export const RETUR_PEMBELIAN_STATUSES = [
  "DRAFT",
  "TERPOSTING",
  "DIBATALKAN",
  "DI_VOID",
] as const;

export type ReturPembelianStatus = (typeof RETUR_PEMBELIAN_STATUSES)[number];

export const RETUR_PEMBELIAN_SOURCE_TYPES = [
  "LANGSUNG",
  "BARANG_MASUK",
  "PESANAN_PEMBELIAN",
] as const;

export type ReturPembelianSourceType =
  (typeof RETUR_PEMBELIAN_SOURCE_TYPES)[number];

export const RETUR_PEMBELIAN_REASON_PRESETS = [
  "Barang Rusak",
  "Salah Kirim",
  "Kelebihan Kirim",
  "Tidak Sesuai Spesifikasi",
  "Mendekati / Lewat Kadaluarsa",
  "Lainnya",
] as const;

export interface ReturPembelianStatusMeta {
  label: string;
  badgeClass: string;
}

export const RETUR_PEMBELIAN_STATUS_META: Record<
  ReturPembelianStatus,
  ReturPembelianStatusMeta
> = {
  DRAFT: {
    label: "Draft",
    badgeClass: "border-[#FF9F0A]/40 bg-[#FF9F0A]/10 text-[#FF9F0A]",
  },
  TERPOSTING: {
    label: "Terposting",
    badgeClass: "border-[#32D74B]/40 bg-[#32D74B]/10 text-[#32D74B]",
  },
  DIBATALKAN: {
    label: "Dibatalkan",
    badgeClass: "border-[#98989D]/40 bg-[#98989D]/10 text-[#98989D]",
  },
  DI_VOID: {
    label: "Di-VOID",
    badgeClass: "border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]",
  },
};

export const RETUR_PEMBELIAN_SOURCE_TYPE_LABEL: Record<
  ReturPembelianSourceType,
  string
> = {
  LANGSUNG: "Retur Langsung",
  BARANG_MASUK: "Referensi Barang Masuk",
  PESANAN_PEMBELIAN: "Referensi Pesanan Pembelian",
};

export interface ReturPembelianListItem {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  pemasokId: number;
  pemasokKode: string;
  pemasokNama: string;
  sourceType: ReturPembelianSourceType;
  barangMasukId: number | null;
  barangMasukNumber: string | null;
  pesananPembelianId: number | null;
  pesananPembelianNumber: string | null;
  returnedAt: string;
  reason: string;
  notes: string | null;
  status: ReturPembelianStatus;
  lineCount: number;
  totalQuantity: string;
  totalValue: string;
  createdByUsername: string;
  createdAt: string;
  postedAt: string | null;
  cancelledAt: string | null;
  voidedAt: string | null;
}

export interface ReturPembelianLineDetail {
  id: number;
  barangId: number;
  kodeSku: string;
  barcode: string | null;
  namaBarang: string;
  satuanName: string;
  lokasiId: number | null;
  lokasiKode: string | null;
  lokasiNama: string | null;
  barangMasukItemId: number | null;
  pesananPembelianItemId: number | null;
  quantity: string;
  unitCostSnapshot: string | null;
  totalCostSnapshot: string | null;
  notes: string | null;
  mutasiId: number | null;
  currentWarehouseStock: string;
  currentWarehouseAvgCost: string;
}

export interface ReturPembelianMutasiRow {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  type: string;
  quantityDelta: string;
  resultingBalance: string;
  unitCost: string | null;
  totalCostDelta: string | null;
  resultingUnitCost: string | null;
  resultingTotalValue: string | null;
  note: string | null;
  referenceMutasiId: number | null;
  createdAt: string;
}

export interface ReturPembelianDetail {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  pemasokId: number;
  pemasokKode: string;
  pemasokNama: string;
  sourceType: ReturPembelianSourceType;
  barangMasukId: number | null;
  barangMasukNumber: string | null;
  pesananPembelianId: number | null;
  pesananPembelianNumber: string | null;
  returnedAt: string;
  reason: string;
  notes: string | null;
  status: ReturPembelianStatus;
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
  totalValue: string;
  items: ReturPembelianLineDetail[];
  mutasi: ReturPembelianMutasiRow[];
}
