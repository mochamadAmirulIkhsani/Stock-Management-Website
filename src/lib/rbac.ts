export const SYSTEM_ROLE_SLUGS = {
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
  WAREHOUSE_MANAGER: "warehouse_manager",
  WAREHOUSE_STAFF: "warehouse_staff",
  PURCHASING_STAFF: "purchasing_staff",
  VIEWER: "viewer",
} as const;

export type SystemRoleSlug =
  (typeof SYSTEM_ROLE_SLUGS)[keyof typeof SYSTEM_ROLE_SLUGS];

export interface SystemRoleDefinition {
  slug: SystemRoleSlug;
  name: string;
  description: string;
}

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    slug: SYSTEM_ROLE_SLUGS.SUPER_ADMIN,
    name: "Super Admin",
    description:
      "Akses penuh ke seluruh modul, manajemen pengguna, peran, log aktivitas, dan pengaturan sistem.",
  },
  {
    slug: SYSTEM_ROLE_SLUGS.ADMIN,
    name: "Admin",
    description:
      "Akses penuh ke seluruh operasional inventaris, master data, pembelian, persetujuan, dan laporan.",
  },
  {
    slug: SYSTEM_ROLE_SLUGS.WAREHOUSE_MANAGER,
    name: "Manajer Gudang",
    description:
      "Mengelola operasional gudang, mutasi stok, finalisasi stok opname, persetujuan inventaris, dan laporan inventaris.",
  },
  {
    slug: SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF,
    name: "Staf Gudang",
    description:
      "Mencatat barang masuk/keluar, transfer stok, dan hitung fisik stok opname.",
  },
  {
    slug: SYSTEM_ROLE_SLUGS.PURCHASING_STAFF,
    name: "Staf Pembelian",
    description:
      "Mengelola permintaan pembelian, pesanan pembelian, retur pembelian, pemasok, dan laporan pembelian.",
  },
  {
    slug: SYSTEM_ROLE_SLUGS.VIEWER,
    name: "Pemantau",
    description:
      "Akses baca untuk memantau beranda, barang, sisa stok, valuasi stok, dan laporan.",
  },
] as const;

export const PERMISSION_CATALOG = [
  // 1. Beranda
  {
    code: "beranda:view",
    module: "Beranda",
    description: "Melihat halaman beranda dan ringkasan metrik stok",
  },

  // 2. Barang
  {
    code: "barang:view",
    module: "Barang",
    description: "Melihat daftar dan detail barang",
  },
  {
    code: "barang:create",
    module: "Barang",
    description: "Menambah barang baru",
  },
  {
    code: "barang:edit",
    module: "Barang",
    description: "Mengubah data dan mengarsipkan barang",
  },
  {
    code: "barang:delete",
    module: "Barang",
    description: "Menghapus barang yang belum memiliki mutasi stok",
  },
  {
    code: "kategori:manage",
    module: "Barang",
    description: "Mengelola master kategori barang",
  },
  {
    code: "merek:manage",
    module: "Barang",
    description: "Mengelola master merek barang",
  },
  {
    code: "satuan:manage",
    module: "Barang",
    description: "Mengelola master satuan barang",
  },

  // 3. Inventaris
  {
    code: "stok:view",
    module: "Inventaris",
    description: "Melihat sisa stok barang",
  },
  {
    code: "mutasi_stok:view",
    module: "Inventaris",
    description: "Melihat riwayat mutasi stok",
  },
  {
    code: "mutasi_stok:void",
    module: "Inventaris",
    description: "Membatalkan (VOID) entri mutasi stok",
  },
  {
    code: "penyesuaian_stok:view",
    module: "Inventaris",
    description: "Melihat dokumen penyesuaian stok",
  },
  {
    code: "penyesuaian_stok:create",
    module: "Inventaris",
    description: "Membuat dokumen penyesuaian stok",
  },
  {
    code: "transfer_stok:view",
    module: "Inventaris",
    description: "Melihat dokumen transfer stok antar gudang",
  },
  {
    code: "transfer_stok:create",
    module: "Inventaris",
    description: "Membuat dokumen transfer stok",
  },
  {
    code: "transfer_stok:receive",
    module: "Inventaris",
    description: "Menerima pengiriman transfer stok",
  },
  {
    code: "stok_opname:view",
    module: "Inventaris",
    description: "Melihat sesi stok opname",
  },
  {
    code: "stok_opname:create",
    module: "Inventaris",
    description: "Membuat dan mencatat hitung fisik stok opname",
  },
  {
    code: "stok_opname:finalize",
    module: "Inventaris",
    description: "Memfinalisasi stok opname dan memposting mutasi OPNAME",
  },
  {
    code: "valuasi_stok:view",
    module: "Inventaris",
    description: "Melihat valuasi stok dan biaya rata-rata satuan",
  },
  {
    code: "valuasi_stok:manage",
    module: "Inventaris",
    description: "Melakukan revaluasi biaya dan penyesuaian nilai satuan",
  },

  // 4. Barang Masuk
  {
    code: "barang_masuk:view",
    module: "Barang Masuk",
    description: "Melihat transaksi barang masuk",
  },
  {
    code: "barang_masuk:create",
    module: "Barang Masuk",
    description: "Mencatat barang masuk",
  },
  {
    code: "barang_masuk:edit",
    module: "Barang Masuk",
    description: "Mengubah draf barang masuk",
  },
  {
    code: "barang_masuk:cancel",
    module: "Barang Masuk",
    description: "Membatalkan dokumen barang masuk",
  },

  // 5. Barang Keluar
  {
    code: "barang_keluar:view",
    module: "Barang Keluar",
    description: "Melihat transaksi barang keluar",
  },
  {
    code: "barang_keluar:create",
    module: "Barang Keluar",
    description: "Mencatat barang keluar",
  },
  {
    code: "barang_keluar:edit",
    module: "Barang Keluar",
    description: "Mengubah draf barang keluar",
  },
  {
    code: "barang_keluar:cancel",
    module: "Barang Keluar",
    description: "Membatalkan dokumen barang keluar",
  },

  // 6. Pembelian
  {
    code: "permintaan_pembelian:view",
    module: "Pembelian",
    description: "Melihat permintaan pembelian",
  },
  {
    code: "permintaan_pembelian:create",
    module: "Pembelian",
    description: "Membuat permintaan pembelian",
  },
  {
    code: "permintaan_pembelian:edit",
    module: "Pembelian",
    description: "Mengubah permintaan pembelian",
  },
  {
    code: "pesanan_pembelian:view",
    module: "Pembelian",
    description: "Melihat pesanan pembelian",
  },
  {
    code: "pesanan_pembelian:create",
    module: "Pembelian",
    description: "Membuat pesanan pembelian",
  },
  {
    code: "pesanan_pembelian:edit",
    module: "Pembelian",
    description: "Mengubah pesanan pembelian",
  },
  {
    code: "pesanan_pembelian:cancel",
    module: "Pembelian",
    description: "Membatalkan pesanan pembelian",
  },
  {
    code: "retur_pembelian:view",
    module: "Pembelian",
    description: "Melihat retur pembelian",
  },
  {
    code: "retur_pembelian:create",
    module: "Pembelian",
    description: "Membuat retur pembelian",
  },

  // 7. Pemasok
  {
    code: "pemasok:view",
    module: "Pemasok",
    description: "Melihat daftar pemasok",
  },
  {
    code: "pemasok:create",
    module: "Pemasok",
    description: "Menambah pemasok baru",
  },
  {
    code: "pemasok:edit",
    module: "Pemasok",
    description: "Mengubah data pemasok",
  },
  {
    code: "pemasok:delete",
    module: "Pemasok",
    description: "Menghapus atau mengarsipkan pemasok",
  },
  {
    code: "kinerja_pemasok:view",
    module: "Pemasok",
    description: "Melihat kinerja pemasok",
  },

  // 8. Pelanggan
  {
    code: "pelanggan:view",
    module: "Pelanggan",
    description: "Melihat daftar pelanggan",
  },
  {
    code: "pelanggan:create",
    module: "Pelanggan",
    description: "Menambah pelanggan baru",
  },
  {
    code: "pelanggan:edit",
    module: "Pelanggan",
    description: "Mengubah data pelanggan",
  },
  {
    code: "pelanggan:delete",
    module: "Pelanggan",
    description: "Menghapus atau mengarsipkan pelanggan",
  },

  // 9. Gudang
  {
    code: "gudang:view",
    module: "Gudang",
    description: "Melihat daftar gudang",
  },
  {
    code: "gudang:manage",
    module: "Gudang",
    description: "Menambah, mengubah, dan mengarsipkan gudang",
  },
  {
    code: "lokasi_gudang:manage",
    module: "Gudang",
    description: "Mengelola zona gudang dan lokasi gudang",
  },

  // 10. Persetujuan
  {
    code: "persetujuan:view",
    module: "Persetujuan",
    description: "Melihat daftar permintaan persetujuan",
  },
  {
    code: "persetujuan_inventaris:approve",
    module: "Persetujuan",
    description: "Menyetujui atau menolak dokumen persetujuan inventaris",
  },
  {
    code: "persetujuan_pembelian:approve",
    module: "Persetujuan",
    description: "Menyetujui atau menolak dokumen persetujuan pembelian",
  },

  // 11. Laporan & Analitik
  {
    code: "laporan_inventaris:view",
    module: "Laporan & Analitik",
    description: "Melihat laporan inventaris dan mutasi stok",
  },
  {
    code: "laporan_valuasi:view",
    module: "Laporan & Analitik",
    description: "Melihat laporan valuasi stok",
  },
  {
    code: "laporan_pembelian:view",
    module: "Laporan & Analitik",
    description: "Melihat laporan pembelian dan pemasok",
  },
  {
    code: "laporan_penjualan:view",
    module: "Laporan & Analitik",
    description: "Melihat laporan barang keluar dan pelanggan",
  },
  {
    code: "laporan:export",
    module: "Laporan & Analitik",
    description: "Mengekspor laporan ke CSV, Excel, dan PDF",
  },

  // 12. Manajemen Pengguna
  {
    code: "pengguna:view",
    module: "Manajemen Pengguna",
    description: "Melihat daftar akun pengguna",
  },
  {
    code: "pengguna:create",
    module: "Manajemen Pengguna",
    description: "Membuat akun pengguna baru",
  },
  {
    code: "pengguna:edit",
    module: "Manajemen Pengguna",
    description: "Mengubah pengguna, menonaktifkan akun, dan reset kata sandi",
  },
  {
    code: "aktivitas_pengguna:view",
    module: "Manajemen Pengguna",
    description: "Melihat ringkasan aktivitas per akun pengguna",
  },

  // 13. Peran & Hak Akses
  {
    code: "peran:view",
    module: "Peran & Hak Akses",
    description: "Melihat daftar peran dan matriks hak akses",
  },
  {
    code: "peran:manage",
    module: "Peran & Hak Akses",
    description: "Membuat, mengubah, mereset, dan menghapus peran",
  },

  // 14. Log Aktivitas
  {
    code: "log_aktivitas:view",
    module: "Log Aktivitas",
    description: "Melihat log aktivitas sistem dan pengguna",
  },

  // 15. Pengaturan
  {
    code: "pengaturan:view",
    module: "Pengaturan",
    description: "Melihat pengaturan umum, profil usaha, dan keamanan",
  },
  {
    code: "pengaturan:manage",
    module: "Pengaturan",
    description: "Mengubah pengaturan umum, profil usaha, dan keamanan",
  },
  {
    code: "cadangan:manage",
    module: "Pengaturan",
    description: "Mengunduh dan mengelola cadangan database",
  },
] as const;

export type PermissionCode = (typeof PERMISSION_CATALOG)[number]["code"];

export const ALL_PERMISSION_CODES: readonly PermissionCode[] =
  PERMISSION_CATALOG.map((p) => p.code);

export const DEFAULT_ROLE_PERMISSIONS: Record<
  SystemRoleSlug,
  readonly PermissionCode[]
> = {
  [SYSTEM_ROLE_SLUGS.SUPER_ADMIN]: ALL_PERMISSION_CODES,
  [SYSTEM_ROLE_SLUGS.ADMIN]: [
    "beranda:view",
    "barang:view",
    "barang:create",
    "barang:edit",
    "barang:delete",
    "kategori:manage",
    "merek:manage",
    "satuan:manage",
    "stok:view",
    "mutasi_stok:view",
    "mutasi_stok:void",
    "penyesuaian_stok:view",
    "penyesuaian_stok:create",
    "transfer_stok:view",
    "transfer_stok:create",
    "transfer_stok:receive",
    "stok_opname:view",
    "stok_opname:create",
    "stok_opname:finalize",
    "valuasi_stok:view",
    "valuasi_stok:manage",
    "barang_masuk:view",
    "barang_masuk:create",
    "barang_masuk:edit",
    "barang_masuk:cancel",
    "barang_keluar:view",
    "barang_keluar:create",
    "barang_keluar:edit",
    "barang_keluar:cancel",
    "permintaan_pembelian:view",
    "permintaan_pembelian:create",
    "permintaan_pembelian:edit",
    "pesanan_pembelian:view",
    "pesanan_pembelian:create",
    "pesanan_pembelian:edit",
    "pesanan_pembelian:cancel",
    "retur_pembelian:view",
    "retur_pembelian:create",
    "pemasok:view",
    "pemasok:create",
    "pemasok:edit",
    "pemasok:delete",
    "kinerja_pemasok:view",
    "pelanggan:view",
    "pelanggan:create",
    "pelanggan:edit",
    "pelanggan:delete",
    "gudang:view",
    "gudang:manage",
    "lokasi_gudang:manage",
    "persetujuan:view",
    "persetujuan_inventaris:approve",
    "persetujuan_pembelian:approve",
    "laporan_inventaris:view",
    "laporan_valuasi:view",
    "laporan_pembelian:view",
    "laporan_penjualan:view",
    "laporan:export",
  ],
  [SYSTEM_ROLE_SLUGS.WAREHOUSE_MANAGER]: [
    "beranda:view",
    "barang:view",
    "stok:view",
    "mutasi_stok:view",
    "penyesuaian_stok:view",
    "penyesuaian_stok:create",
    "transfer_stok:view",
    "transfer_stok:create",
    "transfer_stok:receive",
    "stok_opname:view",
    "stok_opname:create",
    "stok_opname:finalize",
    "barang_masuk:view",
    "barang_masuk:create",
    "barang_masuk:edit",
    "barang_masuk:cancel",
    "barang_keluar:view",
    "barang_keluar:create",
    "barang_keluar:edit",
    "barang_keluar:cancel",
    "gudang:view",
    "lokasi_gudang:manage",
    "persetujuan:view",
    "persetujuan_inventaris:approve",
    "laporan_inventaris:view",
    "laporan:export",
  ],
  [SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF]: [
    "beranda:view",
    "barang:view",
    "stok:view",
    "transfer_stok:view",
    "transfer_stok:create",
    "transfer_stok:receive",
    "stok_opname:view",
    "stok_opname:create",
    "barang_masuk:view",
    "barang_masuk:create",
    "barang_keluar:view",
    "barang_keluar:create",
  ],
  [SYSTEM_ROLE_SLUGS.PURCHASING_STAFF]: [
    "beranda:view",
    "barang:view",
    "barang_masuk:view",
    "barang_masuk:create",
    "permintaan_pembelian:view",
    "permintaan_pembelian:create",
    "permintaan_pembelian:edit",
    "pesanan_pembelian:view",
    "pesanan_pembelian:create",
    "pesanan_pembelian:edit",
    "pesanan_pembelian:cancel",
    "retur_pembelian:view",
    "retur_pembelian:create",
    "pemasok:view",
    "pemasok:create",
    "pemasok:edit",
    "pemasok:delete",
    "kinerja_pemasok:view",
    "laporan_pembelian:view",
    "laporan:export",
  ],
  [SYSTEM_ROLE_SLUGS.VIEWER]: [
    "beranda:view",
    "barang:view",
    "stok:view",
    "valuasi_stok:view",
    "laporan_inventaris:view",
    "laporan_valuasi:view",
    "laporan_pembelian:view",
    "laporan_penjualan:view",
    "laporan:export",
  ],
};
