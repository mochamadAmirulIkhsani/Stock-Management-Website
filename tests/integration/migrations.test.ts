import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { runMigrations } from "@/db/migrate";

describe("Database migrations (idempotent startup)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await startTestDatabase();
  });

  afterAll(async () => {
    await testDb.cleanup();
  });

  it("creates store_settings, users, and satuan tables idempotently", async () => {
    await runMigrations(testDb.connectionString);
    await runMigrations(testDb.connectionString);

    const tablesResult = await testDb.pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);
    const tableNames = tablesResult.rows.map((r) => r.table_name);

    expect(tableNames).toContain("store_settings");
    expect(tableNames).toContain("users");
    expect(tableNames).toContain("roles");
    expect(tableNames).toContain("permissions");
    expect(tableNames).toContain("role_permissions");
    expect(tableNames).toContain("satuan");
    expect(tableNames).toContain("audit_log");

    const storeCols = await testDb.pool.query<{ column_name: string }>(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'store_settings'
    `);
    expect(storeCols.rows.map((r) => r.column_name)).toEqual(
      expect.arrayContaining(["id", "business_name", "logo_path", "address_contact", "setup_completed_at"])
    );

    const userCols = await testDb.pool.query<{ column_name: string }>(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users'
    `);
    expect(userCols.rows.map((r) => r.column_name)).toEqual(
      expect.arrayContaining([
        "id",
        "username",
        "email",
        "nama_lengkap",
        "password_hash",
        "role_id",
        "is_active",
        "last_login_at",
        "session_version",
        "created_at",
      ])
    );

    const satuanCols = await testDb.pool.query<{ column_name: string }>(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'satuan'
    `);
    expect(satuanCols.rows.map((r) => r.column_name)).toEqual(
      expect.arrayContaining(["id", "name", "created_at"])
    );

    const auditCols = await testDb.pool.query<{ column_name: string }>(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'audit_log'
    `);
    expect(auditCols.rows.map((r) => r.column_name)).toEqual(
      expect.arrayContaining([
        "id",
        "stream",
        "actor_user_id",
        "actor_username",
        "action",
        "entity_type",
        "entity_id",
        "document_number",
        "metadata",
        "ip_address",
        "target_user_id",
        "target_username",
        "details",
        "created_at",
      ])
    );

    const auditIndexes = await testDb.pool.query<{ indexname: string }>(`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'audit_log'
    `);
    expect(auditIndexes.rows.map((r) => r.indexname)).toContain(
      "audit_log_stream_created_at_idx"
    );

    const keamananSetting = await testDb.pool.query<{ value: Record<string, unknown> }>(`
      SELECT value FROM system_settings WHERE key = 'keamanan'
    `);
    expect(keamananSetting.rows[0]?.value?.auditRetention).toBe("PERMANENT");

    expect(tableNames).toContain("notifications");
    expect(tableNames).toContain("notification_alert_states");
    expect(tableNames).toContain("user_notification_preferences");

    const notifIndexes = await testDb.pool.query<{ indexname: string }>(`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'notifications'
    `);
    const notifIndexNames = notifIndexes.rows.map((r) => r.indexname);
    expect(notifIndexNames).toContain("notifications_recipient_read_created_idx");
    expect(notifIndexNames).toContain("notifications_dedup_key_idx");

    const notifikasiSetting = await testDb.pool.query<{
      value: Record<string, unknown>;
    }>(`
      SELECT value FROM system_settings WHERE key = 'notifikasi'
    `);
    expect(notifikasiSetting.rows[0]?.value).toEqual({
      lowStock: true,
      approval: true,
      operational: true,
      security: true,
    });
  });
});
