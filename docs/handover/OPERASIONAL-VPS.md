# Panduan Operasional VPS — Website Manajemen Stok

Dokumen ini ditujukan untuk operator VPS / IT admin dalam memelihara **Client Instance** (16 modul M1–M5) setelah serah terima.

## 1. Cadangan Harian Otomatis & Cadangan In-App

### A. Cadangan Harian Otomatis (VPS Cron)
Service `backup` di `docker-compose.yml` menjalankan `./scripts/backup.sh` setiap hari pukul `02:00` (`TZ=Asia/Jakarta`):

- Hasil cadangan tersimpan di `./backups/backup-YYYYMMDD-HHMMSS.tar.gz` berisi dump PostgreSQL terkompresi (`db.sql.gz`) dan arsip unggahan (`uploads.tar.gz`).
- File cadangan yang lebih tua dari `BACKUP_RETENTION_DAYS` (default `14` hari; disarankan `7–14` hari) otomatis dihapus.
- Untuk menjalankan cadangan manual di VPS kapan saja:
  ```bash
  ./scripts/backup.sh
  ```

### B. Cadangan On-Demand In-App (`/pengaturan/cadangan`)
`Super Admin` (dengan **Hak Akses** `cadangan:manage`) dapat mengunduh cadangan langsung dari aplikasi dalam format:
- **Database saja (`.sql.gz`)** — dump PostgreSQL terkompresi.
- **Arsip lengkap (`.tar.gz`)** — berisi `db.sql.gz` dan arsip folder `uploads/`.

Setiap aksi unduh maupun pemulihan dicatat otomatis pada **Log Sistem (`/log-aktivitas/sistem`)**.

## 2. Pemulihan Data (Disaster Recovery)

Tersedia dua jalur pemulihan yang saling melengkapi:

### A. Pemulihan In-App Terkawal (`/pengaturan/cadangan`)
Digunakan saat aplikasi masih dapat diakses oleh `Super Admin`:
1. Unggah file `.sql.gz` atau `.tar.gz` yang valid.
2. Masukkan kata konfirmasi `PULIHKAN` dan kata sandi `Super Admin` aktif.
3. Sistem mengunci mutasi sementara (`503`), menyimpan snapshot pengaman pra-pemulihan lokal, memulihkan database (dan `uploads/` untuk `.tar.gz`), mencabut seluruh sesi aktif, lalu mencatat `BACKUP_RESTORE` di **Log Sistem**.

### B. Pemulihan Offline via CLI (`scripts/restore.sh`)
Digunakan untuk pemulihan penuh di tingkat VPS (misal saat container `app` tidak dapat diakses atau rollback pasca-upgrade):

```bash
./scripts/restore.sh ./backups/backup-YYYYMMDD-HHMMSS.tar.gz
```

Skrip akan menghentikan container `app`, memulihkan database PostgreSQL dan volume `uploads`, lalu menyalakan kembali container `app`.

## 3. Pembaruan Versi Aplikasi (`update.sh`) & Upgrade `v1 → M5`

Pembaruan **wajib** menggunakan tag SemVer eksplisit (misal `v2.0.0`), bukan `latest`:

```bash
./scripts/update.sh v2.0.0
```

Urutan yang dijalankan `update.sh`:
1. Membuat cadangan pra-pembaruan (`./scripts/backup.sh`) — wajib sebelum upgrade `v1 → M5` karena tidak ada down-migration destruktif (rollback dilakukan via `scripts/restore.sh`).
2. Memperbarui `APP_VERSION` di `.env` dan menarik image baru (`docker compose pull app`).
3. Menjalankan migrasi database Drizzle (`0000`–`0021`) secara idempoten (`docker compose run --rm app npm run db:migrate`).
4. Memulai ulang container `app` (`docker compose up -d app`).

## 4. Pemulihan Kata Sandi `Super Admin` (`admin:reset-password`)

Jika seluruh akun `Super Admin` terkunci atau lupa kata sandi, reset melalui CLI langsung di dalam container `app` tanpa perlu layanan email/SMTP:

```bash
docker compose exec app npm run admin:reset-password -- --identifier admin --password KataSandiBaru123!
```

Peristiwa reset kata sandi otomatis dicatat di **Log Sistem** (`audit_log`) dan sesi lama akun tersebut langsung dicabut.

## 5. Retensi Log Aktivitas & Kebersihan Notifikasi

- **Log Aktivitas (4 Aliran)**: Kebijakan retensi dikonfigurasi oleh `Super Admin` pada **Pengaturan → Keamanan (`/pengaturan/keamanan`)** (`PERMANENT` default, atau `90` / `180` / `365` hari).
- **Notifikasi In-App**: Notifikasi yang sudah dibaca dan berusia lebih dari 90 hari dibersihkan otomatis tanpa memengaruhi `audit_log`.

## 6. Checklist Verifikasi Operasional

Gunakan checklist ini setiap kali serah terima atau audit pasca-pemeliharaan:

- [ ] **1. Akses HTTPS / Proxy**: Aplikasi aktif via domain HTTPS (Caddy) atau reverse proxy eksternal dan `GET /api/setup/status` mengembalikan `200 OK`.
- [ ] **2. Status Setup & 16 Modul**: `/setup` terkunci permanen, identitas usaha tampil benar, dan seluruh 16 modul sidebar aktif sesuai **Peran**.
- [ ] **3. Integritas Buku Besar & Valuasi**: Uji **Barang Masuk**, **Barang Keluar**, **Stok Opname**, serta pastikan **Sisa Stok** non-negatif dan **Valuasi Stok** (MWA) terhitung akurat.
- [ ] **4. Cadangan In-App & RBAC**: Unduh cadangan di `/pengaturan/cadangan` berhasil untuk `Super Admin` dan ditolak (`403`) untuk **Peran** lain; riwayat tercatat di **Log Sistem**.
- [ ] **5. Layanan Backup & Pemulihan**: Container `backup` aktif, `./backups` terisi, `scripts/restore.sh` siap digunakan, dan `.env` tersimpan aman di luar repositori publik.
