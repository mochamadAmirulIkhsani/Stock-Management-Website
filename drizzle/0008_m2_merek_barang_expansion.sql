CREATE TABLE IF NOT EXISTS "merek" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "merek_name_lower_uq" ON "merek" (lower("name"));--> statement-breakpoint
ALTER TABLE "barang" ADD COLUMN IF NOT EXISTS "merek_id" integer;--> statement-breakpoint
ALTER TABLE "barang" ADD COLUMN IF NOT EXISTS "barcode" text;--> statement-breakpoint
ALTER TABLE "barang" ADD COLUMN IF NOT EXISTS "deskripsi" text;--> statement-breakpoint
ALTER TABLE "barang" ADD COLUMN IF NOT EXISTS "harga_beli_default" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "barang" ADD COLUMN IF NOT EXISTS "harga_jual_default" numeric(14, 2);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'barang_merek_id_merek_id_fk'
	) THEN
		ALTER TABLE "barang"
			ADD CONSTRAINT "barang_merek_id_merek_id_fk"
			FOREIGN KEY ("merek_id") REFERENCES "public"."merek"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'barang_harga_beli_default_non_negative'
	) THEN
		ALTER TABLE "barang"
			ADD CONSTRAINT "barang_harga_beli_default_non_negative"
			CHECK ("harga_beli_default" IS NULL OR "harga_beli_default" >= 0);
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'barang_harga_jual_default_non_negative'
	) THEN
		ALTER TABLE "barang"
			ADD CONSTRAINT "barang_harga_jual_default_non_negative"
			CHECK ("harga_jual_default" IS NULL OR "harga_jual_default" >= 0);
	END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "barang_barcode_lower_uq" ON "barang" (lower("barcode")) WHERE "barcode" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_merek_id_idx" ON "barang" ("merek_id") WHERE "merek_id" IS NOT NULL;
