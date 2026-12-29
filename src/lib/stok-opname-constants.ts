export const STOK_OPNAME_STATUSES = [
  "DRAFT",
  "MENUNGGU_PERSETUJUAN",
  "DITOLAK",
  "SELESAI",
  "DIBATALKAN",
  "VOID",
] as const;

export type StokOpnameStatus = (typeof STOK_OPNAME_STATUSES)[number];

export const STOK_OPNAME_STATUS_LABELS: Record<StokOpnameStatus, string> = {
  DRAFT: "Draft",
  MENUNGGU_PERSETUJUAN: "Menunggu Persetujuan",
  DITOLAK: "Ditolak",
  SELESAI: "Selesai",
  DIBATALKAN: "Dibatalkan",
  VOID: "VOID",
};

export interface StokOpnameConflictItem {
  itemId: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  snapshotSystemStok: string;
  latestSystemStok: string;
  snapshotLastMutasiId: number | null;
  latestMutasiId: number | null;
  countedStok: string | null;
}

export interface StokOpnameItemView {
  id: number;
  stokOpnameId: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  kategoriName: string | null;
  lokasiId: number | null;
  kodeLokasi: string | null;
  namaLokasi: string | null;
  systemStokSnapshot: string;
  snapshotLastMutasiId: number | null;
  countedStok: string | null;
  variance: string | null;
  unitCost?: string | null;
  notes: string | null;
  mutasiStokId: number | null;
  updatedAt: string;
}

export interface StokOpnameListItemView {
  id: number;
  documentNumber: string;
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  zonaId: number | null;
  namaZona: string | null;
  kategoriId: number | null;
  namaKategori: string | null;
  status: StokOpnameStatus;
  submittedBy?: number | null;
  submittedAt?: string | null;
  rejectedReason?: string | null;
  revisionCount?: number;
  notes: string | null;
  voidNote: string | null;
  dibuatOleh: number;
  dibuatOlehUsername: string;
  difinalisasiOleh: number | null;
  difinalisasiOlehUsername: string | null;
  dibatalkanOleh: number | null;
  dibatalkanOlehUsername: string | null;
  divoidOleh: number | null;
  divoidOlehUsername: string | null;
  snapshotAt: string;
  finalizedAt: string | null;
  cancelledAt: string | null;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  totalItems: number;
  countedItems: number;
  varianceItems: number;
}

export interface StokOpnameDetailView extends StokOpnameListItemView {
  items: StokOpnameItemView[];
}

export function formatStokNumber(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === "") return "—";
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return String(raw);
  return num.toLocaleString("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function computeLiveVariance(
  countedRaw: string,
  systemStokSnapshot: string
): number | null {
  const trimmed = countedRaw.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const counted = Number(trimmed);
  const sys = Number(systemStokSnapshot);
  if (!Number.isFinite(counted) || !Number.isFinite(sys)) return null;
  return Math.round((counted - sys) * 100) / 100;
}
