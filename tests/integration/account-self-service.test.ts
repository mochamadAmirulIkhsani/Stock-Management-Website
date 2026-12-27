import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { auditLog, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds, type SystemRoleIdMap } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import {
  GET as getAccountProfile,
  PATCH as patchAccountProfile,
} from "@/app/api/account/profile/route";
import { POST as postChangePassword } from "@/app/api/account/change-password/route";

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

describe("Self-Service Account (/api/account/profile & /api/account/change-password) — Ticket #38", () => {
  let testDb: TestDatabase;
  let roleIds: SystemRoleIdMap;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-ticket-38-account";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Akun #38",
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
        username: "pemantau_satu",
        email: "pemantau@toko.id",
        namaLengkap: "Lina Pemantau",
        passwordHash: hashPassword("Pemantau123!"),
        roleId: roleIds.viewer,
        isActive: true,
      },
    ]);
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("allows any active user (including Pemantau) to view and update own profile without exposing passwordHash", async () => {
    const unauth = await getAccountProfile(
      new Request("http://localhost/api/account/profile")
    );
    expect(unauth.status).toBe(401);

    const viewerCookie = await loginAs("pemantau_satu", "Pemantau123!");
    const getRes = await getAccountProfile(
      new Request("http://localhost/api/account/profile", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(getRes.status).toBe(200);
    const profileBody = await getRes.json();
    expect(profileBody.user).toMatchObject({
      username: "pemantau_satu",
      email: "pemantau@toko.id",
      namaLengkap: "Lina Pemantau",
      roleSlug: "viewer",
      roleName: "Pemantau",
    });
    expect(profileBody.user.passwordHash).toBeUndefined();
    expect(profileBody.user.lastLoginAt).toBeTruthy();

    // Update own namaLengkap and email
    const patchRes = await patchAccountProfile(
      new Request("http://localhost/api/account/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: viewerCookie,
        },
        body: JSON.stringify({
          namaLengkap: "Lina Wijaya",
          email: "lina.wijaya@toko.id",
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.user).toMatchObject({
      username: "pemantau_satu",
      email: "lina.wijaya@toko.id",
      namaLengkap: "Lina Wijaya",
      roleSlug: "viewer",
    });

    // Duplicate email rejected with 409
    const dupEmailRes = await patchAccountProfile(
      new Request("http://localhost/api/account/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: viewerCookie,
        },
        body: JSON.stringify({
          email: "super@toko.id",
        }),
      })
    );
    expect(dupEmailRes.status).toBe(409);

    // Audit log recorded USER_UPDATE
    const db = getDb();
    const logs = await db.select().from(auditLog);
    expect(
      logs.some(
        (l) =>
          l.action === "USER_UPDATE" &&
          l.actorUsername === "pemantau_satu" &&
          l.targetUsername === "pemantau_satu"
      )
    ).toBe(true);
  });

  it("changes own password, re-issues current session cookie, and immediately revokes all other active sessions via session_version", async () => {
    const unauth = await postChangePassword(
      new Request("http://localhost/api/account/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: "Pemantau123!",
          newPassword: "SandiBaru999!",
        }),
      })
    );
    expect(unauth.status).toBe(401);

    // Sign in from two different devices/sessions
    const sessionDeviceA = await loginAs("pemantau_satu", "Pemantau123!");
    const sessionDeviceB = await loginAs("pemantau_satu", "Pemantau123!");

    // Wrong current password rejected with 400
    const wrongCur = await postChangePassword(
      new Request("http://localhost/api/account/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: sessionDeviceA,
        },
        body: JSON.stringify({
          currentPassword: "SandiSalah123!",
          newPassword: "SandiBaru999!",
        }),
      })
    );
    expect(wrongCur.status).toBe(400);

    // Valid password change from Device A
    const changeRes = await postChangePassword(
      new Request("http://localhost/api/account/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: sessionDeviceA,
        },
        body: JSON.stringify({
          currentPassword: "Pemantau123!",
          newPassword: "SandiBaru999!",
        }),
      })
    );
    expect(changeRes.status).toBe(200);

    // Device A receives a fresh Set-Cookie with incremented sessionVersion
    const setCookieHeader = changeRes.headers.get("set-cookie");
    expect(setCookieHeader).toBeTruthy();
    const renewedDeviceACookie = extractCookiePair(setCookieHeader!);

    // Renewed Device A session continues working seamlessly
    const meDeviceA = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: renewedDeviceACookie },
      })
    );
    expect(meDeviceA.status).toBe(200);

    // Device B's older session is immediately revoked (401)
    const meDeviceB = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: sessionDeviceB },
      })
    );
    expect(meDeviceB.status).toBe(401);

    // Old Device A token is also revoked (401)
    const meOldDeviceA = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: sessionDeviceA },
      })
    );
    expect(meOldDeviceA.status).toBe(401);

    // DB sessionVersion incremented to 2
    const db = getDb();
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.username, "pemantau_satu"));
    expect(row?.sessionVersion).toBe(2);

    // Old password cannot sign in, new password succeeds
    const oldLogin = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "pemantau_satu",
          password: "Pemantau123!",
        }),
      })
    );
    expect(oldLogin.status).toBe(401);

    const newLoginCookie = await loginAs("pemantau_satu", "SandiBaru999!");
    expect(newLoginCookie).toContain("stock_session=");

    // Audit log recorded PASSWORD_CHANGE
    const logs = await db.select().from(auditLog);
    expect(
      logs.some(
        (l) =>
          l.action === "PASSWORD_CHANGE" &&
          l.actorUsername === "pemantau_satu" &&
          l.targetUsername === "pemantau_satu"
      )
    ).toBe(true);
  });
});
