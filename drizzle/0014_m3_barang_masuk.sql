CREATE TABLE IF NOT EXISTS "barang_masuk" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL,
	"gudang_id" integer NOT NULL,
	"source_type" text DEFAULT 'LANGSUNG' NOT NULL,
	"pesanan_pembelian_id" integer,
	"pemasok_id" integer,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"external_ref" text,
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
	CONSTRAINT "barang_masuk_document_number_unique" UNIQUE("document_number"),
	CONSTRAINT "barang_masuk_source_type_check" CHECK ("source_type" IN ('LANGSUNG', 'PESANAN_PEMBELIAN')),
	CONSTRAINT "barang_masuk_status_check" CHECK ("status" IN ('DRAFT', 'TERPOSTING', 'DIBATALKAN', 'DI_VOID'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barang_masuk_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"barang_masuk_id" integer NOT NULL,
	"barang_id" integer NOT NULL,
	"lokasi_id" integer,
	"pesanan_pembelian_item_id" integer,
	"quantity" numeric(12, 2) NOT NULL,
	"harga_beli_satuan" numeric(18, 4) NOT NULL,
	"subtotal" numeric(18, 2) NOT NULL,
	"notes" text,
	"mutasi_id" integer,
	CONSTRAINT "barang_masuk_items_quantity_positive" CHECK ("quantity" > 0),
	CONSTRAINT "barang_masuk_items_harga_non_negative" CHECK ("harga_beli_satuan" >= 0),
	CONSTRAINT "barang_masuk_items_subtotal_non_negative" CHECK ("subtotal" >= 0)
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk" ADD CONSTRAINT "barang_masuk_gudang_id_gudang_id_fk" FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk" ADD CONSTRAINT "barang_masuk_pemasok_id_pemasok_id_fk" FOREIGN KEY ("pemasok_id") REFERENCES "public"."pemasok"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk" ADD CONSTRAINT "barang_masuk_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk" ADD CONSTRAINT "barang_masuk_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk" ADD CONSTRAINT "barang_masuk_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk" ADD CONSTRAINT "barang_masuk_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk_items" ADD CONSTRAINT "barang_masuk_items_barang_masuk_id_barang_masuk_id_fk" FOREIGN KEY ("barang_masuk_id") REFERENCES "public"."barang_masuk"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk_items" ADD CONSTRAINT "barang_masuk_items_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk_items" ADD CONSTRAINT "barang_masuk_items_lokasi_id_lokasi_gudang_id_fk" FOREIGN KEY ("lokasi_id") REFERENCES "public"."lokasi_gudang"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barang_masuk_items" ADD CONSTRAINT "barang_masuk_items_mutasi_id_mutasi_stok_id_fk" FOREIGN KEY ("mutasi_id") REFERENCES "public"."mutasi_stok"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_masuk_gudang_status_idx" ON "barang_masuk" USING btree ("gudang_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_masuk_pemasok_idx" ON "barang_masuk" USING btree ("pemasok_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_masuk_received_at_idx" ON "barang_masuk" USING btree ("received_at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_masuk_items_doc_idx" ON "barang_masuk_items" USING btree ("barang_masuk_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_masuk_items_barang_idx" ON "barang_masuk_items" USING btree ("barang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_masuk_items_mutasi_idx" ON "barang_masuk_items" USING btree ("mutasi_id");
