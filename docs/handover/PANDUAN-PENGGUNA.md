# Panduan Pengguna — Website Manajemen Stok

Panduan penggunaan sehari-hari aplikasi manajemen stok untuk seluruh 16 modul operasional, manajemen, dan administrasi sistem.

## 1. Masuk ke Aplikasi & 6 **Peran** Sistem (RBAC)

Masuk melalui `/login` menggunakan **Username / Email** dan **Kata Sandi**. Akses menu dan aksi diatur secara granular oleh **Hak Akses** yang diberikan melalui **Peran** (termasuk **Peran** kustom yang dibuat oleh `Super Admin`):

1. **Super Admin**: Akses penuh ke seluruh 16 modul, termasuk **Manajemen Pengguna**, **Peran & Hak Akses**, **Log Aktivitas**, **Pengaturan**, dan **Cadangan & Pemulihan**.
2. **Admin**: Akses penuh operasional inventaris, data master, pembelian, **Persetujuan**, dan seluruh 9 modul **Laporan & Analitik** (tanpa menu Administrasi Sistem).
3. **Manajer Gudang**: Mengelola **Gudang**, **Zona Gudang**, **Lokasi Gudang**, **Barang Masuk**, **Barang Keluar**, **Penyesuaian Stok**, **Transfer Stok**, **Stok Opname**, **Persetujuan** inventaris, dan laporan inventaris.
4. **Staf Gudang**: Mencatat **Barang Masuk**, **Barang Keluar**, **Transfer Stok**, dan hitung fisik **Stok Opname** (mobile-first + pemindaian barcode).
5. **Staf Pembelian**: Mengelola **Permintaan Pembelian**, **Pesanan Pembelian**, **Retur Pembelian**, **Pemasok**, **Kinerja Pemasok**, serta laporan pembelian dan pemasok.
6. **Pemantau**: Akses baca untuk memantau **Beranda**, **Barang**, **Sisa Stok**, **Valuasi Stok**, dan 9 modul **Laporan & Analitik**.

## 2. Navigasi 16 Modul

### Seksi 1 — Menu Utama
1. **Beranda (`/`)**: Ringkasan KPI multi-**Gudang** (filter semua atau per **Gudang**), 2 grafik SVG interaktif (tren **Mutasi Stok** 14 hari & distribusi **Sisa Stok** / **Valuasi Stok** per **Gudang**), serta daftar peringatan stok menipis. Field nilai Rupiah otomatis disembunyikan untuk akun tanpa **Hak Akses** `valuasi_stok:view`.
2. **Barang (`/barang`)**: Kelola data master **Barang** (Kode SKU unik, barcode, foto, **Stok Minimum**, harga beli default, harga jual opsional), **Kategori** (`/barang/kategori`), **Merek** (`/barang/merek`), dan **Satuan** (`/barang/satuan`). **Barang** yang sudah pernah memiliki **Mutasi Stok** diarsipkan agar riwayat buku besar tetap utuh.
3. **Inventaris (`/inventaris/*`)**:
   - **Ringkasan Sisa Stok (`/inventaris/sisa-stok`)**: Pantau **Sisa Stok** per **Gudang** dan agregat global.
   - **Mutasi Stok (`/inventaris/mutasi`)**: Buku besar (*ledger*) append-only (`MASUK`, `KELUAR`, `OPNAME`, `PENYESUAIAN`, `TRANSFER_KELUAR`, `TRANSFER_MASUK`, `REVALUASI`, `RETUR_PEMBELIAN`, `VOID`). Kesalahan input hanya dibatalkan lewat `VOID` dengan alasan wajib.
   - **Penyesuaian Stok (`/inventaris/penyesuaian`)**: Koreksi stok bernomor (`ADJ-...`) berbasis alasan operasional; dapat melalui **Persetujuan** sesuai pengaturan.
   - **Transfer Stok (`/inventaris/transfer`)**: Pemindahan **Barang** antar **Gudang** (`TRF-...`) dengan alur kirim (`TRANSFER_KELUAR`) dan terima (`TRANSFER_MASUK`).
   - **Stok Opname (`/inventaris/opname`)**: Hitung fisik berkala (`OPN-...`) per **Gudang** (dukungan pindai barcode) yang memposting selisih sebagai `OPNAME`.
   - **Valuasi Stok (`/inventaris/valuasi`)**: Perhitungan **Biaya Rata-Rata Satuan** (*Moving Weighted Average* / MWA) otomatis pada setiap penerimaan berbiaya dan fitur **Revaluasi Biaya** (`REVALUASI`) yang mencatat penyesuaian nilai tanpa mengubah **Sisa Stok**.
4. **Barang Masuk (`/barang-masuk`)**: Dokumen penerimaan `INB-...` baik langsung maupun terhubung ke **Pesanan Pembelian** (mendukung penerimaan parsial dan pembaruan MWA otomatis).
5. **Barang Keluar (`/barang-keluar`)**: Dokumen pengeluaran `OUT-...` dengan pencegahan stok minus otomatis, dukungan **Pelanggan**, serta opsi **Persetujuan** berdasarkan ambang nilai.
6. **Pembelian (`/pembelian/*`)**: Siklus lengkap **Permintaan Pembelian** (`PR-...`), konversi ke **Pesanan Pembelian** (`PO-...`), **Retur Pembelian** (`RET-...`) berbasis penerimaan, dan **Riwayat Pembelian** (`/pembelian/riwayat`).
7. **Pemasok (`/pemasok`)**: Data master **Pemasok** dan metrik ketepatan pengiriman pada **Kinerja Pemasok** (`/pemasok/kinerja`).
8. **Pelanggan (`/pelanggan`)**: Data master **Pelanggan** untuk referensi **Barang Keluar** dan laporan.
9. **Gudang (`/gudang`)**: Daftar **Gudang**, pengelolaan **Zona Gudang** & **Lokasi Gudang** (`/gudang/zona-lokasi`), serta ringkasan **Kapasitas Gudang** (`/gudang/kapasitas`).

### Seksi 2 — Manajemen
10. **Persetujuan (`/persetujuan/*`)**: Antrean tinjauan satu tingkat (Menunggu, Disetujui, Ditolak, Riwayat) dengan aturan *maker-checker* untuk **Permintaan Pembelian**, **Pesanan Pembelian**, **Penyesuaian Stok**, **Stok Opname**, **Transfer Stok**, dan **Barang Keluar**.
11. **Laporan & Analitik (`/laporan/*`)**: 9 laporan siap ekspor (CSV UTF-8 BOM, Excel `.xlsx`, dan PDF berlogo usaha):
    - **Laporan Sisa Stok** (`/laporan/sisa-stok`)
    - **Laporan Mutasi Stok** (`/laporan/mutasi-stok`)
    - **Laporan Valuasi Stok** (`/laporan/valuasi-stok`, mendukung *As-of Date* historis)
    - **Laporan Stok Opname** (`/laporan/stok-opname`)
    - **Laporan Pembelian** (`/laporan/pembelian`)
    - **Laporan Penjualan** (`/laporan/penjualan`, berbasis **Barang Keluar** bernilai jual)
    - **Laporan Pemasok** (`/laporan/pemasok`)
    - **Laporan Pelanggan** (`/laporan/pelanggan`)
    - **Laporan Gudang** (`/laporan/gudang`)
12. **Notifikasi (`/notifikasi`)**: Lonceng notifikasi in-app (polling 30 detik) untuk 4 kelompok pemicu: stok menipis/habis, **Persetujuan**, operasional (transfer/PO terlambat), dan keamanan. Preferensi pribadi diatur di **Pengaturan Akun (`/akun/pengaturan`)** (notifikasi **Persetujuan** bersifat wajib bagi penyetuju).

### Seksi 3 — Administrasi Sistem (`Super Admin`)
13. **Manajemen Pengguna (`/pengguna`)**: Kelola akun pengguna, reset kata sandi, aktivasi/nonaktivasi, buka kunci login, dan pantau aktivitas per akun.
14. **Peran & Hak Akses (`/peran`)**: Kelola 6 **Peran** bawaan maupun **Peran** kustom beserta matriks **Hak Akses**.
15. **Log Aktivitas (`/log-aktivitas/*`)**: 4 aliran log append-only dengan filter & ekspor CSV/XLSX:
    - **Aktivitas Pengguna** (`/log-aktivitas/pengguna`)
    - **Log Perubahan Inventaris** (`/log-aktivitas/inventaris`)
    - **Log Dokumen Operasional** (`/log-aktivitas/dokumen`)
    - **Log Sistem** (`/log-aktivitas/sistem`)
16. **Pengaturan (`/pengaturan/*`)**: Tab **Umum**, **Profil Usaha**, **Keamanan** (termasuk retensi log aktivitas), **Gudang**, **Penomoran Dokumen**, **Inventaris** (aturan **Persetujuan**), **Pembelian** (PPN, termin, aturan **Persetujuan**), **Notifikasi** (sakelar global 4 kelompok), dan **Cadangan & Pemulihan** (`/pengaturan/cadangan`) untuk mengunduh cadangan `.sql.gz`/`.tar.gz` dan melakukan pemulihan terkawal.

## 3. Pintasan Cepat & Penggunaan Mobile

- **Pencarian Global (`Ctrl+K`)**: Cari **Barang**, **Pemasok**, **Pelanggan**, maupun **Nomor Dokumen** (`INB`, `OUT`, `ADJ`, `TRF`, `OPN`, `PR`, `PO`, `RET`) dari mana saja.
- **Tombol Tambah Cepat (`+`)**: Membuat dokumen operasional atau data master sesuai **Hak Akses** akun Anda.
- **Navigasi Mobile**: Bilah bawah menampilkan **Beranda**, **+ Masuk**, **- Keluar**, dan **Barang**, dilengkapi laci menu lengkap untuk seluruh 16 modul.
