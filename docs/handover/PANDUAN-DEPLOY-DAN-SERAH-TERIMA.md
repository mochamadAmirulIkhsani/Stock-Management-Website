# Panduan Deploy dan Serah Terima (Handover Package)

Dokumen ini menjelaskan cara men-deploy **Client Instance** Website Manajemen Stok pada VPS Ubuntu/Debian menggunakan Docker Compose, mengaktifkan HTTPS otomatis melalui Caddy (atau opsi bypass reverse proxy eksternal), serta melakukan serah terima kepada pemilik usaha.

## 1. Prasyarat Server (VPS)

- OS Linux (Ubuntu 22.04/24.04 LTS atau Debian 12 direkomendasikan)
- Docker Engine & Docker Compose v2 (`docker compose version`)
- Akses ke registry container `ghcr.io` (jika private, jalankan `docker login ghcr.io`)
- Domain/subdomain yang mengarah ke IP VPS (opsional jika menggunakan reverse proxy eksternal)

## 2. Inisialisasi Environment

Salin atau masuk ke direktori **Handover Package**, lalu jalankan skrip inisialisasi environment untuk menghasilkan `AUTH_SECRET` dan kredensial PostgreSQL acak yang unik untuk **Client Instance** ini:

```bash
chmod +x scripts/*.sh
./scripts/init-env.sh
```

Buka file `.env` dan sesuaikan variabel berikut:

- `DOMAIN`: isi dengan domain toko Anda (misal `stok.tokoanda.id`) untuk HTTPS Let's Encrypt otomatis.
- `CADDY_EMAIL`: email untuk notifikasi sertifikat Let's Encrypt.
- `APP_VERSION`: tag SemVer rilis aplikasi (misal `v0.1.0`).

### Opsi Bypass Reverse Proxy Eksternal

Jika VPS sudah memiliki reverse proxy eksternal (Nginx, Traefik, atau Cloudflare Tunnel):

1. Kosongkan `COMPOSE_PROFILES=` di `.env` agar service `caddy` tidak dijalankan.
2. Arahkan reverse proxy eksternal ke `http://127.0.0.1:3000` (atau sesuai `APP_DIRECT_PORT` di `.env`).

## 3. Menjalankan Stack

```bash
docker compose pull
docker compose up -d
```

Saat container `app` menyala pertama kali, entrypoint otomatis menjalankan migrasi database Drizzle secara idempoten sebelum server Next.js menerima trafik.

## 4. Konfigurasi Awal (`/setup`)

1. Buka `https://<DOMAIN>` di browser. Semua rute otomatis diarahkan ke `/setup` selama akun `Admin` belum dibuat.
2. Isi **Nama Usaha**, **Alamat & Kontak** (opsional), unggah **Logo Toko** (PNG/JPG/WebP, maks. 2 MB), dan buat akun `Admin` pertama.
3. Setelah selesai, halaman `/setup` terkunci permanen, **Satuan** standar Indonesia (`pcs`, `dus`, `pack`, `lusin`, `kg`, `gram`, `liter`, `meter`) otomatis dibuat, dan database dimulai bersih tanpa **Barang** maupun **Mutasi Stok**.

> **Catatan Demo Server:** Untuk server demo penjualan saja, jalankan `docker compose exec app npm run seed:demo` secara manual. Jangan jalankan perintah ini pada **Client Instance** produksi pelanggan.

## 5. Checklist Verifikasi Serah Terima (5 Poin)

Sebelum serah terima dinyatakan selesai, pastikan kelima poin berikut tercentang:

1. **HTTPS & Akses Domain Aktif**: Aplikasi dapat diakses melalui `https://<DOMAIN>` (atau proxy eksternal) dengan sertifikat TLS valid.
2. **Setup Awal & Identitas Toko Selesai**: `/setup` sudah diselesaikan oleh `Admin`, nama usaha & logo tampil di aplikasi dan laporan, dan `/setup` mengembalikan redirect/terkunci.
3. **Alur Inti Teruji**: Pembuatan **Barang**, pencatatan **Mutasi Stok** (`MASUK` / `KELUAR`), serta **Stok Opname** berhasil dan **Sisa Stok** terhitung akurat.
4. **Ekspor & Snapshot Backup Teruji**: `Admin` berhasil mengunduh laporan (`.xlsx`/CSV/PDF) dan snapshot backup database (`.sql.gz`) dari menu Pengaturan Toko, sedangkan akun `Staf` ditolak (`403`).
5. **Backup Harian & Pemulihan Siap**: Layanan `backup` berjalan aktif dengan retensi 7–14 hari di folder `./backups`, dan kredensial `.env` disimpan aman oleh pemilik **Client Instance**.
