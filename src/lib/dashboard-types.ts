import type { CapacityStatus } from "@/lib/gudang-constants";
import type {
  ApprovalDocumentType,
  ApprovalDomain,
} from "@/lib/persetujuan-constants";
import type { PoStatus } from "@/lib/pesanan-pembelian-constants";

export type DashboardTrendDays = 7 | 30;

export interface DashboardWarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
}

export interface DashboardMetrics {
  totalActiveBarang: number;
  lowStockCount: number;
  outOfStockCount: number;
  todayMasukCount: number;
  todayKeluarCount: number;
  todayMasukTotal: string;
  todayKeluarTotal: string;
}

export type DashboardAdaptiveKpi =
  | {
      kind: "VALUASI";
      totalValuasiStok: string;
      unvaluedItemCount: number;
    }
  | {
      kind: "TRANSFER_DALAM_PERJALANAN";
      inTransitCount: number;
    }
  | {
      kind: "PESANAN_PEMBELIAN_AKTIF";
      activePoCount: number;
      overduePoCount: number;
    }
  | {
      kind: "RINGKASAN_GUDANG";
      activeGudangCount: number;
    };

export interface DashboardTrendPoint {
  date: string;
  label: string;
  masukTotal: string;
  keluarTotal: string;
  masukCount: number;
  keluarCount: number;
}

export interface DashboardStockTrend {
  days: DashboardTrendDays;
  points: DashboardTrendPoint[];
}

export interface DashboardValuationGudangBar {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  totalValue: string;
  percentage: number;
}

export interface DashboardValuationKategoriBar {
  kategoriId: number | null;
  label: string;
  totalValue: string;
  percentage: number;
}

export interface DashboardCapacityBar {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  totalUnits: string;
  maxUnits: string | null;
  unitPct: number | null;
  occupiedLocations: number;
  totalLocations: number | null;
  locationPct: number | null;
  effectivePct: number | null;
  basis: "UNIT" | "LOKASI" | "UNCONFIGURED";
  status: CapacityStatus;
}

export type DashboardSecondaryChart =
  | {
      kind: "VALUASI_DISTRIBUSI";
      byGudang: DashboardValuationGudangBar[];
      byKategori: DashboardValuationKategoriBar[];
    }
  | {
      kind: "UTILISASI_KAPASITAS";
      warehouses: DashboardCapacityBar[];
    };

export interface LowStockBarangItem {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  sisaStok: string;
  stokMinimum: string;
  status: "HABIS" | "MENIPIS";
}

export interface LatestMutasiItem {
  id: number;
  barangId: number;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  type: string;
  quantityDelta: string;
  resultingBalance: string;
  documentNumber: string | null;
  note: string | null;
  dibuatOlehUsername: string;
  createdAt: Date | string;
}

export interface DashboardPendingApprovalItem {
  id: number;
  documentType: ApprovalDocumentType;
  documentId: number;
  documentNumber: string;
  domain: ApprovalDomain;
  submittedByUsername: string;
  submittedAt: string;
  gudangNama: string | null;
}

export interface DashboardPendingApprovalsSummary {
  totalCount: number;
  inventoryCount: number;
  purchasingCount: number;
  items: DashboardPendingApprovalItem[];
}

export interface DashboardInTransitTransferItem {
  id: number;
  documentNumber: string;
  sourceGudangNama: string;
  destGudangNama: string;
  dispatchedAt: string | null;
  itemCount: number;
}

export interface DashboardInTransitTransfersSummary {
  totalCount: number;
  items: DashboardInTransitTransferItem[];
}

export interface DashboardUpcomingPoItem {
  id: number;
  documentNumber: string;
  pemasokNama: string;
  gudangNama: string;
  expectedDate: string;
  status: PoStatus;
  isOverdue: boolean;
}

export interface DashboardUpcomingPoSummary {
  totalCount: number;
  overdueCount: number;
  items: DashboardUpcomingPoItem[];
}

export interface DashboardData {
  selectedGudangId: number | null;
  trendDays: DashboardTrendDays;
  warehouses: DashboardWarehouseOption[];
  metrics: DashboardMetrics;
  adaptiveKpi: DashboardAdaptiveKpi;
  stockTrend: DashboardStockTrend;
  secondaryChart: DashboardSecondaryChart;
  lowStockItems: LowStockBarangItem[];
  latestMutasi: LatestMutasiItem[];
  pendingApprovals: DashboardPendingApprovalsSummary | null;
  inTransitTransfers: DashboardInTransitTransfersSummary | null;
  upcomingPurchaseOrders: DashboardUpcomingPoSummary | null;
}
