CREATE TABLE IF NOT EXISTS "penyesuaian_stok" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL UNIQUE,
	"gudang_id" integer NOT NULL REFERENCES "gudang"("id") ON DELETE restrict,
	"reason_id" integer NOT NULL REFERENCES "adjustment_reasons"("id") ON DELETE restrict,
	"note" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" integer REFERENCES "users"("id") ON DELETE restrict,
	"void_note" text,
	"voided_at" timestamp with time zone,
	"voided_by" integer REFERENCES "users"("id") ON DELETE restrict,
	"created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE restrict,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "penyesuaian_stok_status_valid" CHECK ("status" IN ('DRAFT', 'SELESAI', 'DIBATALKAN', 'VOID'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "penyesuaian_stok_status_idx" ON "penyesuaian_stok" ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "penyesuaian_stok_gudang_idx" ON "penyesuaian_stok" ("gudang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "penyesuaian_stok_created_at_idx" ON "penyesuaian_stok" ("created_at" DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "penyesuaian_stok_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"penyesuaian_id" integer NOT NULL REFERENCES "penyesuaian_stok"("id") ON DELETE cascade,
	"barang_id" integer NOT NULL REFERENCES "barang"("id") ON DELETE restrict,
	"quantity_delta" numeric(12, 2) NOT NULL,
	"note" text,
	"mutasi_id" integer REFERENCES "mutasi_stok"("id") ON DELETE restrict,
	CONSTRAINT "penyesuaian_stok_items_qty_nonzero" CHECK ("quantity_delta" <> 0),
	CONSTRAINT "penyesuaian_stok_items_doc_barang_uq" UNIQUE ("penyesuaian_id", "barang_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "penyesuaian_stok_items_penyesuaian_idx" ON "penyesuaian_stok_items" ("penyesuaian_id");
