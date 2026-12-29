ALTER TYPE "public"."mutasi_type" ADD VALUE IF NOT EXISTS 'RETUR_PEMBELIAN';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "retur_pembelian" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL,
	"gudang_id" integer NOT NULL,
	"pemasok_id" integer NOT NULL,
	"source_type" text DEFAULT 'LANGSUNG' NOT NULL,
	"barang_masuk_id" integer,
	"pesanan_pembelian_id" integer,
	"returned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text NOT NULL,
	"notes" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"created_by" integer NOT NULL,
	"posted_by" integer,
	"posted_at" timestamp with time zone,
	"cancelled_by" integer,
	"cancelled_at" timestamp with time zone,
	"cancel_note" text,
	"voided_by" integer,
	"voided_at" timestamp with time zone,
	"void_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retur_pembelian_document_number_unique" UNIQUE("document_number"),
	CONSTRAINT "retur_pembelian_source_type_check" CHECK ("source_type" IN ('LANGSUNG', 'BARANG_MASUK', 'PESANAN_PEMBELIAN')),
	CONSTRAINT "retur_pembelian_status_check" CHECK ("status" IN ('DRAFT', 'TERPOSTING', 'DIBATALKAN', 'DI_VOID'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "retur_pembelian_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"retur_pembelian_id" integer NOT NULL,
	"barang_id" integer NOT NULL,
	"lokasi_id" integer,
	"barang_masuk_item_id" integer,
	"pesanan_pembelian_item_id" integer,
	"quantity" numeric(12, 2) NOT NULL,
	"unit_cost_snapshot" numeric(18, 4),
	"total_cost_snapshot" numeric(18, 2),
	"notes" text,
	"mutasi_id" integer,
	CONSTRAINT "retur_pembelian_items_quantity_positive" CHECK ("quantity" > 0)
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_gudang_id_gudang_id_fk" FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_pemasok_id_pemasok_id_fk" FOREIGN KEY ("pemasok_id") REFERENCES "public"."pemasok"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_barang_masuk_id_barang_masuk_id_fk" FOREIGN KEY ("barang_masuk_id") REFERENCES "public"."barang_masuk"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_pesanan_pembelian_id_pesanan_pembelian_id_fk" FOREIGN KEY ("pesanan_pembelian_id") REFERENCES "public"."pesanan_pembelian"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian" ADD CONSTRAINT "retur_pembelian_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian_items" ADD CONSTRAINT "retur_pembelian_items_retur_pembelian_id_retur_pembelian_id_fk" FOREIGN KEY ("retur_pembelian_id") REFERENCES "public"."retur_pembelian"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian_items" ADD CONSTRAINT "retur_pembelian_items_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian_items" ADD CONSTRAINT "retur_pembelian_items_lokasi_id_lokasi_gudang_id_fk" FOREIGN KEY ("lokasi_id") REFERENCES "public"."lokasi_gudang"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian_items" ADD CONSTRAINT "retur_pembelian_items_barang_masuk_item_id_barang_masuk_items_id_fk" FOREIGN KEY ("barang_masuk_item_id") REFERENCES "public"."barang_masuk_items"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian_items" ADD CONSTRAINT "retur_pembelian_items_pesanan_pembelian_item_id_pesanan_pembelian_items_id_fk" FOREIGN KEY ("pesanan_pembelian_item_id") REFERENCES "public"."pesanan_pembelian_items"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "retur_pembelian_items" ADD CONSTRAINT "retur_pembelian_items_mutasi_id_mutasi_stok_id_fk" FOREIGN KEY ("mutasi_id") REFERENCES "public"."mutasi_stok"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_gudang_status_idx" ON "retur_pembelian" USING btree ("gudang_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_pemasok_idx" ON "retur_pembelian" USING btree ("pemasok_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_returned_at_idx" ON "retur_pembelian" USING btree ("returned_at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_inb_idx" ON "retur_pembelian" USING btree ("barang_masuk_id") WHERE "barang_masuk_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_po_idx" ON "retur_pembelian" USING btree ("pesanan_pembelian_id") WHERE "pesanan_pembelian_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_items_doc_idx" ON "retur_pembelian_items" USING btree ("retur_pembelian_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_items_barang_idx" ON "retur_pembelian_items" USING btree ("barang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_items_inb_item_idx" ON "retur_pembelian_items" USING btree ("barang_masuk_item_id") WHERE "barang_masuk_item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_items_po_item_idx" ON "retur_pembelian_items" USING btree ("pesanan_pembelian_item_id") WHERE "pesanan_pembelian_item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retur_pembelian_items_mutasi_idx" ON "retur_pembelian_items" USING btree ("mutasi_id");
