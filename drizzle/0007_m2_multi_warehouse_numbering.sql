ALTER TYPE "public"."mutasi_type" ADD VALUE IF NOT EXISTS 'PENYESUAIAN';--> statement-breakpoint
ALTER TYPE "public"."mutasi_type" ADD VALUE IF NOT EXISTS 'TRANSFER_KELUAR';--> statement-breakpoint
ALTER TYPE "public"."mutasi_type" ADD VALUE IF NOT EXISTS 'TRANSFER_MASUK';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gudang" (
	"id" serial PRIMARY KEY NOT NULL,
	"kode_gudang" text NOT NULL,
	"nama_gudang" text NOT NULL,
	"alamat" text,
	"kapasitas_maks_unit" numeric(12, 2),
	"kapasitas_maks_slot" integer,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gudang_kapasitas_maks_unit_non_negative" CHECK ("kapasitas_maks_unit" IS NULL OR "kapasitas_maks_unit" >= 0),
	CONSTRAINT "gudang_kapasitas_maks_slot_non_negative" CHECK ("kapasitas_maks_slot" IS NULL OR "kapasitas_maks_slot" >= 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "gudang_kode_gudang_lower_uq" ON "gudang" (lower("kode_gudang"));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "gudang_single_default_uq" ON "gudang" ("is_default") WHERE "is_default" = true AND "is_archived" = false;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "zona_gudang" (
	"id" serial PRIMARY KEY NOT NULL,
	"gudang_id" integer NOT NULL,
	"kode_zona" text NOT NULL,
	"nama_zona" text NOT NULL,
	"kapasitas_maks_unit" numeric(12, 2),
	"kapasitas_maks_slot" integer,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "zona_gudang_kapasitas_maks_unit_non_negative" CHECK ("kapasitas_maks_unit" IS NULL OR "kapasitas_maks_unit" >= 0),
	CONSTRAINT "zona_gudang_kapasitas_maks_slot_non_negative" CHECK ("kapasitas_maks_slot" IS NULL OR "kapasitas_maks_slot" >= 0)
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'zona_gudang_gudang_id_gudang_id_fk'
	) THEN
		ALTER TABLE "zona_gudang"
			ADD CONSTRAINT "zona_gudang_gudang_id_gudang_id_fk"
			FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "zona_gudang_gudang_kode_lower_uq" ON "zona_gudang" ("gudang_id", lower("kode_zona"));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lokasi_gudang" (
	"id" serial PRIMARY KEY NOT NULL,
	"gudang_id" integer NOT NULL,
	"zona_id" integer,
	"kode_lokasi" text NOT NULL,
	"nama_lokasi" text NOT NULL,
	"kapasitas_maks_unit" numeric(12, 2),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lokasi_gudang_kapasitas_maks_unit_non_negative" CHECK ("kapasitas_maks_unit" IS NULL OR "kapasitas_maks_unit" >= 0)
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'lokasi_gudang_gudang_id_gudang_id_fk'
	) THEN
		ALTER TABLE "lokasi_gudang"
			ADD CONSTRAINT "lokasi_gudang_gudang_id_gudang_id_fk"
			FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'lokasi_gudang_zona_id_zona_gudang_id_fk'
	) THEN
		ALTER TABLE "lokasi_gudang"
			ADD CONSTRAINT "lokasi_gudang_zona_id_zona_gudang_id_fk"
			FOREIGN KEY ("zona_id") REFERENCES "public"."zona_gudang"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lokasi_gudang_gudang_kode_lower_uq" ON "lokasi_gudang" ("gudang_id", lower("kode_lokasi"));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stok_gudang" (
	"id" serial PRIMARY KEY NOT NULL,
	"gudang_id" integer NOT NULL,
	"barang_id" integer NOT NULL,
	"sisa_stok" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"stok_minimum" numeric(12, 2),
	"lokasi_id" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stok_gudang_sisa_stok_non_negative" CHECK ("sisa_stok" >= 0),
	CONSTRAINT "stok_gudang_stok_minimum_non_negative" CHECK ("stok_minimum" IS NULL OR "stok_minimum" >= 0)
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'stok_gudang_gudang_id_gudang_id_fk'
	) THEN
		ALTER TABLE "stok_gudang"
			ADD CONSTRAINT "stok_gudang_gudang_id_gudang_id_fk"
			FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'stok_gudang_barang_id_barang_id_fk'
	) THEN
		ALTER TABLE "stok_gudang"
			ADD CONSTRAINT "stok_gudang_barang_id_barang_id_fk"
			FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'stok_gudang_lokasi_id_lokasi_gudang_id_fk'
	) THEN
		ALTER TABLE "stok_gudang"
			ADD CONSTRAINT "stok_gudang_lokasi_id_lokasi_gudang_id_fk"
			FOREIGN KEY ("lokasi_id") REFERENCES "public"."lokasi_gudang"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "stok_gudang_gudang_barang_uq" ON "stok_gudang" ("gudang_id", "barang_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_numbering_config" (
	"doc_type" text PRIMARY KEY NOT NULL,
	"prefix" text NOT NULL,
	"separator" text DEFAULT '-' NOT NULL,
	"date_token" text NOT NULL,
	"seq_padding" integer DEFAULT 4 NOT NULL,
	"reset_cadence" text NOT NULL,
	"allow_manual" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "document_numbering_config_seq_padding_check" CHECK ("seq_padding" >= 2 AND "seq_padding" <= 8)
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'document_numbering_config_updated_by_users_id_fk'
	) THEN
		ALTER TABLE "document_numbering_config"
			ADD CONSTRAINT "document_numbering_config_updated_by_users_id_fk"
			FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_numbering_counters" (
	"doc_type" text NOT NULL,
	"period_key" text NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "document_numbering_counters_doc_type_period_key_pk" PRIMARY KEY("doc_type","period_key")
);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'document_numbering_counters_doc_type_fk'
	) THEN
		ALTER TABLE "document_numbering_counters"
			ADD CONSTRAINT "document_numbering_counters_doc_type_fk"
			FOREIGN KEY ("doc_type") REFERENCES "public"."document_numbering_config"("doc_type") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "adjustment_reasons" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "adjustment_reasons_code_lower_uq" ON "adjustment_reasons" (lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "adjustment_reasons_name_lower_uq" ON "adjustment_reasons" (lower("name"));--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "gudang_id" integer;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "lokasi_id" integer;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "document_number" text;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "document_type" text;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "document_id" integer;--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'mutasi_stok_gudang_id_gudang_id_fk'
	) THEN
		ALTER TABLE "mutasi_stok"
			ADD CONSTRAINT "mutasi_stok_gudang_id_gudang_id_fk"
			FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'mutasi_stok_lokasi_id_lokasi_gudang_id_fk'
	) THEN
		ALTER TABLE "mutasi_stok"
			ADD CONSTRAINT "mutasi_stok_lokasi_id_lokasi_gudang_id_fk"
			FOREIGN KEY ("lokasi_id") REFERENCES "public"."lokasi_gudang"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mutasi_stok_gudang_barang_idx" ON "mutasi_stok" ("gudang_id", "barang_id", "id" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mutasi_stok_document_idx" ON "mutasi_stok" ("document_type", "document_id") WHERE "document_id" IS NOT NULL;--> statement-breakpoint
INSERT INTO "document_numbering_config" ("doc_type", "prefix", "separator", "date_token", "seq_padding", "reset_cadence", "allow_manual") VALUES
	('INB', 'INB', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('OUT', 'OUT', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('ADJ', 'ADJ', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('TRF', 'TRF', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('OPN', 'OPN', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('PR', 'PR', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('PO', 'PO', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('RET', 'RET', '-', 'YYYYMM', 4, 'MONTHLY', false),
	('SUP', 'SUP', '-', 'NONE', 4, 'NEVER', true),
	('CUS', 'CUS', '-', 'NONE', 4, 'NEVER', true)
ON CONFLICT ("doc_type") DO NOTHING;--> statement-breakpoint
INSERT INTO "adjustment_reasons" ("code", "name", "is_system", "is_active") VALUES
	('RUSAK', 'Rusak', true, true),
	('KEDALUWARSA', 'Kedaluwarsa', true, true),
	('HILANG_SUSUT', 'Hilang / Susut', true, true),
	('TEMUAN_STOK', 'Temuan Stok', true, true),
	('KOREKSI_PENCATATAN', 'Koreksi Pencatatan', true, true),
	('LAINNYA', 'Lainnya', true, true)
ON CONFLICT DO NOTHING;--> statement-breakpoint
DO $$
DECLARE
	v_default_gudang_id integer;
BEGIN
	SELECT id INTO v_default_gudang_id
	FROM "gudang"
	WHERE "is_default" = true AND "is_archived" = false
	LIMIT 1;

	IF v_default_gudang_id IS NULL THEN
		SELECT id INTO v_default_gudang_id
		FROM "gudang"
		WHERE lower("kode_gudang") = 'gdg-utama'
		LIMIT 1;
	END IF;

	IF v_default_gudang_id IS NULL THEN
		INSERT INTO "gudang" ("kode_gudang", "nama_gudang", "is_default", "is_archived")
		VALUES ('GDG-UTAMA', 'Gudang Utama', true, false)
		RETURNING id INTO v_default_gudang_id;
	END IF;

	UPDATE "mutasi_stok"
	SET "gudang_id" = v_default_gudang_id
	WHERE "gudang_id" IS NULL;

	INSERT INTO "stok_gudang" ("gudang_id", "barang_id", "sisa_stok", "stok_minimum", "updated_at")
	SELECT v_default_gudang_id, b."id", b."sisa_stok", b."stok_minimum", NOW()
	FROM "barang" b
	WHERE NOT EXISTS (
		SELECT 1 FROM "stok_gudang" sg WHERE sg."barang_id" = b."id"
	)
	ON CONFLICT ("gudang_id", "barang_id") DO NOTHING;
END $$;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ALTER COLUMN "gudang_id" SET NOT NULL;
