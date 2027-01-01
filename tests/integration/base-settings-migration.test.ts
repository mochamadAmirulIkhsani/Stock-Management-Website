import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "@/db/migrate";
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

describe("Base Settings & Security Migration (0006)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await startTestDatabase();
  });

  afterAll(async () => {
    await testDb.cleanup();
  });

  it("extends store_settings preserving v1 data, adds lockout/activity columns, and seeds system_settings idempotently", async () => {
    await applyMigrationsUpTo(testDb, 5);

    // Seed existing v1 store_settings row
    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, setup_completed_at)
       VALUES ('Toko Lama Sejahtera', '/api/uploads/logo-v1.png', 'Jl. Lama No. 99', NOW())`
    );

    // Run full migrations twice to verify upgrade + idempotency
    await runMigrations(testDb.connectionString);
    await runMigrations(testDb.connectionString);

    // 1. Verify store_settings preserved v1 values and has new optional columns
    const storeRes = await testDb.pool.query<{
      business_name: string;
      logo_path: string | null;
      address_contact: string | null;
      npwp: string | null;
      telepon: string | null;
      email_usaha: string | null;
      website: string | null;
    }>(
      `SELECT business_name, logo_path, address_contact, npwp, telepon, email_usaha, website
       FROM store_settings`
    );
    expect(storeRes.rows).toHaveLength(1);
    expect(storeRes.rows[0]).toEqual({
      business_name: "Toko Lama Sejahtera",
      logo_path: "/api/uploads/logo-v1.png",
      address_contact: "Jl. Lama No. 99",
      npwp: null,
      telepon: null,
      email_usaha: null,
      website: null,
    });

    // 2. Verify system_settings seeded with umum & keamanan defaults
    const sysRes = await testDb.pool.query<{
      key: string;
      value: Record<string, unknown>;
    }>(`SELECT key, value FROM system_settings ORDER BY key`);

    expect(sysRes.rows.length).toBeGreaterThanOrEqual(2);
    const byKey = new Map(sysRes.rows.map((r) => [r.key, r.value]));

    expect(byKey.get("umum")).toEqual({
      currency: "IDR",
      timezone: "Asia/Jakarta",
      dateFormat: "DD/MM/YYYY",
      supportContact: null,
    });

    expect(byKey.get("keamanan")).toMatchObject({
      passwordMinLength: 8,
      passwordRequireAlphanumeric: true,
      passwordRequireSymbols: false,
      lockoutMaxAttempts: 5,
      lockoutWindowMinutes: 15,
      lockoutDurationMinutes: 15,
      sessionTtlDays: 7,
      idleTimeoutMinutes: 480,
      auditRetention: "PERMANENT",
    });

    // 3. Verify users table has lockout & activity columns
    const colsRes = await testDb.pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name IN ('failed_login_count', 'first_failed_login_at', 'locked_until', 'last_activity_at')
      ORDER BY column_name
    `);
    expect(colsRes.rows.map((r) => r.column_name)).toEqual([
      "failed_login_count",
      "first_failed_login_at",
      "last_activity_at",
      "locked_until",
    ]);
  });
});
