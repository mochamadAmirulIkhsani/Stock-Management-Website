CREATE TABLE IF NOT EXISTS "transfer_stok" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL,
	"source_gudang_id" integer NOT NULL,
	"dest_gudang_id" integer NOT NULL,
	"mode" text DEFAULT 'DUA_TAHAP' NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"notes" text,
	"created_by" integer NOT NULL,
	"dispatched_by" integer,
	"dispatched_at" timestamp with time zone,
	"received_by" integer,
	"received_at" timestamp with time zone,
	"cancelled_by" integer,
	"cancelled_at" timestamp with time zone,
	"cancel_note" text,
	"voided_by" integer,
	"voided_at" timestamp with time zone,
	"void_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_stok_document_number_unique" UNIQUE("document_number"),
	CONSTRAINT "transfer_stok_distinct_gudang" CHECK ("source_gudang_id" <> "dest_gudang_id"),
	CONSTRAINT "transfer_stok_mode_valid" CHECK ("mode" IN ('DUA_TAHAP', 'TERIMA_LANGSUNG')),
	CONSTRAINT "transfer_stok_status_valid" CHECK ("status" IN ('DRAFT', 'DALAM_PERJALANAN', 'DITERIMA', 'DIBATALKAN', 'VOID')),
	CONSTRAINT "transfer_stok_source_gudang_id_gudang_id_fk" FOREIGN KEY ("source_gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_dest_gudang_id_gudang_id_fk" FOREIGN KEY ("dest_gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_dispatched_by_users_id_fk" FOREIGN KEY ("dispatched_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfer_stok_status_idx" ON "transfer_stok" ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfer_stok_source_gudang_idx" ON "transfer_stok" ("source_gudang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfer_stok_dest_gudang_idx" ON "transfer_stok" ("dest_gudang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfer_stok_created_at_idx" ON "transfer_stok" ("created_at" DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "transfer_stok_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"transfer_stok_id" integer NOT NULL,
	"barang_id" integer NOT NULL,
	"quantity" numeric(12, 2) NOT NULL,
	"notes" text,
	"mutasi_keluar_id" integer,
	"mutasi_masuk_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_stok_items_quantity_positive" CHECK ("quantity" > 0),
	CONSTRAINT "transfer_stok_items_transfer_stok_id_fk" FOREIGN KEY ("transfer_stok_id") REFERENCES "public"."transfer_stok"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "transfer_stok_items_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_items_mutasi_keluar_id_fk" FOREIGN KEY ("mutasi_keluar_id") REFERENCES "public"."mutasi_stok"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "transfer_stok_items_mutasi_masuk_id_fk" FOREIGN KEY ("mutasi_masuk_id") REFERENCES "public"."mutasi_stok"("id") ON DELETE restrict ON UPDATE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "transfer_stok_items_doc_barang_uq" ON "transfer_stok_items" ("transfer_stok_id", "barang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transfer_stok_items_barang_idx" ON "transfer_stok_items" ("barang_id");
