CREATE TABLE IF NOT EXISTS "roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_slug_unique" UNIQUE("slug"),
	CONSTRAINT "roles_name_unique" UNIQUE("name")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "permissions" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"module" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "permissions_code_unique" UNIQUE("code")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "role_permissions" (
	"role_id" integer NOT NULL,
	"permission_id" integer NOT NULL,
	CONSTRAINT "role_permissions_role_id_permission_id_pk" PRIMARY KEY("role_id","permission_id")
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'role_permissions_role_id_roles_id_fk'
	) THEN
		ALTER TABLE "role_permissions"
			ADD CONSTRAINT "role_permissions_role_id_roles_id_fk"
			FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'role_permissions_permission_id_permissions_id_fk'
	) THEN
		ALTER TABLE "role_permissions"
			ADD CONSTRAINT "role_permissions_permission_id_permissions_id_fk"
			FOREIGN KEY ("permission_id") REFERENCES "public"."permissions"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
INSERT INTO "roles" ("slug", "name", "description", "is_system") VALUES
	('super_admin', 'Super Admin', 'Akses penuh ke seluruh modul, manajemen pengguna, peran, log aktivitas, dan pengaturan sistem.', true),
	('admin', 'Admin', 'Akses penuh ke seluruh operasional inventaris, master data, pembelian, persetujuan, dan laporan.', true),
	('warehouse_manager', 'Manajer Gudang', 'Mengelola operasional gudang, mutasi stok, finalisasi stok opname, persetujuan inventaris, dan laporan inventaris.', true),
	('warehouse_staff', 'Staf Gudang', 'Mencatat barang masuk/keluar, transfer stok, dan hitung fisik stok opname.', true),
	('purchasing_staff', 'Staf Pembelian', 'Mengelola permintaan pembelian, pesanan pembelian, retur pembelian, pemasok, dan laporan pembelian.', true),
	('viewer', 'Pemantau', 'Akses baca untuk memantau beranda, barang, sisa stok, valuasi stok, dan laporan.', true)
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
INSERT INTO "permissions" ("code", "module", "description") VALUES
	('beranda:view', 'Beranda', 'Melihat halaman beranda dan ringkasan metrik stok'),
	('barang:view', 'Barang', 'Melihat daftar dan detail barang'),
	('barang:create', 'Barang', 'Menambah barang baru'),
	('barang:edit', 'Barang', 'Mengubah data dan mengarsipkan barang'),
	('barang:delete', 'Barang', 'Menghapus barang yang belum memiliki mutasi stok'),
	('kategori:manage', 'Barang', 'Mengelola master kategori barang'),
	('merek:manage', 'Barang', 'Mengelola master merek barang'),
	('satuan:manage', 'Barang', 'Mengelola master satuan barang'),
	('stok:view', 'Inventaris', 'Melihat sisa stok barang'),
	('mutasi_stok:view', 'Inventaris', 'Melihat riwayat mutasi stok'),
	('mutasi_stok:void', 'Inventaris', 'Membatalkan (VOID) entri mutasi stok'),
	('penyesuaian_stok:view', 'Inventaris', 'Melihat dokumen penyesuaian stok'),
	('penyesuaian_stok:create', 'Inventaris', 'Membuat dokumen penyesuaian stok'),
	('transfer_stok:view', 'Inventaris', 'Melihat dokumen transfer stok antar gudang'),
	('transfer_stok:create', 'Inventaris', 'Membuat dokumen transfer stok'),
	('transfer_stok:receive', 'Inventaris', 'Menerima pengiriman transfer stok'),
	('stok_opname:view', 'Inventaris', 'Melihat sesi stok opname'),
	('stok_opname:create', 'Inventaris', 'Membuat dan mencatat hitung fisik stok opname'),
	('stok_opname:finalize', 'Inventaris', 'Memfinalisasi stok opname dan memposting mutasi OPNAME'),
	('valuasi_stok:view', 'Inventaris', 'Melihat valuasi stok dan biaya rata-rata satuan'),
	('valuasi_stok:manage', 'Inventaris', 'Melakukan revaluasi biaya dan penyesuaian nilai satuan'),
	('barang_masuk:view', 'Barang Masuk', 'Melihat transaksi barang masuk'),
	('barang_masuk:create', 'Barang Masuk', 'Mencatat barang masuk'),
	('barang_masuk:edit', 'Barang Masuk', 'Mengubah draf barang masuk'),
	('barang_masuk:cancel', 'Barang Masuk', 'Membatalkan dokumen barang masuk'),
	('barang_keluar:view', 'Barang Keluar', 'Melihat transaksi barang keluar'),
	('barang_keluar:create', 'Barang Keluar', 'Mencatat barang keluar'),
	('barang_keluar:edit', 'Barang Keluar', 'Mengubah draf barang keluar'),
	('barang_keluar:cancel', 'Barang Keluar', 'Membatalkan dokumen barang keluar'),
	('permintaan_pembelian:view', 'Pembelian', 'Melihat permintaan pembelian'),
	('permintaan_pembelian:create', 'Pembelian', 'Membuat permintaan pembelian'),
	('permintaan_pembelian:edit', 'Pembelian', 'Mengubah permintaan pembelian'),
	('pesanan_pembelian:view', 'Pembelian', 'Melihat pesanan pembelian'),
	('pesanan_pembelian:create', 'Pembelian', 'Membuat pesanan pembelian'),
	('pesanan_pembelian:edit', 'Pembelian', 'Mengubah pesanan pembelian'),
	('pesanan_pembelian:cancel', 'Pembelian', 'Membatalkan pesanan pembelian'),
	('retur_pembelian:view', 'Pembelian', 'Melihat retur pembelian'),
	('retur_pembelian:create', 'Pembelian', 'Membuat retur pembelian'),
	('pemasok:view', 'Pemasok', 'Melihat daftar pemasok'),
	('pemasok:create', 'Pemasok', 'Menambah pemasok baru'),
	('pemasok:edit', 'Pemasok', 'Mengubah data pemasok'),
	('pemasok:delete', 'Pemasok', 'Menghapus atau mengarsipkan pemasok'),
	('kinerja_pemasok:view', 'Pemasok', 'Melihat kinerja pemasok'),
	('pelanggan:view', 'Pelanggan', 'Melihat daftar pelanggan'),
	('pelanggan:create', 'Pelanggan', 'Menambah pelanggan baru'),
	('pelanggan:edit', 'Pelanggan', 'Mengubah data pelanggan'),
	('pelanggan:delete', 'Pelanggan', 'Menghapus atau mengarsipkan pelanggan'),
	('gudang:view', 'Gudang', 'Melihat daftar gudang'),
	('gudang:manage', 'Gudang', 'Menambah, mengubah, dan mengarsipkan gudang'),
	('lokasi_gudang:manage', 'Gudang', 'Mengelola zona gudang dan lokasi gudang'),
	('persetujuan:view', 'Persetujuan', 'Melihat daftar permintaan persetujuan'),
	('persetujuan_inventaris:approve', 'Persetujuan', 'Menyetujui atau menolak dokumen persetujuan inventaris'),
	('persetujuan_pembelian:approve', 'Persetujuan', 'Menyetujui atau menolak dokumen persetujuan pembelian'),
	('laporan_inventaris:view', 'Laporan & Analitik', 'Melihat laporan inventaris dan mutasi stok'),
	('laporan_valuasi:view', 'Laporan & Analitik', 'Melihat laporan valuasi stok'),
	('laporan_pembelian:view', 'Laporan & Analitik', 'Melihat laporan pembelian dan pemasok'),
	('laporan_penjualan:view', 'Laporan & Analitik', 'Melihat laporan barang keluar dan pelanggan'),
	('laporan:export', 'Laporan & Analitik', 'Mengekspor laporan ke CSV, Excel, dan PDF'),
	('pengguna:view', 'Manajemen Pengguna', 'Melihat daftar akun pengguna'),
	('pengguna:create', 'Manajemen Pengguna', 'Membuat akun pengguna baru'),
	('pengguna:edit', 'Manajemen Pengguna', 'Mengubah pengguna, menonaktifkan akun, dan reset kata sandi'),
	('aktivitas_pengguna:view', 'Manajemen Pengguna', 'Melihat ringkasan aktivitas per akun pengguna'),
	('peran:view', 'Peran & Hak Akses', 'Melihat daftar peran dan matriks hak akses'),
	('peran:manage', 'Peran & Hak Akses', 'Membuat, mengubah, mereset, dan menghapus peran'),
	('log_aktivitas:view', 'Log Aktivitas', 'Melihat log aktivitas sistem dan pengguna'),
	('pengaturan:view', 'Pengaturan', 'Melihat pengaturan umum, profil usaha, dan keamanan'),
	('pengaturan:manage', 'Pengaturan', 'Mengubah pengaturan umum, profil usaha, dan keamanan'),
	('cadangan:manage', 'Pengaturan', 'Mengunduh dan mengelola cadangan database')
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
-- Seed default permissions for Super Admin (all permissions)
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."slug" = 'super_admin'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Seed default permissions for Admin
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
INNER JOIN "permissions" p ON p."code" IN (
	'beranda:view',
	'barang:view', 'barang:create', 'barang:edit', 'barang:delete', 'kategori:manage', 'merek:manage', 'satuan:manage',
	'stok:view', 'mutasi_stok:view', 'mutasi_stok:void',
	'penyesuaian_stok:view', 'penyesuaian_stok:create',
	'transfer_stok:view', 'transfer_stok:create', 'transfer_stok:receive',
	'stok_opname:view', 'stok_opname:create', 'stok_opname:finalize',
	'valuasi_stok:view', 'valuasi_stok:manage',
	'barang_masuk:view', 'barang_masuk:create', 'barang_masuk:edit', 'barang_masuk:cancel',
	'barang_keluar:view', 'barang_keluar:create', 'barang_keluar:edit', 'barang_keluar:cancel',
	'permintaan_pembelian:view', 'permintaan_pembelian:create', 'permintaan_pembelian:edit',
	'pesanan_pembelian:view', 'pesanan_pembelian:create', 'pesanan_pembelian:edit', 'pesanan_pembelian:cancel',
	'retur_pembelian:view', 'retur_pembelian:create',
	'pemasok:view', 'pemasok:create', 'pemasok:edit', 'pemasok:delete', 'kinerja_pemasok:view',
	'pelanggan:view', 'pelanggan:create', 'pelanggan:edit', 'pelanggan:delete',
	'gudang:view', 'gudang:manage', 'lokasi_gudang:manage',
	'persetujuan:view', 'persetujuan_inventaris:approve', 'persetujuan_pembelian:approve',
	'laporan_inventaris:view', 'laporan_valuasi:view', 'laporan_pembelian:view', 'laporan_penjualan:view', 'laporan:export'
)
WHERE r."slug" = 'admin'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Seed default permissions for Manajer Gudang
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
INNER JOIN "permissions" p ON p."code" IN (
	'beranda:view',
	'barang:view',
	'stok:view', 'mutasi_stok:view',
	'penyesuaian_stok:view', 'penyesuaian_stok:create',
	'transfer_stok:view', 'transfer_stok:create', 'transfer_stok:receive',
	'stok_opname:view', 'stok_opname:create', 'stok_opname:finalize',
	'barang_masuk:view', 'barang_masuk:create', 'barang_masuk:edit', 'barang_masuk:cancel',
	'barang_keluar:view', 'barang_keluar:create', 'barang_keluar:edit', 'barang_keluar:cancel',
	'gudang:view', 'lokasi_gudang:manage',
	'persetujuan:view', 'persetujuan_inventaris:approve',
	'laporan_inventaris:view', 'laporan:export'
)
WHERE r."slug" = 'warehouse_manager'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Seed default permissions for Staf Gudang
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
INNER JOIN "permissions" p ON p."code" IN (
	'beranda:view',
	'barang:view',
	'stok:view',
	'transfer_stok:view', 'transfer_stok:create', 'transfer_stok:receive',
	'stok_opname:view', 'stok_opname:create',
	'barang_masuk:view', 'barang_masuk:create',
	'barang_keluar:view', 'barang_keluar:create'
)
WHERE r."slug" = 'warehouse_staff'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Seed default permissions for Staf Pembelian
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
INNER JOIN "permissions" p ON p."code" IN (
	'beranda:view',
	'barang:view',
	'barang_masuk:view', 'barang_masuk:create',
	'permintaan_pembelian:view', 'permintaan_pembelian:create', 'permintaan_pembelian:edit',
	'pesanan_pembelian:view', 'pesanan_pembelian:create', 'pesanan_pembelian:edit', 'pesanan_pembelian:cancel',
	'retur_pembelian:view', 'retur_pembelian:create',
	'pemasok:view', 'pemasok:create', 'pemasok:edit', 'pemasok:delete', 'kinerja_pemasok:view',
	'laporan_pembelian:view', 'laporan:export'
)
WHERE r."slug" = 'purchasing_staff'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Seed default permissions for Pemantau
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
INNER JOIN "permissions" p ON p."code" IN (
	'beranda:view',
	'barang:view',
	'stok:view',
	'valuasi_stok:view',
	'laporan_inventaris:view', 'laporan_valuasi:view', 'laporan_pembelian:view', 'laporan_penjualan:view', 'laporan:export'
)
WHERE r."slug" = 'viewer'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Upgrade users table with zero data loss
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nama_lengkap" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role_id" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "session_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM information_schema.columns
		WHERE table_schema = 'public'
			AND table_name = 'users'
			AND column_name = 'role'
	) THEN
		UPDATE "users" u
		SET "role_id" = r."id"
		FROM "roles" r
		WHERE u."role_id" IS NULL
			AND r."slug" = CASE
				WHEN u."role"::text = 'ADMIN' THEN 'super_admin'
				ELSE 'warehouse_staff'
			END;
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role_id" SET NOT NULL;--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'users_role_id_roles_id_fk'
	) THEN
		ALTER TABLE "users"
			ADD CONSTRAINT "users_role_id_roles_id_fk"
			FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN IF EXISTS "role";--> statement-breakpoint
DROP TYPE IF EXISTS "public"."user_role";
