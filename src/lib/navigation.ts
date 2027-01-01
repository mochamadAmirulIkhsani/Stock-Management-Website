import { SYSTEM_ROLE_SLUGS, type PermissionCode } from "@/lib/rbac";

export type NavSectionId =
  | "menu-utama"
  | "manajemen"
  | "administrasi-sistem";

export type NavIconKey =
  | "home"
  | "package"
  | "boxes"
  | "package-plus"
  | "package-minus"
  | "shopping-cart"
  | "truck"
  | "users"
  | "warehouse"
  | "check-circle"
  | "bar-chart"
  | "bell"
  | "user-cog"
  | "shield-check"
  | "scroll-text"
  | "settings";

export interface PermissionSubject {
  roleSlug: string;
  isSuperAdmin: boolean;
  permissions: readonly PermissionCode[];
}

export interface NavSectionDefinition {
  id: NavSectionId;
  label: string;
  shortLabel: string;
}

export interface NavSubmenuDefinition {
  id: string;
  featureId: string;
  label: string;
  href: string;
  requiredPermissions: readonly PermissionCode[];
  requireAllPermissions?: boolean;
}

export interface NavMenuDefinition {
  id: string;
  featureId: string;
  section: NavSectionId;
  label: string;
  icon: NavIconKey;
  href?: string;
  requiredPermissions?: readonly PermissionCode[];
  submenus?: readonly NavSubmenuDefinition[];
}

export interface VisibleNavMenu {
  id: string;
  featureId: string;
  section: NavSectionId;
  label: string;
  icon: NavIconKey;
  href?: string;
  submenus: NavSubmenuDefinition[];
}

export interface VisibleNavSection {
  id: NavSectionId;
  label: string;
  shortLabel: string;
  menus: VisibleNavMenu[];
}

export interface MobileBottomBarItem {
  id: "beranda" | "masuk" | "keluar" | "barang";
  label: string;
  href: string;
  tone: "default" | "positive" | "negative";
  requiredPermissions: readonly PermissionCode[];
}

export type QuickCreateCategory =
  | "Dokumen Operasional"
  | "Master Data"
  | "Administrasi";

export type QuickCreateMode = "navigate" | "modal";

export interface QuickCreateAction {
  id: string;
  featureId: string;
  label: string;
  category: QuickCreateCategory;
  mode: QuickCreateMode;
  href: string;
  accent?: string;
  requiredPermissions: readonly PermissionCode[];
}

export interface BreadcrumbSegment {
  label: string;
  href?: string;
}

export interface LegacyRedirectResult {
  destination: string;
  status: 308;
}

export const NAV_SECTIONS: readonly NavSectionDefinition[] = [
  { id: "menu-utama", label: "Menu Utama", shortLabel: "Utama" },
  { id: "manajemen", label: "Manajemen", shortLabel: "Manajemen" },
  {
    id: "administrasi-sistem",
    label: "Administrasi Sistem",
    shortLabel: "Sistem",
  },
];

/**
 * Progressive Disclosure Active-Feature Registry (#33 / Spec #34 / Spec #43 / Spec #52 / Spec #58 / Spec #66).
 * All 16 sidebar modules and submenus across Milestones 1 through 5 are active with zero placeholders.
 */
export const ACTIVE_FEATURE_IDS: ReadonlySet<string> = new Set([
  // Seksi 1 — Menu Utama (M1 + M2.2 + M2.3 + M2.4)
  "beranda",
  "barang",
  "barang.semua",
  "barang.kategori",
  "barang.merek",
  "barang.satuan",
  "inventaris",
  "inventaris.sisa-stok",
  "inventaris.mutasi",
  "inventaris.penyesuaian",
  "inventaris.transfer",
  "inventaris.opname",
  "inventaris.valuasi",
  "barang-masuk",
  "barang-masuk.semua",
  "barang-masuk.catat",
  "barang-masuk.riwayat",
  "barang-keluar",
  "barang-keluar.semua",
  "barang-keluar.catat",
  "barang-keluar.riwayat",
  "pembelian",
  "pembelian.permintaan",
  "pembelian.pesanan",
  "pembelian.retur",
  "pembelian.riwayat",
  "pemasok",
  "pemasok.semua",
  "pemasok.kinerja",
  "pelanggan",
  "pelanggan.semua",
  "gudang",
  "gudang.daftar",
  "gudang.zona-lokasi",
  "gudang.kapasitas",

  // Seksi 2 — Manajemen (M4.1 Persetujuan + M5 Laporan & Notifikasi)
  "persetujuan",
  "persetujuan.menunggu",
  "persetujuan.disetujui",
  "persetujuan.ditolak",
  "persetujuan.riwayat",
  "laporan",
  "laporan.sisa-stok",
  "laporan.mutasi-stok",
  "laporan.valuasi-stok",
  "laporan.stok-opname",
  "laporan.pembelian",
  "laporan.penjualan",
  "laporan.pemasok",
  "laporan.pelanggan",
  "laporan.gudang",
  "notifikasi",
  "notifikasi.semua",

  // Seksi 3 — Administrasi Sistem (M1 + M2.1 + M2.4 + M4.1 + M5)
  "manajemen-pengguna",
  "manajemen-pengguna.semua",
  "manajemen-pengguna.tambah",
  "manajemen-pengguna.aktivitas",
  "peran-hak-akses",
  "peran-hak-akses.semua",
  "peran-hak-akses.buat",
  "peran-hak-akses.hak-akses",
  "log-aktivitas",
  "log-aktivitas.pengguna",
  "log-aktivitas.inventaris",
  "log-aktivitas.dokumen",
  "log-aktivitas.sistem",
  "pengaturan",
  "pengaturan.umum",
  "pengaturan.profil-usaha",
  "pengaturan.keamanan",
  "pengaturan.gudang",
  "pengaturan.penomoran-dokumen",
  "pengaturan.inventaris",
  "pengaturan.pembelian",
  "pengaturan.notifikasi",
  "pengaturan.cadangan",
]);

export function isFeatureActive(featureId: string): boolean {
  return ACTIVE_FEATURE_IDS.has(featureId);
}

export const NAV_MENUS: readonly NavMenuDefinition[] = [
  // Seksi 1 — Menu Utama
  {
    id: "beranda",
    featureId: "beranda",
    section: "menu-utama",
    label: "Beranda",
    icon: "home",
    href: "/",
    requiredPermissions: ["beranda:view"],
  },
  {
    id: "barang",
    featureId: "barang",
    section: "menu-utama",
    label: "Barang",
    icon: "package",
    href: "/barang",
    submenus: [
      {
        id: "semua-barang",
        featureId: "barang.semua",
        label: "Semua Barang",
        href: "/barang",
        requiredPermissions: ["barang:view"],
      },
      {
        id: "kategori",
        featureId: "barang.kategori",
        label: "Kategori",
        href: "/barang/kategori",
        requiredPermissions: ["kategori:manage"],
      },
      {
        id: "merek",
        featureId: "barang.merek",
        label: "Merek",
        href: "/barang/merek",
        requiredPermissions: ["merek:manage"],
      },
      {
        id: "satuan",
        featureId: "barang.satuan",
        label: "Satuan",
        href: "/barang/satuan",
        requiredPermissions: ["satuan:manage"],
      },
    ],
  },
  {
    id: "inventaris",
    featureId: "inventaris",
    section: "menu-utama",
    label: "Inventaris",
    icon: "boxes",
    submenus: [
      {
        id: "sisa-stok",
        featureId: "inventaris.sisa-stok",
        label: "Ringkasan Sisa Stok",
        href: "/inventaris/sisa-stok",
        requiredPermissions: ["stok:view"],
      },
      {
        id: "mutasi-stok",
        featureId: "inventaris.mutasi",
        label: "Mutasi Stok",
        href: "/inventaris/mutasi",
        requiredPermissions: [
          "mutasi_stok:view",
          "barang_masuk:view",
          "barang_keluar:view",
        ],
      },
      {
        id: "penyesuaian-stok",
        featureId: "inventaris.penyesuaian",
        label: "Penyesuaian Stok",
        href: "/inventaris/penyesuaian",
        requiredPermissions: ["penyesuaian_stok:view"],
      },
      {
        id: "transfer-stok",
        featureId: "inventaris.transfer",
        label: "Transfer Stok",
        href: "/inventaris/transfer",
        requiredPermissions: ["transfer_stok:view"],
      },
      {
        id: "stok-opname",
        featureId: "inventaris.opname",
        label: "Stok Opname",
        href: "/inventaris/opname",
        requiredPermissions: ["stok_opname:view"],
      },
      {
        id: "valuasi-stok",
        featureId: "inventaris.valuasi",
        label: "Valuasi Stok",
        href: "/inventaris/valuasi",
        requiredPermissions: ["valuasi_stok:view"],
      },
    ],
  },
  {
    id: "barang-masuk",
    featureId: "barang-masuk",
    section: "menu-utama",
    label: "Barang Masuk",
    icon: "package-plus",
    href: "/barang-masuk",
    submenus: [
      {
        id: "semua-masuk",
        featureId: "barang-masuk.semua",
        label: "Semua Barang Masuk",
        href: "/barang-masuk",
        requiredPermissions: ["barang_masuk:view"],
      },
      {
        id: "catat-masuk",
        featureId: "barang-masuk.catat",
        label: "Catat Barang Masuk",
        href: "/barang-masuk/catat",
        requiredPermissions: ["barang_masuk:create"],
      },
      {
        id: "riwayat-penerimaan",
        featureId: "barang-masuk.riwayat",
        label: "Riwayat Penerimaan",
        href: "/barang-masuk/riwayat",
        requiredPermissions: ["barang_masuk:view"],
      },
    ],
  },
  {
    id: "barang-keluar",
    featureId: "barang-keluar",
    section: "menu-utama",
    label: "Barang Keluar",
    icon: "package-minus",
    href: "/barang-keluar",
    submenus: [
      {
        id: "semua-keluar",
        featureId: "barang-keluar.semua",
        label: "Semua Barang Keluar",
        href: "/barang-keluar",
        requiredPermissions: ["barang_keluar:view"],
      },
      {
        id: "catat-keluar",
        featureId: "barang-keluar.catat",
        label: "Catat Barang Keluar",
        href: "/barang-keluar/catat",
        requiredPermissions: ["barang_keluar:create"],
      },
      {
        id: "riwayat-pengeluaran",
        featureId: "barang-keluar.riwayat",
        label: "Riwayat Pengeluaran",
        href: "/barang-keluar/riwayat",
        requiredPermissions: ["barang_keluar:view"],
      },
    ],
  },
  {
    id: "pembelian",
    featureId: "pembelian",
    section: "menu-utama",
    label: "Pembelian",
    icon: "shopping-cart",
    submenus: [
      {
        id: "permintaan-pembelian",
        featureId: "pembelian.permintaan",
        label: "Permintaan Pembelian",
        href: "/pembelian/permintaan",
        requiredPermissions: ["permintaan_pembelian:view"],
      },
      {
        id: "pesanan-pembelian",
        featureId: "pembelian.pesanan",
        label: "Pesanan Pembelian",
        href: "/pembelian/pesanan",
        requiredPermissions: ["pesanan_pembelian:view"],
      },
      {
        id: "retur-pembelian",
        featureId: "pembelian.retur",
        label: "Retur Pembelian",
        href: "/pembelian/retur",
        requiredPermissions: ["retur_pembelian:view"],
      },
      {
        id: "riwayat-pembelian",
        featureId: "pembelian.riwayat",
        label: "Riwayat Pembelian",
        href: "/pembelian/riwayat",
        requiredPermissions: [
          "pesanan_pembelian:view",
          "retur_pembelian:view",
        ],
      },
    ],
  },
  {
    id: "pemasok",
    featureId: "pemasok",
    section: "menu-utama",
    label: "Pemasok",
    icon: "truck",
    href: "/pemasok",
    submenus: [
      {
        id: "semua-pemasok",
        featureId: "pemasok.semua",
        label: "Semua Pemasok",
        href: "/pemasok",
        requiredPermissions: ["pemasok:view"],
      },
      {
        id: "kinerja-pemasok",
        featureId: "pemasok.kinerja",
        label: "Kinerja Pemasok",
        href: "/pemasok/kinerja",
        requiredPermissions: ["kinerja_pemasok:view"],
      },
    ],
  },
  {
    id: "pelanggan",
    featureId: "pelanggan",
    section: "menu-utama",
    label: "Pelanggan",
    icon: "users",
    href: "/pelanggan",
    submenus: [
      {
        id: "semua-pelanggan",
        featureId: "pelanggan.semua",
        label: "Semua Pelanggan",
        href: "/pelanggan",
        requiredPermissions: ["pelanggan:view"],
      },
    ],
  },
  {
    id: "gudang",
    featureId: "gudang",
    section: "menu-utama",
    label: "Gudang",
    icon: "warehouse",
    href: "/gudang",
    submenus: [
      {
        id: "daftar-gudang",
        featureId: "gudang.daftar",
        label: "Daftar Gudang",
        href: "/gudang",
        requiredPermissions: ["gudang:view"],
      },
      {
        id: "zona-lokasi",
        featureId: "gudang.zona-lokasi",
        label: "Zona & Lokasi",
        href: "/gudang/zona-lokasi",
        requiredPermissions: ["gudang:view", "lokasi_gudang:manage"],
      },
      {
        id: "kapasitas-gudang",
        featureId: "gudang.kapasitas",
        label: "Kapasitas Gudang",
        href: "/gudang/kapasitas",
        requiredPermissions: ["gudang:view"],
      },
    ],
  },

  // Seksi 2 — Manajemen (Milestone 4-5)
  {
    id: "persetujuan",
    featureId: "persetujuan",
    section: "manajemen",
    label: "Persetujuan",
    icon: "check-circle",
    submenus: [
      {
        id: "persetujuan-menunggu",
        featureId: "persetujuan.menunggu",
        label: "Menunggu Persetujuan",
        href: "/persetujuan/menunggu",
        requiredPermissions: ["persetujuan:view"],
      },
      {
        id: "persetujuan-disetujui",
        featureId: "persetujuan.disetujui",
        label: "Disetujui",
        href: "/persetujuan/disetujui",
        requiredPermissions: ["persetujuan:view"],
      },
      {
        id: "persetujuan-ditolak",
        featureId: "persetujuan.ditolak",
        label: "Ditolak",
        href: "/persetujuan/ditolak",
        requiredPermissions: ["persetujuan:view"],
      },
      {
        id: "persetujuan-riwayat",
        featureId: "persetujuan.riwayat",
        label: "Riwayat Persetujuan",
        href: "/persetujuan/riwayat",
        requiredPermissions: ["persetujuan:view"],
      },
    ],
  },
  {
    id: "laporan",
    featureId: "laporan",
    section: "manajemen",
    label: "Laporan & Analitik",
    icon: "bar-chart",
    submenus: [
      {
        id: "lap-sisa-stok",
        featureId: "laporan.sisa-stok",
        label: "Laporan Sisa Stok",
        href: "/laporan/sisa-stok",
        requiredPermissions: ["laporan_inventaris:view"],
      },
      {
        id: "lap-mutasi-stok",
        featureId: "laporan.mutasi-stok",
        label: "Laporan Mutasi Stok",
        href: "/laporan/mutasi-stok",
        requiredPermissions: ["laporan_inventaris:view"],
      },
      {
        id: "lap-valuasi-stok",
        featureId: "laporan.valuasi-stok",
        label: "Laporan Valuasi Stok",
        href: "/laporan/valuasi-stok",
        requiredPermissions: ["laporan_valuasi:view", "valuasi_stok:view"],
        requireAllPermissions: true,
      },
      {
        id: "lap-stok-opname",
        featureId: "laporan.stok-opname",
        label: "Laporan Stok Opname",
        href: "/laporan/stok-opname",
        requiredPermissions: ["laporan_inventaris:view"],
      },
      {
        id: "lap-pembelian",
        featureId: "laporan.pembelian",
        label: "Laporan Pembelian",
        href: "/laporan/pembelian",
        requiredPermissions: ["laporan_pembelian:view"],
      },
      {
        id: "lap-penjualan",
        featureId: "laporan.penjualan",
        label: "Laporan Penjualan",
        href: "/laporan/penjualan",
        requiredPermissions: ["laporan_penjualan:view"],
      },
      {
        id: "lap-pemasok",
        featureId: "laporan.pemasok",
        label: "Laporan Pemasok",
        href: "/laporan/pemasok",
        requiredPermissions: ["laporan_pembelian:view"],
      },
      {
        id: "lap-pelanggan",
        featureId: "laporan.pelanggan",
        label: "Laporan Pelanggan",
        href: "/laporan/pelanggan",
        requiredPermissions: ["laporan_penjualan:view"],
      },
      {
        id: "lap-gudang",
        featureId: "laporan.gudang",
        label: "Laporan Gudang",
        href: "/laporan/gudang",
        requiredPermissions: ["laporan_inventaris:view"],
      },
    ],
  },
  {
    id: "notifikasi",
    featureId: "notifikasi",
    section: "manajemen",
    label: "Notifikasi",
    icon: "bell",
    href: "/notifikasi",
    submenus: [
      {
        id: "semua-notifikasi",
        featureId: "notifikasi.semua",
        label: "Semua Notifikasi",
        href: "/notifikasi",
        requiredPermissions: ["beranda:view"],
      },
    ],
  },

  // Seksi 3 — Administrasi Sistem (M1)
  {
    id: "manajemen-pengguna",
    featureId: "manajemen-pengguna",
    section: "administrasi-sistem",
    label: "Manajemen Pengguna",
    icon: "user-cog",
    href: "/pengguna",
    submenus: [
      {
        id: "semua-pengguna",
        featureId: "manajemen-pengguna.semua",
        label: "Semua Pengguna",
        href: "/pengguna",
        requiredPermissions: ["pengguna:view"],
      },
      {
        id: "tambah-pengguna",
        featureId: "manajemen-pengguna.tambah",
        label: "Tambah Pengguna",
        href: "/pengguna/tambah",
        requiredPermissions: ["pengguna:create"],
      },
      {
        id: "aktivitas-per-pengguna",
        featureId: "manajemen-pengguna.aktivitas",
        label: "Aktivitas Pengguna",
        href: "/pengguna/aktivitas",
        requiredPermissions: ["aktivitas_pengguna:view"],
      },
    ],
  },
  {
    id: "peran-hak-akses",
    featureId: "peran-hak-akses",
    section: "administrasi-sistem",
    label: "Peran & Hak Akses",
    icon: "shield-check",
    href: "/peran",
    submenus: [
      {
        id: "semua-peran",
        featureId: "peran-hak-akses.semua",
        label: "Semua Peran",
        href: "/peran",
        requiredPermissions: ["peran:view", "peran:manage"],
      },
      {
        id: "buat-peran",
        featureId: "peran-hak-akses.buat",
        label: "Buat Peran",
        href: "/peran/buat",
        requiredPermissions: ["peran:manage"],
      },
      {
        id: "kelola-hak-akses",
        featureId: "peran-hak-akses.hak-akses",
        label: "Kelola Hak Akses",
        href: "/peran/hak-akses",
        requiredPermissions: ["peran:view", "peran:manage"],
      },
    ],
  },
  {
    id: "log-aktivitas",
    featureId: "log-aktivitas",
    section: "administrasi-sistem",
    label: "Log Aktivitas",
    icon: "scroll-text",
    submenus: [
      {
        id: "log-pengguna",
        featureId: "log-aktivitas.pengguna",
        label: "Aktivitas Pengguna",
        href: "/log-aktivitas/pengguna",
        requiredPermissions: ["log_aktivitas:view"],
      },
      {
        id: "log-inventaris",
        featureId: "log-aktivitas.inventaris",
        label: "Log Perubahan Inventaris",
        href: "/log-aktivitas/inventaris",
        requiredPermissions: ["log_aktivitas:view"],
      },
      {
        id: "log-dokumen",
        featureId: "log-aktivitas.dokumen",
        label: "Log Dokumen Operasional",
        href: "/log-aktivitas/dokumen",
        requiredPermissions: ["log_aktivitas:view"],
      },
      {
        id: "log-sistem",
        featureId: "log-aktivitas.sistem",
        label: "Log Sistem",
        href: "/log-aktivitas/sistem",
        requiredPermissions: ["log_aktivitas:view"],
      },
    ],
  },
  {
    id: "pengaturan",
    featureId: "pengaturan",
    section: "administrasi-sistem",
    label: "Pengaturan",
    icon: "settings",
    submenus: [
      {
        id: "pengaturan-umum",
        featureId: "pengaturan.umum",
        label: "Umum",
        href: "/pengaturan/umum",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "profil-usaha",
        featureId: "pengaturan.profil-usaha",
        label: "Profil Usaha",
        href: "/pengaturan/profil-usaha",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "pengaturan-keamanan",
        featureId: "pengaturan.keamanan",
        label: "Keamanan",
        href: "/pengaturan/keamanan",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "pengaturan-gudang",
        featureId: "pengaturan.gudang",
        label: "Gudang",
        href: "/pengaturan/gudang",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "penomoran-dokumen",
        featureId: "pengaturan.penomoran-dokumen",
        label: "Penomoran Dokumen",
        href: "/pengaturan/penomoran-dokumen",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "pengaturan-inventaris",
        featureId: "pengaturan.inventaris",
        label: "Inventaris",
        href: "/pengaturan/inventaris",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "pengaturan-pembelian",
        featureId: "pengaturan.pembelian",
        label: "Pembelian",
        href: "/pengaturan/pembelian",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "pengaturan-notifikasi",
        featureId: "pengaturan.notifikasi",
        label: "Notifikasi",
        href: "/pengaturan/notifikasi",
        requiredPermissions: ["pengaturan:view"],
      },
      {
        id: "cadangan-pemulihan",
        featureId: "pengaturan.cadangan",
        label: "Cadangan & Pemulihan",
        href: "/pengaturan/cadangan",
        requiredPermissions: ["cadangan:manage"],
      },
    ],
  },
];

const MOBILE_BOTTOM_BAR_ITEMS: readonly MobileBottomBarItem[] = [
  {
    id: "beranda",
    label: "Beranda",
    href: "/",
    tone: "default",
    requiredPermissions: ["beranda:view"],
  },
  {
    id: "masuk",
    label: "+ Masuk",
    href: "/barang-masuk/catat",
    tone: "positive",
    requiredPermissions: ["barang_masuk:create"],
  },
  {
    id: "keluar",
    label: "- Keluar",
    href: "/barang-keluar/catat",
    tone: "negative",
    requiredPermissions: ["barang_keluar:create"],
  },
  {
    id: "barang",
    label: "Barang",
    href: "/barang",
    tone: "default",
    requiredPermissions: ["barang:view"],
  },
];

export const QUICK_CREATE_ACTIONS: readonly QuickCreateAction[] = [
  // Milestone 3 — Operational Stock Document Entry (navigate to full INB/OUT form)
  {
    id: "barang-masuk",
    featureId: "barang-masuk.catat",
    label: "Barang Masuk",
    category: "Dokumen Operasional",
    mode: "navigate",
    href: "/barang-masuk/catat",
    accent: "text-[#32D74B]",
    requiredPermissions: ["barang_masuk:create"],
  },
  {
    id: "barang-keluar",
    featureId: "barang-keluar.catat",
    label: "Barang Keluar",
    category: "Dokumen Operasional",
    mode: "navigate",
    href: "/barang-keluar/catat",
    accent: "text-[#FF453A]",
    requiredPermissions: ["barang_keluar:create"],
  },
  // Milestone 4 — Purchasing Operational Documents (navigate to full PR/PO/RET form)
  {
    id: "permintaan-pembelian",
    featureId: "pembelian.permintaan",
    label: "Permintaan Pembelian",
    category: "Dokumen Operasional",
    mode: "navigate",
    href: "/pembelian/permintaan/buat",
    accent: "text-[#00E5FF]",
    requiredPermissions: ["permintaan_pembelian:create"],
  },
  {
    id: "pesanan-pembelian",
    featureId: "pembelian.pesanan",
    label: "Pesanan Pembelian",
    category: "Dokumen Operasional",
    mode: "navigate",
    href: "/pembelian/pesanan/buat",
    accent: "text-[#00E5FF]",
    requiredPermissions: ["pesanan_pembelian:create"],
  },
  {
    id: "retur-pembelian",
    featureId: "pembelian.retur",
    label: "Retur Pembelian",
    category: "Dokumen Operasional",
    mode: "navigate",
    href: "/pembelian/retur/buat",
    accent: "text-[#FF9F0A]",
    requiredPermissions: ["retur_pembelian:create"],
  },
  // Milestone 1 — Master Data (inline modal)
  {
    id: "tambah-barang",
    featureId: "barang.semua",
    label: "Tambah Barang",
    category: "Master Data",
    mode: "modal",
    href: "/barang",
    requiredPermissions: ["barang:create"],
  },
  // Milestone 1 — Administration (navigate to full form)
  {
    id: "tambah-pengguna",
    featureId: "manajemen-pengguna.tambah",
    label: "Tambah Pengguna",
    category: "Administrasi",
    mode: "navigate",
    href: "/pengguna/tambah",
    requiredPermissions: ["pengguna:create"],
  },
  {
    id: "buat-peran",
    featureId: "peran-hak-akses.buat",
    label: "Buat Peran",
    category: "Administrasi",
    mode: "navigate",
    href: "/peran/buat",
    requiredPermissions: ["peran:manage"],
  },
  // Milestone 2 — Active operational & master data actions
  {
    id: "transfer-stok",
    featureId: "inventaris.transfer",
    label: "Transfer Stok",
    category: "Dokumen Operasional",
    mode: "navigate",
    href: "/inventaris/transfer/buat",
    requiredPermissions: ["transfer_stok:create"],
  },
  {
    id: "tambah-pemasok",
    featureId: "pemasok.semua",
    label: "Tambah Pemasok",
    category: "Master Data",
    mode: "modal",
    href: "/pemasok",
    requiredPermissions: ["pemasok:create"],
  },
  {
    id: "tambah-pelanggan",
    featureId: "pelanggan.semua",
    label: "Tambah Pelanggan",
    category: "Master Data",
    mode: "modal",
    href: "/pelanggan",
    requiredPermissions: ["pelanggan:create"],
  },
];

export const LEGACY_ROUTE_REDIRECTS: Readonly<Record<string, string>> = {
  "/kategori": "/barang/kategori",
  "/satuan": "/barang/satuan",
  "/mutasi": "/inventaris/mutasi",
  "/admin/users": "/pengguna",
  "/admin/audit-log": "/log-aktivitas/pengguna",
  "/admin/settings": "/pengaturan/profil-usaha",
};

function subjectSatisfiesPermissions(
  user: PermissionSubject,
  required: readonly PermissionCode[],
  requireAll = false
): boolean {
  if (user.isSuperAdmin || user.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return true;
  }
  return requireAll
    ? required.every((perm) => user.permissions.includes(perm))
    : required.some((perm) => user.permissions.includes(perm));
}

function subjectHasAnyPermission(
  user: PermissionSubject,
  required: readonly PermissionCode[]
): boolean {
  return subjectSatisfiesPermissions(user, required, false);
}

export function getVisibleNavigation(
  user: PermissionSubject
): VisibleNavSection[] {
  const sections: VisibleNavSection[] = [];

  for (const section of NAV_SECTIONS) {
    const visibleMenus: VisibleNavMenu[] = [];

    for (const menu of NAV_MENUS) {
      if (menu.section !== section.id) continue;
      if (!isFeatureActive(menu.featureId)) continue;

      if (!menu.submenus || menu.submenus.length === 0) {
        if (
          !menu.requiredPermissions ||
          subjectHasAnyPermission(user, menu.requiredPermissions)
        ) {
          visibleMenus.push({
            id: menu.id,
            featureId: menu.featureId,
            section: menu.section,
            label: menu.label,
            icon: menu.icon,
            href: menu.href,
            submenus: [],
          });
        }
        continue;
      }

      const visibleSubmenus = menu.submenus.filter(
        (sub) =>
          isFeatureActive(sub.featureId) &&
          subjectSatisfiesPermissions(
            user,
            sub.requiredPermissions,
            sub.requireAllPermissions
          )
      );

      if (visibleSubmenus.length > 0) {
        visibleMenus.push({
          id: menu.id,
          featureId: menu.featureId,
          section: menu.section,
          label: menu.label,
          icon: menu.icon,
          href: menu.href,
          submenus: visibleSubmenus,
        });
      }
    }

    if (visibleMenus.length > 0) {
      sections.push({
        id: section.id,
        label: section.label,
        shortLabel: section.shortLabel,
        menus: visibleMenus,
      });
    }
  }

  return sections;
}

export function getVisibleMobileBottomBarItems(
  user: PermissionSubject
): MobileBottomBarItem[] {
  return MOBILE_BOTTOM_BAR_ITEMS.filter((item) =>
    subjectHasAnyPermission(user, item.requiredPermissions)
  );
}

export function getVisibleQuickCreateActions(
  user: PermissionSubject
): QuickCreateAction[] {
  return QUICK_CREATE_ACTIONS.filter(
    (action) =>
      isFeatureActive(action.featureId) &&
      subjectHasAnyPermission(user, action.requiredPermissions)
  );
}

function normalizePathname(pathname: string): string {
  const clean = pathname.split("?")[0]?.split("#")[0] ?? "/";
  if (clean.length > 1 && clean.endsWith("/")) {
    return clean.slice(0, -1);
  }
  return clean || "/";
}

export function resolveLegacyRedirect(
  pathname: string,
  search = ""
): LegacyRedirectResult | null {
  const normalized = normalizePathname(pathname);
  const target = LEGACY_ROUTE_REDIRECTS[normalized];
  if (!target) return null;
  const query = search
    ? search.startsWith("?")
      ? search
      : `?${search}`
    : "";
  return {
    destination: `${target}${query}`,
    status: 308,
  };
}

export function findActiveNavigationMatch(
  pathname: string,
  sections: readonly VisibleNavSection[]
): {
  sectionId: NavSectionId | null;
  menuId: string | null;
  submenuId: string | null;
} {
  const normalized = normalizePathname(pathname);

  let bestMatch: {
    sectionId: NavSectionId;
    menuId: string;
    submenuId: string | null;
    score: number;
  } | null = null;

  for (const section of sections) {
    for (const menu of section.menus) {
      if (menu.submenus.length === 0 && menu.href) {
        if (normalized === menu.href) {
          return {
            sectionId: section.id,
            menuId: menu.id,
            submenuId: null,
          };
        }
        continue;
      }

      for (const sub of menu.submenus) {
        if (normalized === sub.href) {
          return {
            sectionId: section.id,
            menuId: menu.id,
            submenuId: sub.id,
          };
        }
        if (
          sub.href !== "/" &&
          normalized.startsWith(`${sub.href}/`) &&
          (!bestMatch || sub.href.length > bestMatch.score)
        ) {
          bestMatch = {
            sectionId: section.id,
            menuId: menu.id,
            submenuId: sub.id,
            score: sub.href.length,
          };
        }
      }
    }
  }

  if (bestMatch) {
    return {
      sectionId: bestMatch.sectionId,
      menuId: bestMatch.menuId,
      submenuId: bestMatch.submenuId,
    };
  }

  return { sectionId: null, menuId: null, submenuId: null };
}

export function resolveBreadcrumbs(
  pathname: string,
  entityLabel?: string | null
): BreadcrumbSegment[] {
  const normalized = normalizePathname(pathname);

  if (normalized === "/") {
    return [];
  }

  if (normalized === "/akun/profil") {
    return [
      { label: "Beranda", href: "/" },
      { label: "Akun" },
      { label: "Profil Saya" },
    ];
  }

  if (normalized === "/akun/pengaturan") {
    return [
      { label: "Beranda", href: "/" },
      { label: "Akun" },
      { label: "Pengaturan Akun" },
    ];
  }

  let matchedMenu: NavMenuDefinition | null = null;
  let matchedSubmenu: NavSubmenuDefinition | null = null;
  let bestScore = -1;

  for (const menu of NAV_MENUS) {
    if (!menu.submenus) continue;
    for (const sub of menu.submenus) {
      if (normalized === sub.href) {
        matchedMenu = menu;
        matchedSubmenu = sub;
        bestScore = Infinity;
        break;
      }
      if (
        sub.href !== "/" &&
        normalized.startsWith(`${sub.href}/`) &&
        sub.href.length > bestScore
      ) {
        matchedMenu = menu;
        matchedSubmenu = sub;
        bestScore = sub.href.length;
      }
    }
    if (bestScore === Infinity) break;
  }

  if (matchedMenu && matchedSubmenu) {
    const parentHref =
      matchedMenu.href ??
      matchedMenu.submenus?.find((s) => isFeatureActive(s.featureId))?.href ??
      matchedSubmenu.href;
    const trimmedEntity = entityLabel?.trim() || null;
    const crumbs: BreadcrumbSegment[] = [
      { label: "Beranda", href: "/" },
      { label: matchedMenu.label, href: parentHref },
      trimmedEntity
        ? { label: matchedSubmenu.label, href: matchedSubmenu.href }
        : { label: matchedSubmenu.label },
    ];
    if (trimmedEntity) {
      crumbs.push({ label: trimmedEntity });
    }
    return crumbs;
  }

  return [{ label: "Beranda", href: "/" }, { label: normalized }];
}

interface RoutePermissionRule {
  pattern: RegExp;
  requiredPermissions: readonly PermissionCode[];
  requireAllPermissions?: boolean;
}

const ROUTE_PERMISSION_RULES: readonly RoutePermissionRule[] = [
  { pattern: /^\/$/, requiredPermissions: ["beranda:view"] },
  { pattern: /^\/barang$/, requiredPermissions: ["barang:view"] },
  { pattern: /^\/barang\/kategori$/, requiredPermissions: ["kategori:manage"] },
  { pattern: /^\/barang\/merek$/, requiredPermissions: ["merek:manage"] },
  { pattern: /^\/barang\/satuan$/, requiredPermissions: ["satuan:manage"] },
  { pattern: /^\/inventaris\/sisa-stok$/, requiredPermissions: ["stok:view"] },
  {
    pattern: /^\/inventaris\/mutasi$/,
    requiredPermissions: [
      "mutasi_stok:view",
      "barang_masuk:view",
      "barang_keluar:view",
    ],
  },
  {
    pattern: /^\/inventaris\/penyesuaian$/,
    requiredPermissions: ["penyesuaian_stok:view"],
  },
  {
    pattern: /^\/inventaris\/penyesuaian\/[^/]+$/,
    requiredPermissions: ["penyesuaian_stok:view"],
  },
  {
    pattern: /^\/inventaris\/transfer$/,
    requiredPermissions: ["transfer_stok:view"],
  },
  {
    pattern: /^\/inventaris\/transfer\/buat$/,
    requiredPermissions: ["transfer_stok:create"],
  },
  {
    pattern: /^\/inventaris\/transfer\/[^/]+$/,
    requiredPermissions: ["transfer_stok:view"],
  },
  {
    pattern: /^\/inventaris\/opname$/,
    requiredPermissions: ["stok_opname:view"],
  },
  {
    pattern: /^\/inventaris\/opname\/[^/]+$/,
    requiredPermissions: ["stok_opname:view"],
  },
  {
    pattern: /^\/inventaris\/valuasi$/,
    requiredPermissions: ["valuasi_stok:view"],
  },
  {
    pattern: /^\/barang-masuk$/,
    requiredPermissions: ["barang_masuk:view"],
  },
  {
    pattern: /^\/barang-masuk\/catat$/,
    requiredPermissions: ["barang_masuk:create"],
  },
  {
    pattern: /^\/barang-masuk\/riwayat$/,
    requiredPermissions: ["barang_masuk:view"],
  },
  {
    pattern: /^\/barang-masuk\/[^/]+$/,
    requiredPermissions: ["barang_masuk:view"],
  },
  {
    pattern: /^\/barang-keluar$/,
    requiredPermissions: ["barang_keluar:view"],
  },
  {
    pattern: /^\/barang-keluar\/catat$/,
    requiredPermissions: ["barang_keluar:create"],
  },
  {
    pattern: /^\/barang-keluar\/riwayat$/,
    requiredPermissions: ["barang_keluar:view"],
  },
  {
    pattern: /^\/barang-keluar\/[^/]+$/,
    requiredPermissions: ["barang_keluar:view"],
  },
  {
    pattern: /^\/pembelian\/permintaan$/,
    requiredPermissions: ["permintaan_pembelian:view"],
  },
  {
    pattern: /^\/pembelian\/permintaan\/buat$/,
    requiredPermissions: ["permintaan_pembelian:create"],
  },
  {
    pattern: /^\/pembelian\/permintaan\/[^/]+$/,
    requiredPermissions: ["permintaan_pembelian:view"],
  },
  {
    pattern: /^\/pembelian\/pesanan$/,
    requiredPermissions: ["pesanan_pembelian:view"],
  },
  {
    pattern: /^\/pembelian\/pesanan\/buat$/,
    requiredPermissions: ["pesanan_pembelian:create"],
  },
  {
    pattern: /^\/pembelian\/pesanan\/[^/]+$/,
    requiredPermissions: ["pesanan_pembelian:view"],
  },
  {
    pattern: /^\/pembelian\/retur$/,
    requiredPermissions: ["retur_pembelian:view"],
  },
  {
    pattern: /^\/pembelian\/retur\/buat$/,
    requiredPermissions: ["retur_pembelian:create"],
  },
  {
    pattern: /^\/pembelian\/retur\/[^/]+$/,
    requiredPermissions: ["retur_pembelian:view"],
  },
  {
    pattern: /^\/pembelian\/riwayat$/,
    requiredPermissions: ["pesanan_pembelian:view", "retur_pembelian:view"],
  },
  { pattern: /^\/pemasok$/, requiredPermissions: ["pemasok:view"] },
  {
    pattern: /^\/pemasok\/kinerja$/,
    requiredPermissions: ["kinerja_pemasok:view"],
  },
  { pattern: /^\/pelanggan$/, requiredPermissions: ["pelanggan:view"] },
  { pattern: /^\/gudang$/, requiredPermissions: ["gudang:view"] },
  {
    pattern: /^\/gudang\/zona-lokasi$/,
    requiredPermissions: ["gudang:view", "lokasi_gudang:manage"],
  },
  { pattern: /^\/gudang\/kapasitas$/, requiredPermissions: ["gudang:view"] },
  {
    pattern: /^\/persetujuan(\/.*)?$/,
    requiredPermissions: ["persetujuan:view"],
  },
  {
    pattern: /^\/laporan\/(sisa-stok|mutasi-stok|stok-opname|gudang)$/,
    requiredPermissions: ["laporan_inventaris:view"],
  },
  {
    pattern: /^\/laporan\/valuasi-stok$/,
    requiredPermissions: ["laporan_valuasi:view", "valuasi_stok:view"],
    requireAllPermissions: true,
  },
  {
    pattern: /^\/laporan\/(pembelian|pemasok)$/,
    requiredPermissions: ["laporan_pembelian:view"],
  },
  {
    pattern: /^\/laporan\/(penjualan|pelanggan)$/,
    requiredPermissions: ["laporan_penjualan:view"],
  },
  {
    pattern: /^\/notifikasi$/,
    requiredPermissions: ["beranda:view"],
  },
  { pattern: /^\/pengguna$/, requiredPermissions: ["pengguna:view"] },
  { pattern: /^\/pengguna\/tambah$/, requiredPermissions: ["pengguna:create"] },
  {
    pattern: /^\/pengguna\/aktivitas$/,
    requiredPermissions: ["aktivitas_pengguna:view"],
  },
  {
    pattern: /^\/pengguna\/[^/]+$/,
    requiredPermissions: ["pengguna:view", "pengguna:edit"],
  },
  {
    pattern: /^\/peran$/,
    requiredPermissions: ["peran:view", "peran:manage"],
  },
  { pattern: /^\/peran\/buat$/, requiredPermissions: ["peran:manage"] },
  {
    pattern: /^\/peran\/hak-akses$/,
    requiredPermissions: ["peran:view", "peran:manage"],
  },
  {
    pattern: /^\/peran\/[^/]+$/,
    requiredPermissions: ["peran:view", "peran:manage"],
  },
  {
    pattern: /^\/log-aktivitas(\/.*)?$/,
    requiredPermissions: ["log_aktivitas:view"],
  },
  {
    pattern: /^\/pengaturan\/cadangan$/,
    requiredPermissions: ["cadangan:manage"],
  },
  {
    pattern: /^\/pengaturan(\/.*)?$/,
    requiredPermissions: ["pengaturan:view"],
  },
];

export function getRequiredPermissionsForRoute(
  pathname: string
): readonly PermissionCode[] | null {
  const normalized = normalizePathname(pathname);
  for (const rule of ROUTE_PERMISSION_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.requiredPermissions;
    }
  }
  return null;
}

export function canAccessRoute(
  user: PermissionSubject,
  pathname: string
): boolean {
  const normalized = normalizePathname(pathname);
  if (normalized.startsWith("/akun/")) {
    return true;
  }
  for (const rule of ROUTE_PERMISSION_RULES) {
    if (rule.pattern.test(normalized)) {
      return subjectSatisfiesPermissions(
        user,
        rule.requiredPermissions,
        rule.requireAllPermissions
      );
    }
  }
  return true;
}
