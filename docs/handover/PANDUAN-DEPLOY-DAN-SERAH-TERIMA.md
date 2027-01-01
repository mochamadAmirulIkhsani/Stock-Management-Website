# Panduan Deploy dan Serah Terima (Handover Package)

Dokumen ini menjelaskan cara men-deploy **Client Instance** Website Manajemen Stok (rilis penuh 16 modul M1–M5) pada VPS Ubuntu/Debian menggunakan Docker Compose, mengaktifkan HTTPS otomatis melalui Caddy (atau opsi bypass reverse proxy eksternal), melakukan upgrade dari v1 ke M5, serta serah terima kepada pemilik usaha.

## 1. Prasyarat Server (VPS)

- OS Linux (Ubuntu 22.04/24.04 LTS atau Debian 12 direkomendasikan)
- Docker Engine & Docker Compose v2 (`docker compose version`)
- Akses ke registry container `ghcr.io` (jika private, jalankan `docker login ghcr.io`)
- Domain/subdomain yang mengarah ke IP VPS (opsional jika menggunakan reverse proxy eksternal)

## 2. Inisialisasi Environment

Masuk ke direktori **Handover Package**, lalu jalankan skrip inisialisasi environment untuk menghasilkan `AUTH_SECRET` dan kredensial PostgreSQL acak yang unik bagi **Client Instance** ini:

```bash
chmod +x scripts/*.sh
./scripts/init-env.sh
```

Sesuaikan variabel berikut di `.env`:

- `DOMAIN`: domain usaha Anda (misal `stok.tokoanda.id`) untuk HTTPS Let's Encrypt otomatis.
- `CADDY_EMAIL`: email untuk notifikasi sertifikat Let's Encrypt.
- `APP_VERSION`: tag SemVer rilis aplikasi (misal `v2.0.0`).

### Opsi Bypass Reverse Proxy Eksternal

Jika VPS sudah menggunakan reverse proxy eksternal (Nginx, Traefik, atau Cloudflare Tunnel):

1. Kosongkan `COMPOSE_PROFILES=` di `.env` agar service `caddy` tidak dijalankan.
2. Arahkan reverse proxy eksternal ke `http://127.0.0.1:3000` (atau sesuai `APP_DIRECT_PORT` di `.env`).

## 3. Menjalankan Stack (Instalasi Baru)

```bash
docker compose pull
docker compose up -d
```

Saat container `app` menyala, entrypoint otomatis menjalankan seluruh migrasi Drizzle (`0000`–`0021`) secara idempoten sebelum server Next.js menerima trafik. Image produksi sudah dilengkapi `pg_dump`, `psql`, `gzip`, dan `tar` untuk mendukung fitur **Cadangan & Pemulihan** in-app.

## 4. Konfigurasi Awal (`/setup`)

1. Buka `https://<DOMAIN>` di browser. Semua rute diarahkan ke `/setup` selama akun `Super Admin` pertama belum dibuat.
2. Isi **Nama Usaha**, **Alamat & Kontak** (opsional), unggah **Logo Usaha** (PNG/JPG, maks. 2 MB), dan buat akun `Super Admin` pertama.
3. Setelah selesai, `/setup` terkunci permanen; 6 **Peran** sistem, **Gudang** default (`Gudang Utama`), **Satuan** standar Indonesia, serta pengaturan default **Penomoran Dokumen**, **Inventaris**, **Pembelian**, **Keamanan**, dan **Notifikasi** otomatis tersedia.

> **Catatan Demo Server:** Untuk server demo penjualan saja, jalankan `docker compose exec app npm run seed:demo` secara manual. Jangan jalankan pada **Client Instance** produksi pelanggan.

## 5. Upgrade **Client Instance** dari `v1` ke `M5` (Zero Data Loss)

Jika menaikkan versi **Client Instance** yang sudah berjalan pada `v1` (atau `M1`–`M4`):

1. **Buat cadangan pra-upgrade wajib**:
   ```bash
   ./scripts/backup.sh
   ```
2. **Jalankan pembaruan dengan tag SemVer target**:
   ```bash
   ./scripts/update.sh v2.0.0
   ```
   Migrasi otomatis (`0000`–`0021`) secara idempoten akan:
   - Memetakan akun `ADMIN` v1 menjadi `Super Admin` dan `STAF` menjadi `Staf Gudang` tanpa menghapus data login.
   - Mempertahankan seluruh **Barang**, **Kategori**, **Satuan**, **Sisa Stok**, dan buku besar **Mutasi Stok** ke **Gudang Utama**.
   - Melakukan backfill aliran `audit_log` (4 aliran) serta menyemai pengaturan default **Pembelian**, **Notifikasi**, dan `keamanan.auditRetention`.
   - Rute lama v1 (`/kategori`, `/satuan`, `/mutasi`, `/admin/users`, `/admin/audit-log`, `/admin/settings`) tetap dialihkan permanen (`HTTP 308`) ke rute baru.
3. **Verifikasi pasca-upgrade**: Cek `GET /api/setup/status` (`200 OK`), login sebagai `Super Admin`, dan pastikan seluruh 16 modul tampil di sidebar serta data historis utuh.

## 6. Checklist Verifikasi Serah Terima

Sebelum serah terima dinyatakan selesai, pastikan seluruh poin berikut tercentang:

1. **HTTPS & Akses Domain Aktif**: Aplikasi dapat diakses melalui `https://<DOMAIN>` (atau proxy eksternal) dengan sertifikat TLS valid dan `GET /api/setup/status` mengembalikan `200 OK`.
2. **Setup Awal & Identitas Usaha Selesai**: `/setup` terkunci permanen; nama usaha & logo tampil di aplikasi dan ekspor PDF; seluruh 16 modul sidebar aktif sesuai **Peran**.
3. **Alur Operasional & Valuasi Teruji**: **Barang**, **Gudang**, **Barang Masuk** (`INB`), **Barang Keluar** (`OUT`), **Transfer Stok**, **Stok Opname**, **Persetujuan**, dan **Valuasi Stok** (MWA) berjalan akurat.
4. **Laporan, Notifikasi & Log 4 Aliran Teruji**: Ekspor 9 **Laporan & Analitik** (`.xlsx`/CSV/PDF), lonceng **Notifikasi** + `/notifikasi`, dan 4 aliran **Log Aktivitas** berfungsi sesuai **Hak Akses** masing-masing **Peran**.
5. **Cadangan & Pemulihan Siap**: Unduh cadangan `.sql.gz`/`.tar.gz` dari `/pengaturan/cadangan` berhasil untuk `Super Admin` (ditolak `403` untuk **Peran** lain), service `backup` harian aktif di `./backups`, `scripts/restore.sh` siap pakai, dan `.env` disimpan aman oleh pemilik **Client Instance**.
