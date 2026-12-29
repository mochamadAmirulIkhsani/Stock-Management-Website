CREATE TABLE IF NOT EXISTS "stok_opname" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_number" text NOT NULL,
	"gudang_id" integer NOT NULL,
	"zona_id" integer,
	"kategori_id" integer,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"notes" text,
	"void_note" text,
	"dibuat_oleh" integer NOT NULL,
	"difinalisasi_oleh" integer,
	"dibatalkan_oleh" integer,
	"divoid_oleh" integer,
	"snapshot_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finalized_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stok_opname_document_number_unique" UNIQUE("document_number"),
	CONSTRAINT "stok_opname_status_valid" CHECK ("status" IN ('DRAFT', 'SELESAI', 'DIBATALKAN', 'VOID'))
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_gudang_id_gudang_id_fk" FOREIGN KEY ("gudang_id") REFERENCES "public"."gudang"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_zona_id_zona_gudang_id_fk" FOREIGN KEY ("zona_id") REFERENCES "public"."zona_gudang"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_kategori_id_kategori_id_fk" FOREIGN KEY ("kategori_id") REFERENCES "public"."kategori"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_dibuat_oleh_users_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_difinalisasi_oleh_users_id_fk" FOREIGN KEY ("difinalisasi_oleh") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_dibatalkan_oleh_users_id_fk" FOREIGN KEY ("dibatalkan_oleh") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_divoid_oleh_users_id_fk" FOREIGN KEY ("divoid_oleh") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stok_opname_gudang_status_idx" ON "stok_opname" ("gudang_id", "status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stok_opname_created_at_idx" ON "stok_opname" ("created_at" DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stok_opname_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"stok_opname_id" integer NOT NULL,
	"barang_id" integer NOT NULL,
	"lokasi_id" integer,
	"system_stok_snapshot" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"snapshot_last_mutasi_id" integer,
	"counted_stok" numeric(12, 2),
	"variance" numeric(12, 2),
	"notes" text,
	"mutasi_stok_id" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stok_opname_items_counted_stok_non_negative" CHECK ("counted_stok" IS NULL OR "counted_stok" >= 0)
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname_items" ADD CONSTRAINT "stok_opname_items_stok_opname_id_stok_opname_id_fk" FOREIGN KEY ("stok_opname_id") REFERENCES "public"."stok_opname"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname_items" ADD CONSTRAINT "stok_opname_items_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname_items" ADD CONSTRAINT "stok_opname_items_lokasi_id_lokasi_gudang_id_fk" FOREIGN KEY ("lokasi_id") REFERENCES "public"."lokasi_gudang"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stok_opname_items" ADD CONSTRAINT "stok_opname_items_mutasi_stok_id_mutasi_stok_id_fk" FOREIGN KEY ("mutasi_stok_id") REFERENCES "public"."mutasi_stok"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "stok_opname_items_opname_barang_uq" ON "stok_opname_items" ("stok_opname_id", "barang_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stok_opname_items_opname_id_idx" ON "stok_opname_items" ("stok_opname_id");
