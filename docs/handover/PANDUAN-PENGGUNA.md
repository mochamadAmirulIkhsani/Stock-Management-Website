# Panduan Pengguna — Website Manajemen Stok

Panduan singkat penggunaan sehari-hari aplikasi manajemen stok untuk peran **Admin** dan **Staf**.

## 1. Masuk ke Aplikasi & Peran Pengguna

- Buka alamat aplikasi di browser HP atau komputer, lalu masuk menggunakan **Username / Email** dan **Kata Sandi**.
- **Admin**: Memiliki akses penuh — kelola **Barang**, **Kategori**, **Satuan**, catat **Mutasi Stok**, lakukan **Stok Opname**, batalkan mutasi (**VOID**), kelola akun `Staf`/`Admin`, lihat **Audit Log**, ubah **Pengaturan Toko**, dan unduh **Backup Database**.
- **Staf**: Dapat melihat **Dashboard**, daftar **Barang**, mencatat **Mutasi Stok** (`MASUK` dan `KELUAR`), serta memindai barcode. `Staf` tidak dapat mengakses pengaturan toko, manajemen pengguna, audit log, maupun unduh backup.

## 2. Mengelola Data Master (**Barang**, **Kategori**, **Satuan**)

1. **Kategori & Satuan**: Buka menu **Kategori** atau **Satuan** untuk menambah/mengubah pengelompokan dan satuan ukur barang (seperti `pcs`, `dus`, `kg`, `liter`).
2. **Barang**: Buka menu **Barang** untuk menambah item baru dengan **Kode SKU** unik, **Nama Barang**, **Satuan**, **Kategori** (opsional), dan **Stok Minimum** (untuk peringatan stok menipis di Dashboard).
3. Barang yang sudah tidak dijual dapat diarsipkan tanpa menghapus riwayat **Mutasi Stok**.

## 3. Mencatat **Mutasi Stok** (`MASUK`, `KELUAR`, `OPNAME`, `VOID`)

Sistem menggunakan buku besar (*ledger*) append-only sehingga riwayat mutasi tidak dapat diubah atau dihapus diam-diam:

- **Stok Masuk (`MASUK`)**: Menambah **Sisa Stok** saat barang datang dari pemasok.
- **Stok Keluar (`KELUAR`)**: Mengurangi **Sisa Stok** saat barang dikirim/keluar. Sistem otomatis menolak jika jumlah keluar melebihi **Sisa Stok** (mencegah stok minus).
- **Pemindaian Barcode**: Di layar Mutasi atau melalui tombol pindai barcode (mobile-first), arahkan kamera ke barcode/QR SKU untuk langsung memilih **Barang**.
- **Stok Opname (`OPNAME`)**: Khusus `Admin` — masukkan jumlah fisik aktual hasil perhitungan gudang beserta catatan wajib. Sistem mencatat selisihnya sebagai mutasi `OPNAME`.
- **Pembatalan (`VOID`)**: Khusus `Admin` — jika terjadi salah input pada mutasi sebelumnya, lakukan `VOID` dengan catatan alasan; sistem membuat entri pembalik otomatis dan memperbarui **Sisa Stok**.

## 4. Laporan & Pengaturan Toko (`Admin`)

- **Laporan**: Unduh laporan **Sisa Stok** dan **Mutasi Stok** dalam format Excel (`.xlsx`), CSV, atau PDF berlogo toko dari menu terkait.
- **Pengaturan Toko & Backup Manual**: Buka menu **Pengaturan** (`/admin/settings`) untuk memperbarui nama usaha, alamat/kontak, logo toko, serta menekan tombol **Unduh Backup Database (.sql.gz)** untuk menyimpan salinan database ke perangkat Anda kapan saja.
