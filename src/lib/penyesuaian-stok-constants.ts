export const PENYESUAIAN_STATUSES = [
  "DRAFT",
  "MENUNGGU_PERSETUJUAN",
  "DITOLAK",
  "SELESAI",
  "DIBATALKAN",
  "VOID",
] as const;

export type PenyesuaianStatus = (typeof PENYESUAIAN_STATUSES)[number];

export interface PenyesuaianStatusMeta {
  label: string;
  badgeClass: string;
}

export const PENYESUAIAN_STATUS_META: Record<
  PenyesuaianStatus,
  PenyesuaianStatusMeta
> = {
  DRAFT: {
    label: "Draft",
    badgeClass:
      "border-[#FF9F0A]/40 bg-[#FF9F0A]/10 text-[#FF9F0A]",
  },
  MENUNGGU_PERSETUJUAN: {
    label: "Menunggu Persetujuan",
    badgeClass:
      "border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]",
  },
  DITOLAK: {
    label: "Ditolak",
    badgeClass:
      "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]",
  },
  SELESAI: {
    label: "Selesai",
    badgeClass:
      "border-[#32D74B]/40 bg-[#32D74B]/10 text-[#32D74B]",
  },
  DIBATALKAN: {
    label: "Dibatalkan",
    badgeClass:
      "border-[#98989D]/40 bg-[#98989D]/10 text-[#98989D]",
  },
  VOID: {
    label: "VOID",
    badgeClass:
      "border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]",
  },
};

export interface PenyesuaianListItem {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  reasonId: number;
  reasonCode: string;
  reasonName: string;
  note: string;
  status: PenyesuaianStatus;
  lineCount: number;
  createdByUsername: string;
  createdAt: string;
  postedAt: string | null;
  voidedAt: string | null;
}

export interface PenyesuaianLineDetail {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantityDelta: string;
  unitCost?: string | null;
  note: string | null;
  mutasiId: number | null;
  currentWarehouseStock: string;
}

export interface PenyesuaianMutasiRow {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  type: string;
  quantityDelta: string;
  resultingBalance: string;
  note: string | null;
  referenceMutasiId: number | null;
  createdAt: string;
}

export interface PenyesuaianDetail {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  reasonId: number;
  reasonCode: string;
  reasonName: string;
  note: string;
  status: PenyesuaianStatus;
  submittedAt?: string | null;
  submittedByUsername?: string | null;
  rejectedReason?: string | null;
  revisionCount?: number;
  postedAt: string | null;
  postedByUsername: string | null;
  voidNote: string | null;
  voidedAt: string | null;
  voidedByUsername: string | null;
  createdByUsername: string;
  createdAt: string;
  updatedAt: string;
  items: PenyesuaianLineDetail[];
  mutations: PenyesuaianMutasiRow[];
}
