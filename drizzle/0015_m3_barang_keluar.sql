CREATE TABLE IF NOT EXISTS "barang_keluar" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL UNIQUE,
	"gudang_id" integer NOT NULL REFERENCES "gudang"("id") ON DELETE restrict,
	"reason" text NOT NULL,
	"pelanggan_id" integer REFERENCES "pelanggan"("id") ON DELETE restrict,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"external_ref" text,
	"notes" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE restrict,
	"posted_by" integer REFERENCES "users"("id") ON DELETE restrict,
	"posted_at" timestamp with time zone,
	"cancelled_by" integer REFERENCES "users"("id") ON DELETE restrict,
	"cancelled_at" timestamp with time zone,
	"cancel_note" text,
	"voided_by" integer REFERENCES "users"("id") ON DELETE restrict,
	"voided_at" timestamp with time zone,
	"void_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "barang_keluar_reason_valid" CHECK ("reason" IN ('PENJUALAN', 'PEMAKAIAN_INTERNAL', 'SAMPEL_PROMOSI', 'LAINNYA')),
	CONSTRAINT "barang_keluar_status_valid" CHECK ("status" IN ('DRAFT', 'TERPOSTING', 'DIBATALKAN', 'DI_VOID'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_status_idx" ON "barang_keluar" ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_gudang_idx" ON "barang_keluar" ("gudang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_pelanggan_idx" ON "barang_keluar" ("pelanggan_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_reason_idx" ON "barang_keluar" ("reason");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_issued_at_idx" ON "barang_keluar" ("issued_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_created_at_idx" ON "barang_keluar" ("created_at" DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barang_keluar_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"barang_keluar_id" integer NOT NULL REFERENCES "barang_keluar"("id") ON DELETE cascade,
	"barang_id" integer NOT NULL REFERENCES "barang"("id") ON DELETE restrict,
	"lokasi_id" integer REFERENCES "lokasi_gudang"("id") ON DELETE set null,
	"quantity" numeric(12, 2) NOT NULL,
	"harga_jual_satuan" numeric(14, 2),
	"subtotal_jual" numeric(18, 2),
	"notes" text,
	"mutasi_id" integer REFERENCES "mutasi_stok"("id") ON DELETE restrict,
	CONSTRAINT "barang_keluar_items_qty_positive" CHECK ("quantity" > 0),
	CONSTRAINT "barang_keluar_items_harga_jual_nonneg" CHECK ("harga_jual_satuan" IS NULL OR "harga_jual_satuan" >= 0),
	CONSTRAINT "barang_keluar_items_subtotal_jual_nonneg" CHECK ("subtotal_jual" IS NULL OR "subtotal_jual" >= 0)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_items_doc_idx" ON "barang_keluar_items" ("barang_keluar_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_items_barang_idx" ON "barang_keluar_items" ("barang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barang_keluar_items_mutasi_idx" ON "barang_keluar_items" ("mutasi_id");
