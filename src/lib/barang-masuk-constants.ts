export const BARANG_MASUK_STATUSES = [
  "DRAFT",
  "TERPOSTING",
  "DIBATALKAN",
  "DI_VOID",
] as const;

export type BarangMasukStatus = (typeof BARANG_MASUK_STATUSES)[number];

export const BARANG_MASUK_SOURCE_TYPES = [
  "LANGSUNG",
  "PESANAN_PEMBELIAN",
] as const;

export type BarangMasukSourceType = (typeof BARANG_MASUK_SOURCE_TYPES)[number];

export interface BarangMasukStatusMeta {
  label: string;
  badgeClass: string;
}

export const BARANG_MASUK_STATUS_META: Record<
  BarangMasukStatus,
  BarangMasukStatusMeta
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

export const BARANG_MASUK_SOURCE_TYPE_LABEL: Record<
  BarangMasukSourceType,
  string
> = {
  LANGSUNG: "Penerimaan Langsung",
  PESANAN_PEMBELIAN: "Pesanan Pembelian",
};

export interface BarangMasukListItem {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  sourceType: BarangMasukSourceType;
  pesananPembelianId: number | null;
  pesananPembelianNumber: string | null;
  pemasokId: number | null;
  pemasokKode: string | null;
  pemasokNama: string | null;
  receivedAt: string;
  externalRef: string | null;
  notes: string | null;
  status: BarangMasukStatus;
  lineCount: number;
  totalQuantity: string;
  totalValue: string;
  createdByUsername: string;
  createdAt: string;
  postedAt: string | null;
  cancelledAt: string | null;
  voidedAt: string | null;
}

export interface BarangMasukLineDetail {
  id: number;
  barangId: number;
  kodeSku: string;
  barcode: string | null;
  namaBarang: string;
  satuanName: string;
  lokasiId: number | null;
  lokasiKode: string | null;
  lokasiNama: string | null;
  pesananPembelianItemId: number | null;
  quantity: string;
  hargaBeliSatuan: string;
  subtotal: string;
  notes: string | null;
  mutasiId: number | null;
  currentWarehouseStock: string;
}

export interface BarangMasukMutasiRow {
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

export interface BarangMasukDetail {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  sourceType: BarangMasukSourceType;
  pesananPembelianId: number | null;
  pesananPembelianNumber: string | null;
  pemasokId: number | null;
  pemasokKode: string | null;
  pemasokNama: string | null;
  receivedAt: string;
  externalRef: string | null;
  notes: string | null;
  status: BarangMasukStatus;
  totalQuantity: string;
  totalValue: string;
  createdByUsername: string;
  postedByUsername: string | null;
  postedAt: string | null;
  cancelledByUsername: string | null;
  cancelledAt: string | null;
  cancelNote: string | null;
  voidedByUsername: string | null;
  voidedAt: string | null;
  voidNote: string | null;
  createdAt: string;
  updatedAt: string;
  items: BarangMasukLineDetail[];
  mutations: BarangMasukMutasiRow[];
}

export interface RiwayatPenerimaanRow {
  mutasiId: number;
  createdAt: string;
  receivedAt: string | null;
  documentId: number | null;
  documentNumber: string | null;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  lokasiId: number | null;
  lokasiKode: string | null;
  lokasiNama: string | null;
  pemasokId: number | null;
  pemasokKode: string | null;
  pemasokNama: string | null;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantity: string;
  unitCost: string | null;
  totalCostDelta: string | null;
  resultingBalance: string;
  note: string | null;
  externalRef: string | null;
  createdByUsername: string;
  isVoided: boolean;
  isLegacyV1: boolean;
}

export interface RiwayatPenerimaanResponse {
  items: RiwayatPenerimaanRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
