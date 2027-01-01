import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { auditLog, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds, type SystemRoleIdMap } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getUsers, POST as postUsers } from "@/app/api/admin/users/route";
import { PATCH as patchUser } from "@/app/api/admin/users/[id]/route";
import { POST as postResetPassword } from "@/app/api/admin/users/[id]/reset-password/route";
import { GET as getAuditLogs } from "@/app/api/admin/audit-logs/route";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

async function loginAs(identifier: string, password: string): Promise<string> {
  const res = await postLogin(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    })
  );
  if (res.status !== 200) {
    throw new Error(`Login failed for ${identifier}: ${res.status}`);
  }
  return extractCookiePair(res.headers.get("set-cookie") ?? "");
}

describe("Admin User Management & Audit Log (/api/admin/users, /api/admin/audit-logs)", () => {
  let testDb: TestDatabase;
  let roleIds: SystemRoleIdMap;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-for-admin-users";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Admin",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "admin_utama",
        email: "admin@toko.id",
        passwordHash: hashPassword("AdminSandi123!"),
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

  it("enforces Admin-only access on GET and POST /api/admin/users", async () => {
    const unauthGet = await getUsers(new Request("http://localhost/api/admin/users"));
    expect(unauthGet.status).toBe(401);

    const stafCookie = await loginAs("staf_satu", "StafSandi123!");
    const stafGet = await getUsers(
      new Request("http://localhost/api/admin/users", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafGet.status).toBe(403);

    const stafPost = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: stafCookie,
        },
        body: JSON.stringify({
          username: "baru",
          email: "baru@toko.id",
          password: "Password123!",
          roleId: roleIds.warehouse_staff,
        }),
      })
    );
    expect(stafPost.status).toBe(403);
  });

  it("allows Admin to create Staf/Admin users, lists them without passwordHash, and records USER_CREATE in audit_log", async () => {
    const adminCookie = await loginAs("admin_utama", "AdminSandi123!");

    const createRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          username: "staf_baru",
          email: "staf.baru@toko.id",
          password: "PasswordBaru123!",
          roleId: roleIds.warehouse_staff,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.user).toMatchObject({
      username: "staf_baru",
      email: "staf.baru@toko.id",
      roleSlug: "warehouse_staff",
      isActive: true,
    });
    expect(createdBody.user.passwordHash).toBeUndefined();

    // Duplicate username/email rejected with 409
    const dupRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          username: "staf_baru",
          email: "lain@toko.id",
          password: "PasswordBaru123!",
          roleId: roleIds.warehouse_staff,
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // List users
    const listRes = await getUsers(
      new Request("http://localhost/api/admin/users", {
        headers: { cookie: adminCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.users).toHaveLength(3);
    for (const u of listBody.users) {
      expect(u.passwordHash).toBeUndefined();
    }

    // Verify audit_log entry
    const db = getDb();
    const logs = await db.select().from(auditLog);
    const createLogs = logs.filter((l) => l.action === "USER_CREATE");
    expect(createLogs).toHaveLength(1);
    expect(createLogs[0]).toMatchObject({
      actorUsername: "admin_utama",
      action: "USER_CREATE",
      targetUsername: "staf_baru",
    });
    expect(createLogs[0]?.createdAt).toBeInstanceOf(Date);
  });

  it("protects the last active Admin from deactivation or demotion, and allows deactivation when another active Admin exists", async () => {
    const adminCookie = await loginAs("admin_utama", "AdminSandi123!");

    // Cannot deactivate the only active Admin (id = 1)
    const deactivateLastRes = await patchUser(
      new Request("http://localhost/api/admin/users/1", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: "1" }) }
    );
    expect(deactivateLastRes.status).toBe(400);
    const deactivateLastBody = await deactivateLastRes.json();
    expect(deactivateLastBody.error).toContain("Admin aktif terakhir");

    // Cannot demote the only active Admin to STAF
    const demoteLastRes = await patchUser(
      new Request("http://localhost/api/admin/users/1", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({ roleId: roleIds.warehouse_staff }),
      }),
      { params: Promise.resolve({ id: "1" }) }
    );
    expect(demoteLastRes.status).toBe(400);

    // Create a second Super Admin
    const createSecondAdmin = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          username: "admin_kedua",
          email: "admin2@toko.id",
          password: "AdminKedua123!",
          roleId: roleIds.super_admin,
        }),
      })
    );
    expect(createSecondAdmin.status).toBe(201);
    const secondAdminId = (await createSecondAdmin.json()).user.id as number;

    // Now deactivating admin_kedua succeeds
    const deactivateSecondRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${secondAdminId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: String(secondAdminId) }) }
    );
    expect(deactivateSecondRes.status).toBe(200);
    const deactivatedBody = await deactivateSecondRes.json();
    expect(deactivatedBody.user.isActive).toBe(false);

    // Deactivated user cannot sign in
    const loginBlocked = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "admin_kedua",
          password: "AdminKedua123!",
        }),
      })
    );
    expect(loginBlocked.status).toBe(403);

    // Audit log recorded USER_DEACTIVATE
    const db = getDb();
    const logs = await db.select().from(auditLog);
    const deactivateLog = logs.find((l) => l.action === "USER_DEACTIVATE");
    expect(deactivateLog).toMatchObject({
      actorUsername: "admin_utama",
      action: "USER_DEACTIVATE",
      targetUsername: "admin_kedua",
    });
  });

  it("allows Admin to edit user details and reset password with PASSWORD_RESET audit log", async () => {
    const adminCookie = await loginAs("admin_utama", "AdminSandi123!");

    // Edit staf_satu (id = 2)
    const editRes = await patchUser(
      new Request("http://localhost/api/admin/users/2", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          username: "staf_gudang_baru",
          email: "staf.baru@toko.id",
        }),
      }),
      { params: Promise.resolve({ id: "2" }) }
    );
    expect(editRes.status).toBe(200);
    const editBody = await editRes.json();
    expect(editBody.user).toMatchObject({
      username: "staf_gudang_baru",
      email: "staf.baru@toko.id",
    });

    // Reset password for staf_gudang_baru
    const resetRes = await postResetPassword(
      new Request("http://localhost/api/admin/users/2/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({ password: "SandiResetBaru123!" }),
      }),
      { params: Promise.resolve({ id: "2" }) }
    );
    expect(resetRes.status).toBe(200);

    // Verify new password works for login
    const stafCookie = await loginAs("staf_gudang_baru", "SandiResetBaru123!");
    expect(stafCookie).toContain("stock_session=");

    // Verify audit_log has USER_UPDATE and PASSWORD_RESET
    const db = getDb();
    const logs = await db.select().from(auditLog);
    expect(logs.some((l) => l.action === "USER_UPDATE" && l.targetUsername === "staf_gudang_baru")).toBe(true);
    expect(logs.some((l) => l.action === "PASSWORD_RESET" && l.targetUsername === "staf_gudang_baru" && l.actorUsername === "admin_utama")).toBe(true);
  });

  it("enforces Admin-only access on GET /api/admin/audit-logs and returns newest entries first with optional action filter", async () => {
    const unauthRes = await getAuditLogs(new Request("http://localhost/api/admin/audit-logs"));
    expect(unauthRes.status).toBe(401);

    const stafCookie = await loginAs("staf_satu", "StafSandi123!");
    const stafRes = await getAuditLogs(
      new Request("http://localhost/api/admin/audit-logs", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafRes.status).toBe(403);

    const adminCookie = await loginAs("admin_utama", "AdminSandi123!");
    await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          username: "staf_dua",
          email: "staf2@toko.id",
          password: "Password123!",
          roleId: roleIds.warehouse_staff,
        }),
      })
    );
    await postResetPassword(
      new Request("http://localhost/api/admin/users/2/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ password: "NewPassword123!" }),
      }),
      { params: Promise.resolve({ id: "2" }) }
    );

    const allLogsRes = await getAuditLogs(
      new Request("http://localhost/api/admin/audit-logs", {
        headers: { cookie: adminCookie },
      })
    );
    expect(allLogsRes.status).toBe(200);
    const allLogsBody = await allLogsRes.json();
    const actions = allLogsBody.logs.map((l: { action: string }) => l.action);
    expect(actions[0]).toBe("PASSWORD_RESET");
    expect(actions).toContain("USER_CREATE");
    expect(actions.indexOf("PASSWORD_RESET")).toBeLessThan(
      actions.indexOf("USER_CREATE")
    );

    const filteredRes = await getAuditLogs(
      new Request("http://localhost/api/admin/audit-logs?action=USER_CREATE", {
        headers: { cookie: adminCookie },
      })
    );
    expect(filteredRes.status).toBe(200);
    const filteredBody = await filteredRes.json();
    expect(filteredBody.logs).toHaveLength(1);
    expect(filteredBody.logs[0].action).toBe("USER_CREATE");
  });
});
