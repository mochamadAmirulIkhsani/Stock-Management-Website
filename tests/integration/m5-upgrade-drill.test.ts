import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closePool } from "@/db";
import { runMigrations } from "@/db/migrate";
import { hashPassword } from "@/lib/password";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { GET as sisaStokReportGet } from "@/app/api/laporan/sisa-stok/route";
import { GET as valuasiReportGet } from "@/app/api/laporan/valuasi-stok/route";
import { GET as logAktivitasGet } from "@/app/api/log-aktivitas/route";
import { GET as notifikasiGet } from "@/app/api/notifikasi/route";
import { GET as notifikasiSettingsGet } from "@/app/api/pengaturan/notifikasi/route";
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

  const entries = journal.entries.filter((entry) => entry.idx <= maxIdx);
  for (const entry of entries) {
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

function extractCookiePair(res: Response): string {
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0] ?? "";
}

async function verifyM5SchemaAndDefaults(
  testDb: TestDatabase,
  adminCookie: string
) {
  // 1. Verify M5 notification tables exist
  const tablesRes = await testDb.pool.query<{ tablename: string }>(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN ('notifications', 'notification_alert_states', 'user_notification_preferences')
  `);
  expect(tablesRes.rows.map((r) => r.tablename).sort()).toEqual([
    "notification_alert_states",
    "notifications",
    "user_notification_preferences",
  ]);

  // 2. Verify notifikasi default seeded idempotently
  const notifikasiSetting = await testDb.pool.query<{
    value: Record<string, unknown>;
  }>(`SELECT value FROM system_settings WHERE key = 'notifikasi'`);
  expect(notifikasiSetting.rows[0]?.value).toEqual({
    lowStock: true,
    approval: true,
    operational: true,
    security: true,
  });

  // 3. Verify keamanan.auditRetention default seeded idempotently
  const keamananSetting = await testDb.pool.query<{
    value: Record<string, unknown>;
  }>(`SELECT value FROM system_settings WHERE key = 'keamanan'`);
  expect(keamananSetting.rows[0]?.value?.auditRetention).toBe("PERMANENT");

  // 4. Verify M5 API endpoints respond 200 OK on upgraded Client Instance
  const dashRes = await dashboardGet(
    new Request("http://localhost:3000/api/dashboard", {
      headers: { cookie: adminCookie },
    })
  );
  expect(dashRes.status).toBe(200);
  const dashJson = await dashRes.json();
  expect(Array.isArray(dashJson.warehouses)).toBe(true);
  expect(Array.isArray(dashJson.stockTrend?.points)).toBe(true);
  expect(dashJson.secondaryChart).toBeDefined();

  const notifRes = await notifikasiGet(
    new Request("http://localhost:3000/api/notifikasi", {
      headers: { cookie: adminCookie },
    })
  );
  expect(notifRes.status).toBe(200);

  const notifSettingsRes = await notifikasiSettingsGet(
    new Request("http://localhost:3000/api/pengaturan/notifikasi", {
      headers: { cookie: adminCookie },
    })
  );
  expect(notifSettingsRes.status).toBe(200);
  const notifSettingsJson = await notifSettingsRes.json();
  expect(notifSettingsJson.settings ?? notifSettingsJson).toMatchObject({
    lowStock: true,
    approval: true,
    operational: true,
    security: true,
  });
}

describe("Milestone 5 Release Gate: Zero-Data-Loss Upgrade Drills (v1 -> M5 & M4 -> M5) (#73)", () => {
  let activeDb: TestDatabase | null = null;

  afterEach(async () => {
    await closePool();
    delete process.env.DATABASE_URL;
    if (activeDb) {
      await activeDb.cleanup();
      activeDb = null;
    }
  });

  it("upgrades a populated v1 (0000..0004) Client Instance directly to M5 (0000..0021) with zero data loss, audit stream backfill, and idempotency", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m5-v1-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 4);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, setup_completed_at)
       VALUES ('Toko Grosir v1 ke M5', '/api/uploads/v1-m5.png', 'Jl. Nusantara No. 1, Jakarta', NOW())`
    );

    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_m5_admin', 'v1-m5@drill.id', $1, 'ADMIN', true)
       RETURNING id`,
      [hashPassword("admin123")]
    );
    const adminId = adminRes.rows[0].id;

    await activeDb.pool.query(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_m5_staff', 'v1-m5-staff@drill.id', $1, 'STAF', true)`,
      [hashPassword("staff123")]
    );

    const satPcs = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const katMinuman = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );

    const kopiRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-M5-KOPI', 'Kopi Bubuk v1 M5', $1, $2, '15.00', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES
         ($1, 'MASUK', '20.00', '20.00', 'Masuk awal v1', $2),
         ($1, 'KELUAR', '-5.00', '15.00', 'Keluar awal v1', $2)`,
      [kopiRes.rows[0].id, adminId]
    );

    // Seed pre-M5 audit_log entries across different categories to verify stream backfill
    await activeDb.pool.query(
      `INSERT INTO audit_log (action, actor_user_id, actor_username, details)
       VALUES
         ('LOGIN_SUCCESS', $1, 'v1_m5_admin', 'Login v1'),
         ('STOK_OPNAME', $1, 'v1_m5_admin', 'Opname v1'),
         ('SETTINGS_UPDATE', $1, 'v1_m5_admin', 'Ubah pengaturan v1'),
         ('PASSWORD_RESET', NULL, 'CLI (admin:reset-password)', 'Reset CLI v1')`,
      [adminId]
    );

    // Run full M5 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    // Verify all v1 data preserved intact
    const barangRow = await activeDb.pool.query<{
      kode_sku: string;
      sisa_stok: string;
    }>(`SELECT kode_sku, sisa_stok::text FROM barang WHERE id = $1`, [
      kopiRes.rows[0].id,
    ]);
    expect(barangRow.rows[0]).toEqual({
      kode_sku: "V1-M5-KOPI",
      sisa_stok: "15.00",
    });

    const histMutasi = await activeDb.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM mutasi_stok WHERE barang_id = $1`,
      [kopiRes.rows[0].id]
    );
    expect(Number(histMutasi.rows[0].count)).toBe(2);

    // Verify audit_log stream backfills (0020)
    const auditRows = await activeDb.pool.query<{
      action: string;
      actor_username: string;
      stream: string;
    }>(
      `SELECT action, actor_username, stream FROM audit_log ORDER BY id ASC`
    );
    const byAction = Object.fromEntries(
      auditRows.rows.map((r) => [`${r.action}:${r.actor_username}`, r.stream])
    );
    expect(byAction["LOGIN_SUCCESS:v1_m5_admin"]).toBe("USER_ACTIVITY");
    expect(byAction["STOK_OPNAME:v1_m5_admin"]).toBe("INVENTORY_CHANGE");
    expect(byAction["SETTINGS_UPDATE:v1_m5_admin"]).toBe("SYSTEM");
    expect(byAction["PASSWORD_RESET:CLI (admin:reset-password)"]).toBe("SYSTEM");

    // Login as migrated v1 admin (now Super Admin)
    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_m5_admin", password: "admin123" }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyM5SchemaAndDefaults(activeDb, adminCookie);

    // Verify Laporan Sisa Stok reflects migrated v1 item
    const reportRes = await sisaStokReportGet(
      new Request("http://localhost:3000/api/laporan/sisa-stok", {
        headers: { cookie: adminCookie },
      })
    );
    expect(reportRes.status).toBe(200);
    const reportJson = await reportRes.json();
    expect(
      reportJson.items.some((r: { kodeSku: string }) => r.kodeSku === "V1-M5-KOPI")
    ).toBe(true);

    // Verify Log Aktivitas stream API returns backfilled entries
    const invLogRes = await logAktivitasGet(
      new Request("http://localhost:3000/api/log-aktivitas?stream=inventaris", {
        headers: { cookie: adminCookie },
      })
    );
    expect(invLogRes.status).toBe(200);
    const invLogJson = await invLogRes.json();
    expect(
      invLogJson.items.some((r: { action: string }) => r.action === "STOK_OPNAME")
    ).toBe(true);
  });

  it("upgrades a populated M4 (0000..0019) Client Instance to M5 (0000..0021) with zero data loss, 4-stream backfill, and idempotency", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m5-m4-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 19);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, npwp, setup_completed_at)
       VALUES ('PT Distribusi M4 ke M5', '/api/uploads/m4-m5.png', 'Jl. Sudirman No. 12, Surabaya', '01.234.567.8-901.000', NOW())`
    );

    const superRole = await activeDb.pool.query<{ id: number }>(
      `SELECT id FROM roles WHERE slug = 'super_admin'`
    );
    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
       VALUES ('m4_m5_super', 'm4-m5@drill.id', 'Super M4', $1, $2, true)
       RETURNING id`,
      [hashPassword("SuperSandi123!"), superRole.rows[0].id]
    );
    const adminId = adminRes.rows[0].id;

    const defaultGudang = await activeDb.pool.query<{ id: number }>(
      `SELECT id FROM gudang WHERE is_default = true LIMIT 1`
    );
    const gudangUtamaId = defaultGudang.rows[0].id;

    const satPcs = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const katMinuman = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );
    const supRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO pemasok (kode_pemasok, nama_pemasok)
       VALUES ('SUP-M4-01', 'PT Pemasok Historis M4')
       RETURNING id`
    );
    const kopiRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('M4-M5-KOPI', 'Kopi Arabika M4', $1, $2, '10.00', '2.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO stok_gudang (gudang_id, barang_id, sisa_stok, stok_minimum, biaya_rata_rata, nilai_persediaan)
       VALUES ($1, $2, '10.00', '2.00', '22000.0000', '220000.00')`,
      [gudangUtamaId, kopiRes.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO barang_masuk (document_number, gudang_id, source_type, pemasok_id, status, created_by, posted_by, posted_at)
       VALUES ('INB-202612-0001', $1, 'LANGSUNG', $2, 'TERPOSTING', $3, $3, NOW())`,
      [gudangUtamaId, supRes.rows[0].id, adminId]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (gudang_id, barang_id, type, quantity_delta, resulting_balance, unit_cost, total_cost_delta, resulting_unit_cost, resulting_total_value, document_number, note, dibuat_oleh)
       VALUES ($1, $2, 'MASUK', '10.00', '10.00', '22000.0000', '220000.00', '22000.0000', '220000.00', 'INB-202612-0001', 'Historical M4 INB', $3)`,
      [gudangUtamaId, kopiRes.rows[0].id, adminId]
    );

    // Seed pre-M5 audit_log entries across all 4 streams
    await activeDb.pool.query(
      `INSERT INTO audit_log (action, actor_user_id, actor_username, details)
       VALUES
         ('LOGIN_SUCCESS', $1, 'm4_m5_super', 'Login M4'),
         ('BARANG_CREATE', $1, 'm4_m5_super', 'Buat barang M4'),
         ('PO_CREATE', $1, 'm4_m5_super', 'Buat PO M4'),
         ('SETTINGS_UPDATE', $1, 'm4_m5_super', 'Ubah pengaturan M4')`,
      [adminId]
    );

    // Run full M5 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    // Verify M4 MWA valuation preserved untouched
    const sgAfter = await activeDb.pool.query<{
      sisa_stok: string;
      biaya_rata_rata: string;
      nilai_persediaan: string;
    }>(
      `SELECT sisa_stok::text, biaya_rata_rata::text, nilai_persediaan::text
       FROM stok_gudang WHERE barang_id = $1`,
      [kopiRes.rows[0].id]
    );
    expect(sgAfter.rows[0]).toEqual({
      sisa_stok: "10.00",
      biaya_rata_rata: "22000.0000",
      nilai_persediaan: "220000.00",
    });

    // Verify all 4 audit streams backfilled properly
    const auditRows = await activeDb.pool.query<{
      action: string;
      stream: string;
    }>(`SELECT action, stream FROM audit_log`);
    const byAction = Object.fromEntries(
      auditRows.rows.map((r) => [r.action, r.stream])
    );
    expect(byAction["LOGIN_SUCCESS"]).toBe("USER_ACTIVITY");
    expect(byAction["BARANG_CREATE"]).toBe("INVENTORY_CHANGE");
    expect(byAction["PO_CREATE"]).toBe("OPERATIONAL_DOCUMENT");
    expect(byAction["SETTINGS_UPDATE"]).toBe("SYSTEM");

    // Login as Super Admin
    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identifier: "m4_m5_super",
          password: "SuperSandi123!",
        }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyM5SchemaAndDefaults(activeDb, adminCookie);

    // Verify Laporan Valuasi Stok reflects preserved M4 MWA data
    const valRes = await valuasiReportGet(
      new Request("http://localhost:3000/api/laporan/valuasi-stok", {
        headers: { cookie: adminCookie },
      })
    );
    expect(valRes.status).toBe(200);
    const valJson = await valRes.json();
    const kopiRow = valJson.items.find(
      (r: { kodeSku: string }) => r.kodeSku === "M4-M5-KOPI"
    );
    expect(kopiRow).toBeDefined();
    expect(Number(kopiRow.nilaiPersediaan)).toBe(220000);

    // Verify Log Dokumen Operasional returns backfilled PO_CREATE
    const docLogRes = await logAktivitasGet(
      new Request("http://localhost:3000/api/log-aktivitas?stream=dokumen", {
        headers: { cookie: adminCookie },
      })
    );
    expect(docLogRes.status).toBe(200);
    const docLogJson = await docLogRes.json();
    expect(
      docLogJson.items.some((r: { action: string }) => r.action === "PO_CREATE")
    ).toBe(true);
  });
});
