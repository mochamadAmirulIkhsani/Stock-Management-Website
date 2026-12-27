import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "@/db/migrate";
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

describe("RBAC v1 -> v2 Zero-Data-Loss Migration (0005)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await startTestDatabase();
  });

  afterAll(async () => {
    await testDb.cleanup();
  });

  it("upgrades a populated v1 database with zero data loss and is idempotent", async () => {
    await applyV1MigrationsOnly(testDb);

    // Seed v1 data: ADMIN user, STAF user, satuan, barang, and mutasi_stok
    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('legacy_admin', 'legacy-admin@toko.id', 'hash-admin', 'ADMIN', true)
       RETURNING id`
    );
    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('legacy_staf', 'legacy-staf@toko.id', 'hash-staf', 'STAF', true)
       RETURNING id`
    );
    const satuanRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const barangRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum)
       VALUES ('SKU-V1-001', 'Barang Lama', $1, '10.00', '2.00')
       RETURNING id`,
      [satuanRes.rows[0].id]
    );
    await testDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES ($1, 'MASUK', '10.00', '10.00', 'Stok v1', $2)`,
      [barangRes.rows[0].id, stafRes.rows[0].id]
    );

    // Run full migrations twice to verify zero-data-loss upgrade + idempotency
    await runMigrations(testDb.connectionString);
    await runMigrations(testDb.connectionString);

    // 1. Verify 6 built-in system roles with Indonesian display names
    const rolesRes = await testDb.pool.query<{
      slug: string;
      name: string;
      is_system: boolean;
    }>(`SELECT slug, name, is_system FROM roles ORDER BY id`);

    expect(rolesRes.rows).toEqual([
      { slug: "super_admin", name: "Super Admin", is_system: true },
      { slug: "admin", name: "Admin", is_system: true },
      { slug: "warehouse_manager", name: "Manajer Gudang", is_system: true },
      { slug: "warehouse_staff", name: "Staf Gudang", is_system: true },
      { slug: "purchasing_staff", name: "Staf Pembelian", is_system: true },
      { slug: "viewer", name: "Pemantau", is_system: true },
    ]);

    // 2. Verify canonical permissions catalog includes critical ADR-0003 codes
    const permsRes = await testDb.pool.query<{ code: string }>(
      `SELECT code FROM permissions`
    );
    const permCodes = new Set(permsRes.rows.map((r) => r.code));
    for (const requiredCode of [
      "beranda:view",
      "barang:view",
      "barang:create",
      "barang:edit",
      "barang:delete",
      "kategori:manage",
      "merek:manage",
      "satuan:manage",
      "stok:view",
      "mutasi_stok:view",
      "mutasi_stok:void",
      "stok_opname:view",
      "stok_opname:create",
      "stok_opname:finalize",
      "valuasi_stok:view",
      "valuasi_stok:manage",
      "persetujuan:view",
      "persetujuan_inventaris:approve",
      "persetujuan_pembelian:approve",
      "pengguna:view",
      "pengguna:create",
      "pengguna:edit",
      "aktivitas_pengguna:view",
      "peran:view",
      "peran:manage",
      "log_aktivitas:view",
      "pengaturan:view",
      "pengaturan:manage",
      "cadangan:manage",
    ]) {
      expect(permCodes.has(requiredCode)).toBe(true);
    }

    // 3. Verify key default role permission mappings
    const rolePermRows = await testDb.pool.query<{ slug: string; code: string }>(`
      SELECT r.slug, p.code
      FROM role_permissions rp
      INNER JOIN roles r ON r.id = rp.role_id
      INNER JOIN permissions p ON p.id = rp.permission_id
    `);
    const byRole = new Map<string, Set<string>>();
    for (const row of rolePermRows.rows) {
      if (!byRole.has(row.slug)) byRole.set(row.slug, new Set());
      byRole.get(row.slug)!.add(row.code);
    }

    // Admin has valuasi_stok:manage & both approval scopes, but NOT pengguna/peran/log_aktivitas/pengaturan
    expect(byRole.get("admin")?.has("valuasi_stok:manage")).toBe(true);
    expect(byRole.get("admin")?.has("persetujuan_inventaris:approve")).toBe(true);
    expect(byRole.get("admin")?.has("persetujuan_pembelian:approve")).toBe(true);
    expect(byRole.get("admin")?.has("pengguna:view")).toBe(false);
    expect(byRole.get("admin")?.has("pengaturan:manage")).toBe(false);

    // Manajer Gudang has persetujuan_inventaris:approve & stok_opname:finalize, NOT persetujuan_pembelian:approve or mutasi_stok:void
    expect(byRole.get("warehouse_manager")?.has("persetujuan_inventaris:approve")).toBe(true);
    expect(byRole.get("warehouse_manager")?.has("persetujuan_pembelian:approve")).toBe(false);
    expect(byRole.get("warehouse_manager")?.has("stok_opname:finalize")).toBe(true);
    expect(byRole.get("warehouse_manager")?.has("mutasi_stok:void")).toBe(false);

    // Staf Gudang has stok_opname:create, barang_masuk:create, barang_keluar:create, NOT stok_opname:finalize
    expect(byRole.get("warehouse_staff")?.has("stok_opname:create")).toBe(true);
    expect(byRole.get("warehouse_staff")?.has("stok_opname:finalize")).toBe(false);
    expect(byRole.get("warehouse_staff")?.has("barang_masuk:create")).toBe(true);
    expect(byRole.get("warehouse_staff")?.has("barang_keluar:create")).toBe(true);

    // Pemantau has valuasi_stok:view & laporan_valuasi:view, NOT valuasi_stok:manage
    expect(byRole.get("viewer")?.has("valuasi_stok:view")).toBe(true);
    expect(byRole.get("viewer")?.has("valuasi_stok:manage")).toBe(false);

    // 4. Verify v1 users migrated with zero data loss
    const usersRes = await testDb.pool.query<{
      id: number;
      username: string;
      role_slug: string;
      nama_lengkap: string | null;
      last_login_at: Date | null;
      session_version: number;
    }>(`
      SELECT u.id, u.username, r.slug AS role_slug, u.nama_lengkap, u.last_login_at, u.session_version
      FROM users u
      INNER JOIN roles r ON r.id = u.role_id
      ORDER BY u.id
    `);
    expect(usersRes.rows).toEqual([
      {
        id: adminRes.rows[0].id,
        username: "legacy_admin",
        role_slug: "super_admin",
        nama_lengkap: null,
        last_login_at: null,
        session_version: 1,
      },
      {
        id: stafRes.rows[0].id,
        username: "legacy_staf",
        role_slug: "warehouse_staff",
        nama_lengkap: null,
        last_login_at: null,
        session_version: 1,
      },
    ]);

    // 5. Verify legacy users.role column and user_role enum are gone
    const legacyCol = await testDb.pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role'
    `);
    expect(legacyCol.rows).toHaveLength(0);

    const legacyEnum = await testDb.pool.query(`
      SELECT typname FROM pg_type WHERE typname = 'user_role'
    `);
    expect(legacyEnum.rows).toHaveLength(0);

    // 6. Verify users.role_id is NOT NULL and ON DELETE RESTRICT
    const roleIdCol = await testDb.pool.query<{ is_nullable: string }>(`
      SELECT is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role_id'
    `);
    expect(roleIdCol.rows[0]?.is_nullable).toBe("NO");

    await expect(
      testDb.pool.query(`DELETE FROM roles WHERE slug = 'warehouse_staff'`)
    ).rejects.toThrow();

    // 7. Verify historical mutasi_stok row is completely intact
    const mutasiRes = await testDb.pool.query<{ note: string; dibuat_oleh: number }>(
      `SELECT note, dibuat_oleh FROM mutasi_stok`
    );
    expect(mutasiRes.rows).toEqual([
      { note: "Stok v1", dibuat_oleh: stafRes.rows[0].id },
    ]);
  });
});
