ALTER TYPE "public"."mutasi_type" ADD VALUE IF NOT EXISTS 'REVALUASI';--> statement-breakpoint
ALTER TABLE "stok_gudang" ADD COLUMN IF NOT EXISTS "biaya_rata_rata" numeric(18, 4) DEFAULT '0.0000' NOT NULL;--> statement-breakpoint
ALTER TABLE "stok_gudang" ADD COLUMN IF NOT EXISTS "nilai_persediaan" numeric(18, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_gudang" ADD CONSTRAINT "stok_gudang_biaya_rata_rata_non_negative" CHECK ("biaya_rata_rata" >= 0);
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_gudang" ADD CONSTRAINT "stok_gudang_nilai_persediaan_non_negative" CHECK ("nilai_persediaan" >= 0);
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "unit_cost" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "total_cost_delta" numeric(18, 2);--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "resulting_unit_cost" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD COLUMN IF NOT EXISTS "resulting_total_value" numeric(18, 2);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mutasi_stok_gudang_barang_asof_idx" ON "mutasi_stok" ("gudang_id", "barang_id", "created_at" DESC, "id" DESC);--> statement-breakpoint
ALTER TABLE "transfer_stok_items" ADD COLUMN IF NOT EXISTS "unit_cost" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "penyesuaian_stok_items" ADD COLUMN IF NOT EXISTS "unit_cost" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "stok_opname_items" ADD COLUMN IF NOT EXISTS "unit_cost" numeric(18, 4);
