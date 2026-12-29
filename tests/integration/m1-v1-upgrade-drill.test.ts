import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool } from "@/db";
import { runMigrations } from "@/db/migrate";
import { hashPassword } from "@/lib/password";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { GET as barangGet } from "@/app/api/barang/route";
import { GET as mutasiGet } from "@/app/api/mutasi-stok/route";
import { GET as rolesGet } from "@/app/api/roles/route";
import { GET as auditLogsGet } from "@/app/api/admin/audit-logs/route";
import { GET as umumGet } from "@/app/api/pengaturan/umum/route";
import { GET as profilUsahaGet } from "@/app/api/pengaturan/profil-usaha/route";
import { GET as keamananGet } from "@/app/api/pengaturan/keamanan/route";
import { POST as kategoriPost } from "@/app/api/kategori/route";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

async function applyV1MigrationsOnly(testDb: TestDatabase) {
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

  const v1Entries = journal.entries.filter((entry) => entry.idx <= 4);
  for (const entry of v1Entries) {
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

describe("Milestone 1 Release Gate: End-to-End v1 -> M1 Upgrade Migration Drill (#42)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "m1-upgrade-drill-secret";
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("upgrades a fully populated v1 Client Instance to Milestone 1 with zero data loss and working RBAC/Settings APIs", async () => {
    // 1. Provision realistic v1 schema (0000..0004 only)
    await applyV1MigrationsOnly(testDb);

    // 2. Seed realistic v1 Client Instance data
    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, setup_completed_at)
       VALUES ('Toko Grosir Makmur v1', '/api/uploads/v1-logo.png', 'Jl. Sudirman No. 12, Surabaya', NOW())`
    );

    const adminHash = hashPassword("admin123"); // Deliberately simple v1 password to verify prospective policy
    const stafHash = hashPassword("staf123");
    const inactiveHash = hashPassword("nonaktif123");

    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_admin', 'v1-admin@makmur.id', $1, 'ADMIN', true)
       RETURNING id`,
      [adminHash]
    );
    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_staf', 'v1-staf@makmur.id', $1, 'STAF', true)
       RETURNING id`,
      [stafHash]
    );
    await testDb.pool.query(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_nonaktif', 'v1-nonaktif@makmur.id', $1, 'STAF', false)`,
      [inactiveHash]
    );

    const adminId = adminRes.rows[0].id;
    const stafId = stafRes.rows[0].id;

    const satPcsRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const satDusRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('dus') RETURNING id`
    );
    const katMinumanRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );
    const katSembakoRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Sembako') RETURNING id`
    );

    const kopiRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-KOPI-01', 'Kopi Bubuk Kapal 200g', $1, $2, '18.50', '5.00', false)
       RETURNING id`,
      [katMinumanRes.rows[0].id, satPcsRes.rows[0].id]
    );
    const berasRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-BERAS-02', 'Beras Premium 5kg', $1, $2, '2.00', '5.00', false)
       RETURNING id`,
      [katSembakoRes.rows[0].id, satDusRes.rows[0].id]
    );

    const kopiId = kopiRes.rows[0].id;
    const berasId = berasRes.rows[0].id;

    const masukRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES ($1, 'MASUK', '20.00', '20.00', 'Penerimaan awal v1', $2)
       RETURNING id`,
      [kopiId, stafId]
    );
    const keluarRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES ($1, 'KELUAR', '-3.00', '17.00', 'Penjualan v1', $2)
       RETURNING id`,
      [kopiId, stafId]
    );
    await testDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh, reference_mutasi_id)
       VALUES ($1, 'VOID', '3.00', '20.00', 'Salah input v1', $2, $3)`,
      [kopiId, adminId, keluarRes.rows[0].id]
    );
    await testDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES ($1, 'OPNAME', '-1.50', '18.50', 'Opname bulanan v1', $2)`,
      [kopiId, adminId]
    );
    await testDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES ($1, 'MASUK', '2.00', '2.00', 'Stok beras v1', $2)`,
      [berasId, stafId]
    );

    await testDb.pool.query(
      `INSERT INTO audit_log (actor_user_id, actor_username, action, target_user_id, target_username, details)
       VALUES
         ($1, 'v1_admin', 'SETUP_COMPLETE', NULL, NULL, 'Toko Grosir Makmur v1'),
         ($1, 'v1_admin', 'MUTASI_VOID', $2, 'v1_staf', $3)`,
      [adminId, stafId, `Void mutasi #${masukRes.rows[0].id}`]
    );

    // 3. Execute Milestone 1 upgrade migrations twice (upgrade + idempotency)
    await runMigrations(testDb.connectionString);
    await runMigrations(testDb.connectionString);

    // 4. Verify database-level zero data loss
    const upgradedUsers = await testDb.pool.query<{
      username: string;
      role_slug: string;
      role_name: string;
      is_active: boolean;
    }>(`
      SELECT u.username, r.slug AS role_slug, r.name AS role_name, u.is_active
      FROM users u
      INNER JOIN roles r ON r.id = u.role_id
      ORDER BY u.id
    `);
    expect(upgradedUsers.rows).toEqual([
      { username: "v1_admin", role_slug: "super_admin", role_name: "Super Admin", is_active: true },
      { username: "v1_staf", role_slug: "warehouse_staff", role_name: "Staf Gudang", is_active: true },
      { username: "v1_nonaktif", role_slug: "warehouse_staff", role_name: "Staf Gudang", is_active: false },
    ]);

    const upgradedBarang = await testDb.pool.query<{
      kode_sku: string;
      sisa_stok: string;
      kategori_name: string;
      satuan_name: string;
    }>(`
      SELECT b.kode_sku, b.sisa_stok, k.name AS kategori_name, s.name AS satuan_name
      FROM barang b
      INNER JOIN kategori k ON k.id = b.kategori_id
      INNER JOIN satuan s ON s.id = b.satuan_id
      ORDER BY b.id
    `);
    expect(upgradedBarang.rows).toEqual([
      { kode_sku: "V1-KOPI-01", sisa_stok: "18.50", kategori_name: "Minuman", satuan_name: "pcs" },
      { kode_sku: "V1-BERAS-02", sisa_stok: "2.00", kategori_name: "Sembako", satuan_name: "dus" },
    ]);

    const upgradedMutasiCount = await testDb.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM mutasi_stok`
    );
    expect(upgradedMutasiCount.rows[0].count).toBe("5");

    const upgradedAuditCount = await testDb.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit_log`
    );
    expect(upgradedAuditCount.rows[0].count).toBe("2");

    // 5. Verify live Milestone 1 APIs with migrated v1 credentials (prospective password policy)
    const adminLoginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_admin", password: "admin123" }),
      })
    );
    expect(adminLoginRes.status).toBe(200);
    const adminLoginBody = await adminLoginRes.json();
    expect(adminLoginBody.user.roleSlug).toBe("super_admin");
    expect(adminLoginBody.user.roleName).toBe("Super Admin");
    const adminCookie = extractCookiePair(adminLoginRes);

    const stafLoginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_staf", password: "staf123" }),
      })
    );
    expect(stafLoginRes.status).toBe(200);
    const stafLoginBody = await stafLoginRes.json();
    expect(stafLoginBody.user.roleSlug).toBe("warehouse_staff");
    expect(stafLoginBody.user.roleName).toBe("Staf Gudang");
    const stafCookie = extractCookiePair(stafLoginRes);

    // Inactive v1 user remains blocked
    const inactiveLoginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_nonaktif", password: "nonaktif123" }),
      })
    );
    expect(inactiveLoginRes.status).toBe(403);

    // Super Admin sees all preserved v1 data + seeded M1 roles & base settings
    const dashRes = await dashboardGet(
      new Request("http://localhost:3000/api/dashboard", {
        headers: { cookie: adminCookie },
      })
    );
    expect(dashRes.status).toBe(200);
    const dashData = await dashRes.json();
    expect(dashData.metrics.totalActiveBarang).toBe(2);
    expect(dashData.metrics.lowStockCount).toBe(1);

    const barangRes = await barangGet(
      new Request("http://localhost:3000/api/barang", {
        headers: { cookie: adminCookie },
      })
    );
    expect(barangRes.status).toBe(200);
    const barangData = await barangRes.json();
    expect(barangData.items).toHaveLength(2);

    const mutasiRes = await mutasiGet(
      new Request("http://localhost:3000/api/mutasi-stok", {
        headers: { cookie: adminCookie },
      })
    );
    expect(mutasiRes.status).toBe(200);
    const mutasiData = await mutasiRes.json();
    expect(mutasiData.items).toHaveLength(5);

    const rolesRes = await rolesGet(
      new Request("http://localhost:3000/api/roles", {
        headers: { cookie: adminCookie },
      })
    );
    expect(rolesRes.status).toBe(200);
    const rolesData = await rolesRes.json();
    expect(rolesData.roles).toHaveLength(6);

    const profilRes = await profilUsahaGet(
      new Request("http://localhost:3000/api/pengaturan/profil-usaha", {
        headers: { cookie: adminCookie },
      })
    );
    expect(profilRes.status).toBe(200);
    const profilData = await profilRes.json();
    expect(profilData.businessName).toBe("Toko Grosir Makmur v1");
    expect(profilData.logoPath).toBe("/api/uploads/v1-logo.png");
    expect(profilData.addressContact).toBe("Jl. Sudirman No. 12, Surabaya");

    const umumRes = await umumGet(
      new Request("http://localhost:3000/api/pengaturan/umum", {
        headers: { cookie: adminCookie },
      })
    );
    expect(umumRes.status).toBe(200);
    expect((await umumRes.json()).currency).toBe("IDR");

    const keamananRes = await keamananGet(
      new Request("http://localhost:3000/api/pengaturan/keamanan", {
        headers: { cookie: adminCookie },
      })
    );
    expect(keamananRes.status).toBe(200);
    expect((await keamananRes.json()).passwordMinLength).toBe(8);

    const auditRes = await auditLogsGet(
      new Request("http://localhost:3000/api/admin/audit-logs", {
        headers: { cookie: adminCookie },
      })
    );
    expect(auditRes.status).toBe(200);
    const auditData = await auditRes.json();
    expect(auditData.logs.length).toBeGreaterThanOrEqual(2);

    // Migrated STAF -> Staf Gudang retains operational access, denied admin endpoints
    const stafBarangRes = await barangGet(
      new Request("http://localhost:3000/api/barang", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafBarangRes.status).toBe(200);

    const stafKategoriRes = await kategoriPost(
      new Request("http://localhost:3000/api/kategori", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: stafCookie },
        body: JSON.stringify({ name: "Tidak Boleh" }),
      })
    );
    expect(stafKategoriRes.status).toBe(403);

    const stafRolesRes = await rolesGet(
      new Request("http://localhost:3000/api/roles", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafRolesRes.status).toBe(403);
  });
});
