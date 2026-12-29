import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool } from "@/db";
import { runMigrations } from "@/db/migrate";
import { hashPassword } from "@/lib/password";
import { POST as postSetup } from "@/app/api/setup/route";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

async function applyMigrationsUpTo(testDb: TestDatabase, maxIdx: number) {
  const drizzleDir = path.resolve(process.cwd(), "drizzle");
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8")
  ) as { entries: Array<{ idx: number; tag: string; when: number }> };

  await testDb.pool.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await testDb.pool.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const targetEntries = journal.entries.filter((entry) => entry.idx <= maxIdx);
  for (const entry of targetEntries) {
    const sqlPath = path.join(drizzleDir, `${entry.tag}.sql`);
    const content = fs.readFileSync(sqlPath, "utf8");
    const statements = content
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await testDb.pool.query(stmt);
    }
    await testDb.pool.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
      [entry.tag, entry.when]
    );
  }
}

describe("M2.1 Zero-Data-Loss Upgrade Migration & Fresh Setup Provisioning (#44)", () => {
  describe("v1 (0000..0004) -> M2 upgrade", () => {
    let testDb: TestDatabase;

    beforeAll(async () => {
      delete process.env.DATABASE_URL;
      testDb = await startTestDatabase();
      process.env.DATABASE_URL = testDb.connectionString;
    });

    afterAll(async () => {
      await closePool();
      await testDb.cleanup();
      delete process.env.DATABASE_URL;
    });

    it("upgrades a populated v1 database idempotently with Gudang Utama, intact mutasi_stok, stok_gudang copy, numbering rules, and adjustment reasons", async () => {
      await applyMigrationsUpTo(testDb, 4);

      await testDb.pool.query(
        `INSERT INTO store_settings (business_name, address_contact, setup_completed_at)
         VALUES ('Toko v1 Upgrade M2', 'Jl. Merdeka 1', NOW())`
      );
      const adminRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO users (username, email, password_hash, role, is_active)
         VALUES ('admin_v1', 'admin@v1.id', $1, 'ADMIN', true)
         RETURNING id`,
        [hashPassword("AdminSandi123!")]
      );
      const adminId = adminRes.rows[0]!.id;

      const satRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
      );
      const b1Res = await testDb.pool.query<{ id: number }>(
        `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum, is_archived)
         VALUES ('V1-SKU-01', 'Kabel LAN 10m', $1, '25.50', '5.00', false)
         RETURNING id`,
        [satRes.rows[0]!.id]
      );
      const b2Res = await testDb.pool.query<{ id: number }>(
        `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum, is_archived)
         VALUES ('V1-SKU-02', 'Switch 8 Port', $1, '0.00', '2.00', true)
         RETURNING id`,
        [satRes.rows[0]!.id]
      );

      await testDb.pool.query(
        `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
         VALUES
           ($1, 'MASUK', '30.00', '30.00', 'Stok awal v1', $2),
           ($1, 'KELUAR', '-4.50', '25.50', 'Keluar v1', $2)`,
        [b1Res.rows[0]!.id, adminId]
      );

      // Run migrations twice to verify idempotency
      await runMigrations(testDb.connectionString);
      await runMigrations(testDb.connectionString);

      // Verify Gudang Utama provisioned as default
      const gudangRows = await testDb.pool.query<{
        id: number;
        kode_gudang: string;
        nama_gudang: string;
        is_default: boolean;
        is_archived: boolean;
      }>(`SELECT id, kode_gudang, nama_gudang, is_default, is_archived FROM gudang`);
      expect(gudangRows.rows).toHaveLength(1);
      expect(gudangRows.rows[0]).toMatchObject({
        kode_gudang: "GDG-UTAMA",
        nama_gudang: "Gudang Utama",
        is_default: true,
        is_archived: false,
      });
      const gudangUtamaId = gudangRows.rows[0]!.id;

      // Verify mutasi_stok rows backfilled to Gudang Utama with intact deltas/balances and null document_number
      const mutasiRows = await testDb.pool.query<{
        gudang_id: number;
        type: string;
        quantity_delta: string;
        resulting_balance: string;
        document_number: string | null;
      }>(`
        SELECT gudang_id, type, quantity_delta::text, resulting_balance::text, document_number
        FROM mutasi_stok
        ORDER BY id ASC
      `);
      expect(mutasiRows.rows).toEqual([
        {
          gudang_id: gudangUtamaId,
          type: "MASUK",
          quantity_delta: "30.00",
          resulting_balance: "30.00",
          document_number: null,
        },
        {
          gudang_id: gudangUtamaId,
          type: "KELUAR",
          quantity_delta: "-4.50",
          resulting_balance: "25.50",
          document_number: null,
        },
      ]);

      // Verify stok_gudang mirrors barang.sisa_stok and barang.stok_minimum verbatim
      const stokGudangRows = await testDb.pool.query<{
        gudang_id: number;
        barang_id: number;
        sisa_stok: string;
        stok_minimum: string | null;
      }>(`
        SELECT gudang_id, barang_id, sisa_stok::text, stok_minimum::text
        FROM stok_gudang
        ORDER BY barang_id ASC
      `);
      expect(stokGudangRows.rows).toEqual([
        {
          gudang_id: gudangUtamaId,
          barang_id: b1Res.rows[0]!.id,
          sisa_stok: "25.50",
          stok_minimum: "5.00",
        },
        {
          gudang_id: gudangUtamaId,
          barang_id: b2Res.rows[0]!.id,
          sisa_stok: "0.00",
          stok_minimum: "2.00",
        },
      ]);

      // Verify mutasi_type enum expanded
      const enumRows = await testDb.pool.query<{ enumlabel: string }>(`
        SELECT e.enumlabel
        FROM pg_enum e
        JOIN pg_type t ON e.enumtypid = t.oid
        WHERE t.typname = 'mutasi_type'
      `);
      const labels = enumRows.rows.map((r) => r.enumlabel);
      expect(labels).toEqual(
        expect.arrayContaining([
          "MASUK",
          "KELUAR",
          "OPNAME",
          "PENYESUAIAN",
          "TRANSFER_KELUAR",
          "TRANSFER_MASUK",
          "VOID",
        ])
      );

      // Verify 10 default numbering rules seeded
      const numRows = await testDb.pool.query<{ doc_type: string }>(
        `SELECT doc_type FROM document_numbering_config ORDER BY doc_type`
      );
      expect(numRows.rows.map((r) => r.doc_type).sort()).toEqual([
        "ADJ",
        "CUS",
        "INB",
        "OPN",
        "OUT",
        "PO",
        "PR",
        "RET",
        "SUP",
        "TRF",
      ]);

      // Verify 6 locked built-in adjustment reasons seeded
      const reasonRows = await testDb.pool.query<{
        name: string;
        is_system: boolean;
        is_active: boolean;
      }>(`SELECT name, is_system, is_active FROM adjustment_reasons ORDER BY id ASC`);
      expect(reasonRows.rows).toHaveLength(6);
      expect(reasonRows.rows.every((r) => r.is_system && r.is_active)).toBe(true);
      expect(reasonRows.rows.map((r) => r.name)).toEqual([
        "Rusak",
        "Kedaluwarsa",
        "Hilang / Susut",
        "Temuan Stok",
        "Koreksi Pencatatan",
        "Lainnya",
      ]);
    });
  });

  describe("M1 (0000..0006) -> M2 upgrade", () => {
    let testDb: TestDatabase;

    beforeAll(async () => {
      delete process.env.DATABASE_URL;
      testDb = await startTestDatabase();
      process.env.DATABASE_URL = testDb.connectionString;
    });

    afterAll(async () => {
      await closePool();
      await testDb.cleanup();
      delete process.env.DATABASE_URL;
    });

    it("upgrades a populated M1 database idempotently with zero data loss", async () => {
      await applyMigrationsUpTo(testDb, 6);

      const roleRes = await testDb.pool.query<{ id: number }>(
        `SELECT id FROM roles WHERE slug = 'super_admin'`
      );
      const userRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO users (username, email, password_hash, role_id, is_active)
         VALUES ('m1_admin', 'm1@toko.id', $1, $2, true)
         RETURNING id`,
        [hashPassword("AdminSandi123!"), roleRes.rows[0]!.id]
      );
      const satRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO satuan (name) VALUES ('dus') RETURNING id`
      );
      const barangRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum)
         VALUES ('M1-SKU-01', 'Air Mineral 600ml', $1, '14.00', '3.00')
         RETURNING id`,
        [satRes.rows[0]!.id]
      );
      await testDb.pool.query(
        `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
         VALUES ($1, 'MASUK', '14.00', '14.00', 'Masuk M1', $2)`,
        [barangRes.rows[0]!.id, userRes.rows[0]!.id]
      );

      await runMigrations(testDb.connectionString);
      await runMigrations(testDb.connectionString);

      const gudangRes = await testDb.pool.query<{ id: number; kode_gudang: string }>(
        `SELECT id, kode_gudang FROM gudang WHERE is_default = true`
      );
      expect(gudangRes.rows).toHaveLength(1);
      expect(gudangRes.rows[0]?.kode_gudang).toBe("GDG-UTAMA");

      const stokRes = await testDb.pool.query<{
        sisa_stok: string;
        stok_minimum: string;
      }>(
        `SELECT sisa_stok::text, stok_minimum::text FROM stok_gudang WHERE barang_id = $1`,
        [barangRes.rows[0]!.id]
      );
      expect(stokRes.rows).toEqual([{ sisa_stok: "14.00", stok_minimum: "3.00" }]);

      const mutasiRes = await testDb.pool.query<{
        gudang_id: number;
        document_number: string | null;
      }>(`SELECT gudang_id, document_number FROM mutasi_stok WHERE barang_id = $1`, [
        barangRes.rows[0]!.id,
      ]);
      expect(mutasiRes.rows).toEqual([
        { gudang_id: gudangRes.rows[0]!.id, document_number: null },
      ]);
    });
  });

  describe("Fresh /setup provisioning", () => {
    let testDb: TestDatabase;

    beforeAll(async () => {
      delete process.env.DATABASE_URL;
      testDb = await startTestDatabase();
      process.env.DATABASE_URL = testDb.connectionString;
      await runMigrations(testDb.connectionString);
    });

    afterAll(async () => {
      await closePool();
      await testDb.cleanup();
      delete process.env.DATABASE_URL;
    });

    it("provisions Gudang Utama, 10 default numbering rules, and 6 locked adjustment reasons on /setup even from empty tables", async () => {
      await testDb.pool.query(
        `TRUNCATE TABLE store_settings, users, satuan, stok_gudang, lokasi_gudang, zona_gudang, gudang, document_numbering_counters, document_numbering_config, adjustment_reasons RESTART IDENTITY CASCADE`
      );

      const formData = new FormData();
      formData.set("businessName", "Toko Baru M2");
      formData.set("username", "superadmin");
      formData.set("email", "super@tokobaru.id");
      formData.set("password", "SandiKuat123!");

      const res = await postSetup(
        new Request("http://localhost/api/setup", {
          method: "POST",
          body: formData,
        })
      );
      expect(res.status).toBe(201);

      const gudangRows = await testDb.pool.query<{
        kode_gudang: string;
        nama_gudang: string;
        is_default: boolean;
      }>(`SELECT kode_gudang, nama_gudang, is_default FROM gudang`);
      expect(gudangRows.rows).toEqual([
        {
          kode_gudang: "GDG-UTAMA",
          nama_gudang: "Gudang Utama",
          is_default: true,
        },
      ]);

      const numCount = await testDb.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM document_numbering_config`
      );
      expect(numCount.rows[0]?.count).toBe("10");

      const reasonCount = await testDb.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM adjustment_reasons WHERE is_system = true AND is_active = true`
      );
      expect(reasonCount.rows[0]?.count).toBe("6");
    });
  });
});
