CREATE TABLE "barang" (
	"id" serial PRIMARY KEY NOT NULL,
	"kode_sku" text NOT NULL,
	"nama_barang" text NOT NULL,
	"kategori_id" integer,
	"satuan_id" integer NOT NULL,
	"sisa_stok" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"stok_minimum" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "barang_kode_sku_unique" UNIQUE("kode_sku")
);
--> statement-breakpoint
CREATE TABLE "kategori" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kategori_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "barang" ADD CONSTRAINT "barang_kategori_id_kategori_id_fk" FOREIGN KEY ("kategori_id") REFERENCES "public"."kategori"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barang" ADD CONSTRAINT "barang_satuan_id_satuan_id_fk" FOREIGN KEY ("satuan_id") REFERENCES "public"."satuan"("id") ON DELETE restrict ON UPDATE no action;