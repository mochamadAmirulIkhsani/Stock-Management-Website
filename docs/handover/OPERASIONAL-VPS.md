# Panduan Operasional VPS — Website Manajemen Stok

Dokumen ini ditujukan untuk operator VPS / IT admin dalam memelihara **Client Instance** setelah serah terima.

## 1. Cadangan Harian Otomatis (7–14 Hari Retensi)

Service `backup` di `docker-compose.yml` menjalankan `./scripts/backup.sh` setiap hari pukul `02:00` (`TZ=Asia/Jakarta`):

- Hasil backup tersimpan di `./backups/backup-YYYYMMDD-HHMMSS.tar.gz` berisi dump PostgreSQL terkompresi (`db.sql.gz`) dan arsip logo/file unggahan (`uploads.tar.gz`).
- File backup yang lebih tua dari `BACKUP_RETENTION_DAYS` (default `14` hari; disarankan `7–14` hari) otomatis dihapus.
- Untuk menjalankan backup manual kapan saja:

```bash
./scripts/backup.sh
```

## 2. Pemulihan Data (`restore.sh`)

Untuk memulihkan database dan folder `uploads` dari arsip backup:

```bash
./scripts/restore.sh ./backups/backup-YYYYMMDD-HHMMSS.tar.gz
```

Skrip akan menghentikan container `app`, memulihkan database PostgreSQL dan file `uploads`, lalu menyalakan kembali container `app`.

## 3. Pembaruan Versi Aplikasi (`update.sh`)

Pembaruan **wajib** menggunakan tag SemVer eksplisit (misal `v1.1.0`), bukan `latest`:

```bash
./scripts/update.sh v1.1.0
```

Urutan yang dijalankan `update.sh`:
1. Membuat cadangan pra-pembaruan (`./scripts/backup.sh`).
2. Memperbarui `APP_VERSION` di `.env` dan menarik image baru (`docker compose pull app`).
3. Menjalankan migrasi database Drizzle secara idempoten (`docker compose run --rm app npm run db:migrate`).
4. Memulai ulang container `app` (`docker compose up -d app`).

## 4. Pemulihan Kata Sandi Admin (`admin:reset-password`)

Jika seluruh akun `Admin` terkunci atau lupa kata sandi, reset melalui CLI langsung di dalam container `app` tanpa perlu layanan email/SMTP:

```bash
docker compose exec app npm run admin:reset-password -- --identifier admin --password KataSandiBaru123!
```

Peristiwa reset kata sandi otomatis dicatat di tabel `audit_log`.

## 5. Checklist Verifikasi Serah Terima (5 Poin)

Gunakan checklist 5 poin ini setiap kali melakukan serah terima atau audit pasca-pemeliharaan:

- [ ] **1. Akses HTTPS / Proxy**: Aplikasi dapat diakses via domain HTTPS (Caddy) atau reverse proxy eksternal tanpa error sertifikat.
- [ ] **2. Status Setup & Identitas**: `/setup` sudah selesai & terkunci, serta nama usaha dan logo tampil benar.
- [ ] **3. Integritas Transaksi Stok**: Uji tambah **Barang**, catat **Mutasi Stok** (`MASUK`/`KELUAR`), dan pastikan **Sisa Stok** non-negatif berjalan normal.
- [ ] **4. Backup Snapshot UI & RBAC**: Tombol **Unduh Backup Database (.sql.gz)** di `/admin/settings` berhasil untuk `Admin` dan mengembalikan `403` untuk `Staf`.
- [ ] **5. Layanan Backup & Pemulihan**: Container `backup` aktif, folder `./backups` terisi, dan `.env` tersimpan aman di luar repositori publik.
