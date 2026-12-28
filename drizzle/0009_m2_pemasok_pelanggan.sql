CREATE TABLE IF NOT EXISTS "pemasok" (
	"id" serial PRIMARY KEY NOT NULL,
	"kode_pemasok" text NOT NULL,
	"nama_pemasok" text NOT NULL,
	"contact_person" text,
	"phone" text,
	"email" text,
	"address" text,
	"npwp" text,
	"payment_terms_days" integer,
	"notes" text,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pemasok_payment_terms_days_non_negative" CHECK ("payment_terms_days" IS NULL OR "payment_terms_days" >= 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pemasok_kode_pemasok_lower_uq" ON "pemasok" (lower("kode_pemasok"));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pelanggan" (
	"id" serial PRIMARY KEY NOT NULL,
	"kode_pelanggan" text NOT NULL,
	"nama_pelanggan" text NOT NULL,
	"tipe_pelanggan" text,
	"contact_person" text,
	"phone" text,
	"email" text,
	"address" text,
	"npwp" text,
	"notes" text,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pelanggan_tipe_pelanggan_valid" CHECK ("tipe_pelanggan" IS NULL OR "tipe_pelanggan" IN ('RETAIL', 'GROSIR', 'DISTRIBUTOR', 'LAINNYA'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pelanggan_kode_pelanggan_lower_uq" ON "pelanggan" (lower("kode_pelanggan"));
