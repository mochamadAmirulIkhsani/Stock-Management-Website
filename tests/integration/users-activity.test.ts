import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  auditLog,
  permissions,
  rolePermissions,
  roles,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds, type SystemRoleIdMap } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { POST as postUsers } from "@/app/api/admin/users/route";
import { POST as postResetPassword } from "@/app/api/admin/users/[id]/reset-password/route";
import { GET as getUserActivity } from "@/app/api/admin/users/activity/route";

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

describe("Per-Account User Activity (/api/admin/users/activity) — Ticket #38", () => {
  let testDb: TestDatabase;
  let roleIds: SystemRoleIdMap;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-ticket-38-activity";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, store_settings, users RESTART IDENTITY CASCADE"
    );
    await testDb.pool.query("DELETE FROM roles WHERE is_system = false");
    const db = getDb();
    roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Aktivitas #38",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "super_utama",
        email: "super@toko.id",
        namaLengkap: "Budi Santoso",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleIds.super_admin,
        isActive: true,
      },
      {
        username: "staf_satu",
        email: "staf1@toko.id",
        namaLengkap: "Siti Rahma",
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

  it("enforces aktivitas_pengguna:view permission independently from log_aktivitas:view", async () => {
    const unauth = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity")
    );
    expect(unauth.status).toBe(401);

    const stafCookie = await loginAs("staf_satu", "StafSandi123!");
    const stafRes = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafRes.status).toBe(403);

    // Custom role with ONLY aktivitas_pengguna:view (and NOT log_aktivitas:view)
    const db = getDb();
    const [auditorRole] = await db
      .insert(roles)
      .values({
        slug: "account_auditor",
        name: "Pemeriksa Akun",
        description: "Hanya melihat aktivitas per akun",
        isSystem: false,
      })
      .returning();

    const permRows = await db.select().from(permissions);
    const actPerm = permRows.find((p) => p.code === "aktivitas_pengguna:view")!;
    await db.insert(rolePermissions).values({
      roleId: auditorRole.id,
      permissionId: actPerm.id,
    });

    await db.insert(users).values({
      username: "pemeriksa_akun",
      email: "pemeriksa@toko.id",
      namaLengkap: "Rina Auditor",
      passwordHash: hashPassword("Auditor123!"),
      roleId: auditorRole.id,
      isActive: true,
    });

    const auditorCookie = await loginAs("pemeriksa_akun", "Auditor123!");
    const allowedRes = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity", {
        headers: { cookie: auditorCookie },
      })
    );
    expect(allowedRes.status).toBe(200);
    const body = await allowedRes.json();
    expect(Array.isArray(body.summaries)).toBe(true);
    expect(body.summaries.length).toBe(3);
  });

  it("returns per-account summaries with last_login_at and filters account history by userId and action", async () => {
    const superCookie = await loginAs("super_utama", "SuperSandi123!");
    await loginAs("staf_satu", "StafSandi123!");

    // Create a third user (staf_dua, id=3)
    const createRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          username: "staf_dua",
          email: "staf2@toko.id",
          namaLengkap: "Dedi Kurniawan",
          password: "Password123!",
          roleId: roleIds.viewer,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const stafDuaId = (await createRes.json()).user.id as number;

    // Reset password of staf_satu (id=2)
    await postResetPassword(
      new Request("http://localhost/api/admin/users/2/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({ password: "ResetSandi123!" }),
      }),
      { params: Promise.resolve({ id: "2" }) }
    );

    // Also insert an unrelated SETTINGS_UPDATE by super_utama
    const db = getDb();
    await db.insert(auditLog).values({
      actorUserId: 1,
      actorUsername: "super_utama",
      action: "SETTINGS_UPDATE",
      targetUserId: null,
      targetUsername: null,
      details: "Memperbarui profil usaha",
    });

    // Fetch summary + history filtered for staf_satu (id=2)
    const res = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity?userId=2", {
        headers: { cookie: superCookie },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.selectedUser).toMatchObject({
      id: 2,
      username: "staf_satu",
      namaLengkap: "Siti Rahma",
      roleSlug: "warehouse_staff",
    });
    expect(data.selectedUser.lastLoginAt).toBeTruthy();

    // Summaries include all 3 users with lastLoginAt for those who logged in
    const superSummary = data.summaries.find((s: { username: string }) => s.username === "super_utama");
    const stafDuaSummary = data.summaries.find((s: { id: number }) => s.id === stafDuaId);
    expect(superSummary.lastLoginAt).toBeTruthy();
    expect(superSummary.totalActions).toBe(4); // LOGIN_SUCCESS + USER_CREATE + PASSWORD_RESET + SETTINGS_UPDATE
    expect(stafDuaSummary.lastLoginAt).toBeNull();
    expect(stafDuaSummary.totalActions).toBe(1); // targeted by USER_CREATE

    // History for staf_satu (id=2) should contain PASSWORD_RESET and LOGIN_SUCCESS (not USER_CREATE for staf_dua, not SETTINGS_UPDATE)
    expect(data.history).toHaveLength(2);
    expect(data.history[0]).toMatchObject({
      action: "PASSWORD_RESET",
      targetUserId: 2,
      targetUsername: "staf_satu",
    });
    expect(data.history[1]).toMatchObject({
      action: "LOGIN_SUCCESS",
      actorUserId: 2,
      actorUsername: "staf_satu",
    });

    // Filter super_utama (id=1) with action=USER_CREATE
    const filteredSuper = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity?userId=1&action=USER_CREATE", {
        headers: { cookie: superCookie },
      })
    );
    expect(filteredSuper.status).toBe(200);
    const filteredSuperData = await filteredSuper.json();
    expect(filteredSuperData.history).toHaveLength(1);
    expect(filteredSuperData.history[0].action).toBe("USER_CREATE");

    // Invalid userId -> 400, missing userId -> 404
    const badId = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity?userId=abc", {
        headers: { cookie: superCookie },
      })
    );
    expect(badId.status).toBe(400);

    const notFound = await getUserActivity(
      new Request("http://localhost/api/admin/users/activity?userId=9999", {
        headers: { cookie: superCookie },
      })
    );
    expect(notFound.status).toBe(404);
  });
});
