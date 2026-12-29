CREATE TYPE "public"."mutasi_type" AS ENUM('MASUK', 'KELUAR', 'OPNAME', 'VOID');--> statement-breakpoint
CREATE TABLE "mutasi_stok" (
	"id" serial PRIMARY KEY NOT NULL,
	"barang_id" integer NOT NULL,
	"type" "mutasi_type" NOT NULL,
	"quantity_delta" numeric(12, 2) NOT NULL,
	"resulting_balance" numeric(12, 2) NOT NULL,
	"note" text,
	"dibuat_oleh" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD CONSTRAINT "mutasi_stok_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD CONSTRAINT "mutasi_stok_dibuat_oleh_users_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;