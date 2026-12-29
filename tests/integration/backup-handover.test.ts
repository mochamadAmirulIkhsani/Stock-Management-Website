import zlib from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { runMigrations } from "@/db/migrate";
import { closePool } from "@/db";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { GET as getBackupSnapshot } from "@/app/api/admin/backup/route";
import { seedDemoData } from "@/lib/demo-seed";

describe("Admin Backup Snapshot (#19)", () => {
  let testDb: TestDatabase;
  let adminId: number;
  let stafId: number;
  let adminCookie: string;
  let stafCookie: string;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-ticket-19";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");
    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('admin19', 'admin19@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    adminId = adminRes.rows[0].id;

    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('staf19', 'staf19@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    stafId = stafRes.rows[0].id;

    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(adminId, 1)}`;
    stafCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(stafId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('Toko Backup Uji', 'Jl. Uji No. 19', NULL, NOW())`
    );
  });

  afterAll(async () => {
    delete process.env.DATABASE_URL;
    await closePool();
    await testDb.cleanup();
  });

  it("rejects unauthenticated (401) and Staf (403) requests", async () => {
    const unauthRes = await getBackupSnapshot(
      new Request("http://localhost/api/admin/backup")
    );
    expect(unauthRes.status).toBe(401);

    const stafRes = await getBackupSnapshot(
      new Request("http://localhost/api/admin/backup", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafRes.status).toBe(403);
  });

  it("allows Admin to download a compressed .sql.gz database snapshot and logs audit_log", async () => {
    const res = await getBackupSnapshot(
      new Request("http://localhost/api/admin/backup", {
        headers: { cookie: adminCookie },
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/gzip");
    expect(res.headers.get("content-disposition")).toMatch(
      /attachment;\s*filename="backup-stok-.*\.sql\.gz"/
    );

    const gzBuffer = Buffer.from(await res.arrayBuffer());
    const sqlText = zlib.gunzipSync(gzBuffer).toString("utf8");

    expect(sqlText).toContain("CREATE TABLE");
    expect(sqlText).toContain("store_settings");
    expect(sqlText).toContain("Toko Backup Uji");

    const auditRows = await testDb.pool.query<{
      action: string;
      actor_username: string;
    }>("SELECT action, actor_username FROM audit_log ORDER BY id DESC LIMIT 1");
    expect(auditRows.rows[0]).toEqual({
      action: "BACKUP_DOWNLOAD",
      actor_username: "admin19",
    });
  });
});

describe("Demo Seed Script (seed:demo) (#19)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
  });

  afterAll(async () => {
    await testDb.cleanup();
  });

  it("populates sample Kategori, Barang, and Mutasi Stok idempotently only when invoked", async () => {
    const beforeBarang = await testDb.pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM barang"
    );
    expect(Number(beforeBarang.rows[0].count)).toBe(0);

    const first = await seedDemoData(testDb.connectionString);
    expect(first.kategoriCount).toBeGreaterThanOrEqual(3);
    expect(first.barangCount).toBeGreaterThanOrEqual(4);
    expect(first.mutasiCount).toBeGreaterThanOrEqual(4);

    // Verify Sisa Stok matches sum of Mutasi Stok per Barang
    const mismatchRows = await testDb.pool.query<{
      kode_sku: string;
      sisa_stok: string;
      ledger_sum: string;
    }>(`
      SELECT b.kode_sku, b.sisa_stok::text, COALESCE(SUM(m.quantity_delta), 0)::text AS ledger_sum
      FROM barang b
      LEFT JOIN mutasi_stok m ON m.barang_id = b.id
      GROUP BY b.id, b.kode_sku, b.sisa_stok
      HAVING b.sisa_stok <> COALESCE(SUM(m.quantity_delta), 0)
    `);
    expect(mismatchRows.rows).toHaveLength(0);

    // Idempotent re-run does not duplicate demo items or double-count stock
    const second = await seedDemoData(testDb.connectionString);
    expect(second.skipped).toBe(true);

    const afterBarang = await testDb.pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM barang"
    );
    expect(Number(afterBarang.rows[0].count)).toBe(first.barangCount);
  });
});
