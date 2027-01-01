export const AUDIT_STREAMS = [
  "USER_ACTIVITY",
  "INVENTORY_CHANGE",
  "OPERATIONAL_DOCUMENT",
  "SYSTEM",
] as const;

export type AuditStream = (typeof AUDIT_STREAMS)[number];

export type AuditStreamSlug = "pengguna" | "inventaris" | "dokumen" | "sistem";

export interface AuditStreamMeta {
  stream: AuditStream;
  slug: AuditStreamSlug;
  href: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const AUDIT_STREAM_TABS: readonly AuditStreamMeta[] = [
  {
    stream: "USER_ACTIVITY",
    slug: "pengguna",
    href: "/log-aktivitas/pengguna",
    label: "Aktivitas Pengguna",
    shortLabel: "Pengguna",
    description:
      "Catatan masuk/keluar akun, manajemen pengguna, perubahan Peran & Hak Akses, serta keamanan akun.",
  },
  {
    stream: "INVENTORY_CHANGE",
    slug: "inventaris",
    href: "/log-aktivitas/inventaris",
    label: "Log Perubahan Inventaris",
    shortLabel: "Inventaris",
    description:
      "Catatan Mutasi Stok, VOID, Stok Opname, Revaluasi Biaya, serta perubahan master data Barang, Kategori, Merek, Satuan, dan Gudang.",
  },
  {
    stream: "OPERATIONAL_DOCUMENT",
    slug: "dokumen",
    href: "/log-aktivitas/dokumen",
    label: "Log Dokumen Operasional",
    shortLabel: "Dokumen",
    description:
      "Catatan siklus hidup seluruh dokumen bernomor (INB, OUT, ADJ, TRF, OPN, PR, PO, RET) dan Persetujuan.",
  },
  {
    stream: "SYSTEM",
    slug: "sistem",
    href: "/log-aktivitas/sistem",
    label: "Log Sistem",
    shortLabel: "Sistem",
    description:
      "Catatan perubahan Pengaturan (nilai sebelum/sesudah tanpa rahasia), cadangan/pemulihan, CLI pemulihan, dan inisialisasi sistem.",
  },
] as const;

export const AUDIT_STREAM_BY_SLUG: Record<AuditStreamSlug, AuditStream> = {
  pengguna: "USER_ACTIVITY",
  inventaris: "INVENTORY_CHANGE",
  dokumen: "OPERATIONAL_DOCUMENT",
  sistem: "SYSTEM",
};

export const AUDIT_STREAM_LABELS: Record<AuditStream, string> = {
  USER_ACTIVITY: "Aktivitas Pengguna",
  INVENTORY_CHANGE: "Log Perubahan Inventaris",
  OPERATIONAL_DOCUMENT: "Log Dokumen Operasional",
  SYSTEM: "Log Sistem",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: "Masuk Berhasil",
  LOGIN_FAILED: "Masuk Gagal",
  LOGOUT: "Keluar",
  USER_CREATE: "Buat Pengguna",
  USER_UPDATE: "Perbarui Pengguna",
  USER_DEACTIVATE: "Nonaktifkan Pengguna",
  USER_REACTIVATE: "Aktifkan Pengguna",
  USER_UNLOCK: "Buka Kunci Pengguna",
  PASSWORD_RESET: "Reset Kata Sandi",
  PASSWORD_CHANGE: "Ganti Kata Sandi",
  SESSION_REVOKE_ALL: "Paksa Keluar Semua Sesi",
  ROLE_CREATE: "Buat Peran",
  ROLE_UPDATE: "Perbarui Peran",
  ROLE_DELETE: "Hapus Peran",
  ROLE_PERMISSIONS_UPDATE: "Perbarui Hak Akses",
  ROLE_RESET_DEFAULTS: "Reset Peran Bawaan",
  STOK_OPNAME: "Finalisasi Stok Opname",
  MUTASI_VOID: "Void Mutasi Stok",
  VALUASI_REVALUASI: "Revaluasi Biaya",
  BARANG_CREATE: "Tambah Barang",
  BARANG_UPDATE: "Perbarui Barang",
  BARANG_ARCHIVE: "Arsipkan Barang",
  BARANG_RESTORE: "Pulihkan Barang",
  BARANG_DELETE: "Hapus Barang",
  KATEGORI_CREATE: "Tambah Kategori",
  KATEGORI_UPDATE: "Perbarui Kategori",
  KATEGORI_DELETE: "Hapus Kategori",
  MEREK_CREATE: "Tambah Merek",
  MEREK_UPDATE: "Perbarui Merek",
  MEREK_DELETE: "Hapus Merek",
  SATUAN_CREATE: "Tambah Satuan",
  SATUAN_UPDATE: "Perbarui Satuan",
  SATUAN_DELETE: "Hapus Satuan",
  GUDANG_CREATE: "Tambah Gudang",
  GUDANG_UPDATE: "Perbarui Gudang",
  GUDANG_ARCHIVE: "Arsipkan Gudang",
  GUDANG_RESTORE: "Pulihkan Gudang",
  GUDANG_DELETE: "Hapus Gudang",
  ZONA_GUDANG_CREATE: "Tambah Zona Gudang",
  ZONA_GUDANG_UPDATE: "Perbarui Zona Gudang",
  ZONA_GUDANG_DELETE: "Hapus Zona Gudang",
  LOKASI_GUDANG_CREATE: "Tambah Lokasi Gudang",
  LOKASI_GUDANG_UPDATE: "Perbarui Lokasi Gudang",
  LOKASI_GUDANG_DELETE: "Hapus Lokasi Gudang",
  PENYESUAIAN_CREATE: "Buat Penyesuaian Stok",
  PENYESUAIAN_SUBMIT: "Ajukan Penyesuaian Stok",
  PENYESUAIAN_POST: "Posting Penyesuaian Stok",
  PENYESUAIAN_CANCEL: "Batalkan Penyesuaian Stok",
  PENYESUAIAN_VOID: "Void Penyesuaian Stok",
  TRANSFER_CREATE: "Buat Transfer Stok",
  TRANSFER_UPDATE: "Perbarui Transfer Stok",
  TRANSFER_DISPATCH: "Kirim Transfer Stok",
  TRANSFER_RECEIVE: "Terima Transfer Stok",
  TRANSFER_WITHDRAW: "Tarik Transfer Stok",
  TRANSFER_CANCEL: "Batalkan Transfer Stok",
  TRANSFER_VOID: "Void Transfer Stok",
  OPNAME_CREATE: "Buat Stok Opname",
  OPNAME_SUBMIT: "Ajukan Stok Opname",
  OPNAME_FINALIZE: "Selesaikan Stok Opname",
  OPNAME_WITHDRAW: "Tarik Stok Opname",
  OPNAME_CANCEL: "Batalkan Stok Opname",
  OPNAME_VOID: "Void Stok Opname",
  BARANG_MASUK_CREATE: "Buat Barang Masuk",
  BARANG_MASUK_POST: "Posting Barang Masuk",
  BARANG_MASUK_CANCEL: "Batalkan Barang Masuk",
  BARANG_MASUK_VOID: "Void Barang Masuk",
  BARANG_KELUAR_CREATE: "Buat Barang Keluar",
  BARANG_KELUAR_SUBMIT: "Ajukan Barang Keluar",
  BARANG_KELUAR_POST: "Posting Barang Keluar",
  BARANG_KELUAR_CANCEL: "Batalkan Barang Keluar",
  BARANG_KELUAR_VOID: "Void Barang Keluar",
  PERSETUJUAN_APPROVE: "Setujui Dokumen",
  PERSETUJUAN_REJECT: "Tolak Dokumen",
  PERSETUJUAN_WITHDRAW: "Tarik Persetujuan",
  PR_CREATE: "Buat Permintaan Pembelian",
  PR_UPDATE: "Perbarui Permintaan Pembelian",
  PR_SUBMIT: "Ajukan Permintaan Pembelian",
  PR_APPROVE_DIRECT: "Setujui Langsung PR",
  PR_WITHDRAW: "Tarik Permintaan Pembelian",
  PR_CANCEL: "Batalkan Permintaan Pembelian",
  PO_CREATE: "Buat Pesanan Pembelian",
  PO_UPDATE: "Perbarui Pesanan Pembelian",
  PO_SUBMIT: "Ajukan Pesanan Pembelian",
  PO_ISSUE_DIRECT: "Terbitkan Langsung PO",
  PO_WITHDRAW: "Tarik Pesanan Pembelian",
  PO_CANCEL: "Batalkan Pesanan Pembelian",
  PO_SHORT_CLOSE: "Tutup Sebagian PO",
  RETUR_PEMBELIAN_CREATE: "Buat Retur Pembelian",
  RETUR_PEMBELIAN_POST: "Posting Retur Pembelian",
  RETUR_PEMBELIAN_CANCEL: "Batalkan Retur Pembelian",
  RETUR_PEMBELIAN_VOID: "Void Retur Pembelian",
  SETTINGS_UPDATE: "Perbarui Pengaturan",
  BACKUP_DOWNLOAD: "Unduh Cadangan",
  BACKUP_RESTORE: "Pulihkan Cadangan",
  SYSTEM_INIT: "Inisialisasi Sistem",
  SYSTEM_MIGRATION: "Migrasi Sistem",
};

export function parseAuditStreamParam(raw: string | null | undefined): AuditStream | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if ((AUDIT_STREAMS as readonly string[]).includes(upper)) {
    return upper as AuditStream;
  }
  const lower = trimmed.toLowerCase() as AuditStreamSlug;
  if (lower in AUDIT_STREAM_BY_SLUG) {
    return AUDIT_STREAM_BY_SLUG[lower];
  }
  return null;
}

export interface ActivityLogItem {
  id: number;
  stream: AuditStream;
  actorUserId: number | null;
  actorUsername: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  documentNumber: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  targetUserId: number | null;
  targetUsername: string | null;
  details: string | null;
  createdAt: string;
}
