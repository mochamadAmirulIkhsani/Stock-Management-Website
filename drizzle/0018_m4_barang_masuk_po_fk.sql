-- Milestone 4.3: Ensure FK constraints and partial indexes from barang_masuk
-- and barang_masuk_items to pesanan_pembelian / pesanan_pembelian_items.
-- Additive and idempotent for zero-data-loss upgrades from M3 / M4.2.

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
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "barang_masuk_po_idx"
  ON "barang_masuk" USING btree ("pesanan_pembelian_id")
  WHERE "pesanan_pembelian_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "barang_masuk_items_po_item_idx"
  ON "barang_masuk_items" USING btree ("pesanan_pembelian_item_id")
  WHERE "pesanan_pembelian_item_id" IS NOT NULL;
