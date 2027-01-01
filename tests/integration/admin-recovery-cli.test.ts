import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { auditLog, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";

describe("CLI Admin Password Recovery (admin:reset-password)", () => {
  let testDb: TestDatabase;
  const tsxCli = path.resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const cliScript = path.resolve(process.cwd(), "src/cli/admin-reset-password.ts");

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-for-cli-recovery";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji CLI",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "admin_utama",
        email: "admin@toko.id",
        passwordHash: hashPassword("AdminLama123!"),
        roleId: roleIds.super_admin,
        isActive: true,
      },
      {
        username: "staf_satu",
        email: "staf@toko.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
    ]);
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("resets Admin password via CLI script, allows login with new password, and logs PASSWORD_RESET in audit_log", async () => {
    const output = execFileSync(
      process.execPath,
      [tsxCli, cliScript, "--identifier", "admin_utama", "--password", "SandiDarurat123!"],
      {
        env: { ...process.env, DATABASE_URL: testDb.connectionString },
        encoding: "utf8",
      }
    );

    expect(output).toContain("admin_utama");

    const loginOldRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "admin_utama",
          password: "AdminLama123!",
        }),
      })
    );
    expect(loginOldRes.status).toBe(401);

    const loginNewRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "admin_utama",
          password: "SandiDarurat123!",
        }),
      })
    );
    expect(loginNewRes.status).toBe(200);

    const db = getDb();
    const logs = await db.select().from(auditLog);
    const resetLogs = logs.filter((l) => l.action === "PASSWORD_RESET");
    expect(resetLogs).toHaveLength(1);
    expect(resetLogs[0]).toMatchObject({
      actorUserId: null,
      actorUsername: "CLI (admin:reset-password)",
      action: "PASSWORD_RESET",
      targetUsername: "admin_utama",
    });
    expect(resetLogs[0]?.createdAt).toBeInstanceOf(Date);
  });

  it("rejects non-Admin users and missing users with non-zero exit status", () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [tsxCli, cliScript, "--identifier", "staf_satu", "--password", "SandiDarurat123!"],
        {
          env: { ...process.env, DATABASE_URL: testDb.connectionString },
          stdio: "pipe",
        }
      )
    ).toThrow();

    expect(() =>
      execFileSync(
        process.execPath,
        [tsxCli, cliScript, "--identifier", "tidak_ada", "--password", "SandiDarurat123!"],
        {
          env: { ...process.env, DATABASE_URL: testDb.connectionString },
          stdio: "pipe",
        }
      )
    ).toThrow();
  });

  it("enforces current password policy and clears lockout fields on locked-out Super Admin", async () => {
    // Rejects non-alphanumeric password under default policy
    expect(() =>
      execFileSync(
        process.execPath,
        [tsxCli, cliScript, "--identifier", "admin_utama", "--password", "sanditanpaangka"],
        {
          env: { ...process.env, DATABASE_URL: testDb.connectionString },
          stdio: "pipe",
        }
      )
    ).toThrow();

    // Lock out admin_utama
    await testDb.pool.query(
      `UPDATE users
       SET failed_login_count = 5,
           first_failed_login_at = NOW(),
           locked_until = NOW() + INTERVAL '30 minutes'
       WHERE username = 'admin_utama'`
    );

    // Locked-out login returns 423
    const lockedRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "admin_utama",
          password: "AdminLama123!",
        }),
      })
    );
    expect(lockedRes.status).toBe(423);

    // CLI reset unlocks the account and sets valid new password
    execFileSync(
      process.execPath,
      [tsxCli, cliScript, "--identifier", "admin_utama", "--password", "SandiBukaKunci123!"],
      {
        env: { ...process.env, DATABASE_URL: testDb.connectionString },
        encoding: "utf8",
      }
    );

    // Immediately able to log in with new password
    const unlockedLoginRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "admin_utama",
          password: "SandiBukaKunci123!",
        }),
      })
    );
    expect(unlockedLoginRes.status).toBe(200);
  });
});
