-- Milestone 4.2: Permintaan Pembelian (PR), Pesanan Pembelian (PO),
-- and line-level PR -> PO split/merge conversion tracking.
-- Additive and idempotent for zero-data-loss upgrades from v1 / M3 / M4.1.

CREATE TABLE IF NOT EXISTS "permintaan_pembelian" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL UNIQUE,
	"gudang_id" integer NOT NULL REFERENCES "gudang"("id") ON DELETE restrict,
	"needed_by_date" timestamp with time zone,
	"suggested_pemasok_id" integer REFERENCES "pemasok"("id") ON DELETE restrict,
	"notes" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE restrict,
	"submitted_by" integer REFERENCES "users"("id") ON DELETE set null,
	"submitted_at" timestamp with time zone,
	"approved_by" integer REFERENCES "users"("id") ON DELETE set null,
	"approved_at" timestamp with time zone,
	"cancelled_by" integer REFERENCES "users"("id") ON DELETE set null,
	"cancelled_at" timestamp with time zone,
	"cancel_note" text,
	"rejected_reason" text,
	"revision_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "permintaan_pembelian_status_valid" CHECK ("status" IN (
		'DRAFT',
		'MENUNGGU_PERSETUJUAN',
		'DISETUJUI',
		'DITOLAK',
		'DIKONVERSI_SEBAGIAN',
		'DIKONVERSI',
		'DIBATALKAN'
	))
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "permintaan_pembelian_status_idx"
  ON "permintaan_pembelian" ("status", "created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "permintaan_pembelian_gudang_idx"
  ON "permintaan_pembelian" ("gudang_id", "status");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "permintaan_pembelian_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"permintaan_pembelian_id" integer NOT NULL REFERENCES "permintaan_pembelian"("id") ON DELETE cascade,
	"barang_id" integer NOT NULL REFERENCES "barang"("id") ON DELETE restrict,
	"quantity_requested" numeric(12, 2) NOT NULL,
	"quantity_converted" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"estimated_unit_price" numeric(18, 4),
	"notes" text,
	CONSTRAINT "pr_items_qty_requested_positive" CHECK ("quantity_requested" > 0),
	CONSTRAINT "pr_items_qty_converted_valid" CHECK ("quantity_converted" >= 0 AND "quantity_converted" <= "quantity_requested"),
	CONSTRAINT "pr_items_est_price_non_negative" CHECK ("estimated_unit_price" IS NULL OR "estimated_unit_price" >= 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "pr_items_pr_idx"
  ON "permintaan_pembelian_items" ("permintaan_pembelian_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pr_items_barang_idx"
  ON "permintaan_pembelian_items" ("barang_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pesanan_pembelian" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL UNIQUE,
	"pemasok_id" integer NOT NULL REFERENCES "pemasok"("id") ON DELETE restrict,
	"gudang_id" integer NOT NULL REFERENCES "gudang"("id") ON DELETE restrict,
	"po_date" timestamp with time zone DEFAULT now() NOT NULL,
	"expected_date" timestamp with time zone NOT NULL,
	"payment_terms_days" integer DEFAULT 0 NOT NULL,
	"ppn_percent" numeric(5, 2) DEFAULT '0.00' NOT NULL,
	"subtotal_net" numeric(18, 2) DEFAULT '0.00' NOT NULL,
	"ppn_amount" numeric(18, 2) DEFAULT '0.00' NOT NULL,
	"grand_total" numeric(18, 2) DEFAULT '0.00' NOT NULL,
	"notes" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"is_short_closed" boolean DEFAULT false NOT NULL,
	"short_close_note" text,
	"short_closed_by" integer REFERENCES "users"("id") ON DELETE set null,
	"short_closed_at" timestamp with time zone,
	"created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE restrict,
	"submitted_by" integer REFERENCES "users"("id") ON DELETE set null,
	"submitted_at" timestamp with time zone,
	"approved_by" integer REFERENCES "users"("id") ON DELETE set null,
	"approved_at" timestamp with time zone,
	"issued_at" timestamp with time zone,
	"cancelled_by" integer REFERENCES "users"("id") ON DELETE set null,
	"cancelled_at" timestamp with time zone,
	"cancel_note" text,
	"rejected_reason" text,
	"revision_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pesanan_pembelian_status_valid" CHECK ("status" IN (
		'DRAFT',
		'MENUNGGU_PERSETUJUAN',
		'DITOLAK',
		'DITERBITKAN',
		'DITERIMA_SEBAGIAN',
		'SELESAI',
		'DIBATALKAN'
	)),
	CONSTRAINT "pesanan_pembelian_payment_terms_valid" CHECK ("payment_terms_days" >= 0 AND "payment_terms_days" <= 365),
	CONSTRAINT "pesanan_pembelian_ppn_valid" CHECK ("ppn_percent" >= 0 AND "ppn_percent" <= 100),
	CONSTRAINT "pesanan_pembelian_totals_non_negative" CHECK ("subtotal_net" >= 0 AND "ppn_amount" >= 0 AND "grand_total" >= 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "pesanan_pembelian_status_idx"
  ON "pesanan_pembelian" ("status", "po_date" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pesanan_pembelian_pemasok_idx"
  ON "pesanan_pembelian" ("pemasok_id", "po_date" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pesanan_pembelian_gudang_idx"
  ON "pesanan_pembelian" ("gudang_id", "status");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pesanan_pembelian_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"pesanan_pembelian_id" integer NOT NULL REFERENCES "pesanan_pembelian"("id") ON DELETE cascade,
	"barang_id" integer NOT NULL REFERENCES "barang"("id") ON DELETE restrict,
	"quantity_ordered" numeric(12, 2) NOT NULL,
	"quantity_received" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"quantity_returned" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"unit_price" numeric(18, 4) NOT NULL,
	"discount_type" text DEFAULT 'NONE' NOT NULL,
	"discount_value" numeric(18, 2) DEFAULT '0.00' NOT NULL,
	"net_unit_price" numeric(18, 4) NOT NULL,
	"line_subtotal_net" numeric(18, 2) NOT NULL,
	"notes" text,
	CONSTRAINT "po_items_qty_ordered_positive" CHECK ("quantity_ordered" > 0),
	CONSTRAINT "po_items_qty_received_valid" CHECK ("quantity_received" >= 0 AND "quantity_received" <= "quantity_ordered"),
	CONSTRAINT "po_items_qty_returned_valid" CHECK ("quantity_returned" >= 0),
	CONSTRAINT "po_items_discount_type_valid" CHECK ("discount_type" IN ('NONE', 'PERCENT', 'NOMINAL')),
	CONSTRAINT "po_items_prices_non_negative" CHECK ("unit_price" >= 0 AND "discount_value" >= 0 AND "net_unit_price" >= 0 AND "line_subtotal_net" >= 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "po_items_po_idx"
  ON "pesanan_pembelian_items" ("pesanan_pembelian_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "po_items_barang_idx"
  ON "pesanan_pembelian_items" ("barang_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pr_po_conversions" (
	"id" serial PRIMARY KEY NOT NULL,
	"permintaan_pembelian_item_id" integer NOT NULL REFERENCES "permintaan_pembelian_items"("id") ON DELETE restrict,
	"pesanan_pembelian_item_id" integer NOT NULL REFERENCES "pesanan_pembelian_items"("id") ON DELETE cascade,
	"quantity_converted" numeric(12, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pr_po_conversions_qty_positive" CHECK ("quantity_converted" > 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "pr_po_conversions_pr_item_idx"
  ON "pr_po_conversions" ("permintaan_pembelian_item_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pr_po_conversions_po_item_idx"
  ON "pr_po_conversions" ("pesanan_pembelian_item_id");--> statement-breakpoint

-- Attach FKs from pre-existing M3 barang_masuk columns to pesanan_pembelian (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'barang_masuk_pesanan_pembelian_id_fk'
  ) THEN
    ALTER TABLE "barang_masuk"
      ADD CONSTRAINT "barang_masuk_pesanan_pembelian_id_fk"
      FOREIGN KEY ("pesanan_pembelian_id")
      REFERENCES "pesanan_pembelian"("id")
      ON DELETE restrict;
  END IF;
END $$;--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'barang_masuk_items_pesanan_pembelian_item_id_fk'
  ) THEN
    ALTER TABLE "barang_masuk_items"
      ADD CONSTRAINT "barang_masuk_items_pesanan_pembelian_item_id_fk"
      FOREIGN KEY ("pesanan_pembelian_item_id")
      REFERENCES "pesanan_pembelian_items"("id")
      ON DELETE restrict;
  END IF;
END $$;
