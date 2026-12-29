import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { NextRequest } from "next/server";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { POST as postLogout } from "@/app/api/auth/logout/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { GET as getAdminStatus } from "@/app/api/admin/status/route";
import { proxy } from "@/proxy";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

describe("Authentication & RBAC (/api/auth/*, /api/admin/*)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-for-integration-suite";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE TABLE store_settings, users RESTART IDENTITY CASCADE");
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Auth",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "admin_toko",
        email: "admin@toko.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleIds.super_admin,
        isActive: true,
      },
      {
        username: "staf_gudang",
        email: "staf@toko.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
      {
        username: "staf_nonaktif",
        email: "nonaktif@toko.id",
        passwordHash: hashPassword("Nonaktif123!"),
        roleId: roleIds.warehouse_staff,
        isActive: false,
      },
    ]);
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("signs in with username and password and sets HttpOnly SameSite=Lax signed cookie", async () => {
    const req = new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: "admin_toko",
        password: "AdminSandi123!",
      }),
    });

    const res = await postLogin(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      user: {
        username: "admin_toko",
        email: "admin@toko.id",
        roleSlug: "super_admin",
      },
    });

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("stock_session=");
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).not.toMatch(/;\s*Secure\b/i);
  });

  it("signs in with email (case-insensitive) and sets Secure flag in production HTTPS", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      const req = new Request("https://stok.tokoberkah.id/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-proto": "https",
        },
        body: JSON.stringify({
          identifier: "STAF@TOKO.ID",
          password: "StafSandi123!",
        }),
      });

      const res = await postLogin(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.user).toMatchObject({
        username: "staf_gudang",
        roleSlug: "warehouse_staff",
      });

      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
      expect(setCookie).toMatch(/;\s*Secure\b/i);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });

  it("rejects invalid credentials and inactive accounts with Indonesian messages", async () => {
    const wrongPassRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "admin_toko", password: "SalahPassword!" }),
      })
    );
    expect(wrongPassRes.status).toBe(401);
    const wrongBody = await wrongPassRes.json();
    expect(wrongBody.error).toContain("salah");
    expect(wrongPassRes.headers.get("set-cookie")).toBeNull();

    const inactiveRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "staf_nonaktif", password: "Nonaktif123!" }),
      })
    );
    expect(inactiveRes.status).toBe(403);
    const inactiveBody = await inactiveRes.json();
    expect(inactiveBody.error).toContain("tidak aktif");
    expect(inactiveRes.headers.get("set-cookie")).toBeNull();
  });

  it("clears session cookie on POST /api/auth/logout", async () => {
    const res = await postLogout(
      new Request("http://localhost/api/auth/logout", { method: "POST" })
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("stock_session=;");
    expect(setCookie).toMatch(/Max-Age=0/i);
  });

  it("enforces 401 for unauthenticated/tampered/deactivated sessions and 403 for Staf on Admin endpoints", async () => {
    // 1. Unauthenticated -> 401
    const unauthMe = await getMe(new Request("http://localhost/api/auth/me"));
    expect(unauthMe.status).toBe(401);

    const unauthAdmin = await getAdminStatus(new Request("http://localhost/api/admin/status"));
    expect(unauthAdmin.status).toBe(401);

    // 2. Tampered cookie -> 401
    const tamperedMe = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: "stock_session=tampered.signature" },
      })
    );
    expect(tamperedMe.status).toBe(401);

    // 3. Staf session -> 200 on /api/auth/me, 403 on /api/admin/status
    const stafLoginRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "staf_gudang", password: "StafSandi123!" }),
      })
    );
    const stafCookie = extractCookiePair(stafLoginRes.headers.get("set-cookie") ?? "");

    const stafMe = await getMe(
      new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookie } })
    );
    expect(stafMe.status).toBe(200);
    expect((await stafMe.json()).user.roleSlug).toBe("warehouse_staff");

    const stafAdmin = await getAdminStatus(
      new Request("http://localhost/api/admin/status", { headers: { cookie: stafCookie } })
    );
    expect(stafAdmin.status).toBe(403);

    // 4. Admin session -> 200 on /api/admin/status
    const adminLoginRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "admin_toko", password: "AdminSandi123!" }),
      })
    );
    const adminCookie = extractCookiePair(adminLoginRes.headers.get("set-cookie") ?? "");

    const adminOk = await getAdminStatus(
      new Request("http://localhost/api/admin/status", { headers: { cookie: adminCookie } })
    );
    expect(adminOk.status).toBe(200);

    // 5. Deactivated user's existing cookie is rejected with 401
    await testDb.pool.query("UPDATE users SET is_active = false WHERE username = 'staf_gudang'");
    const deactivatedMe = await getMe(
      new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookie } })
    );
    expect(deactivatedMe.status).toBe(401);
  });

  it("redirects unauthenticated page requests to /login and allows authenticated requests", async () => {
    const unauthPageRes = await proxy(new NextRequest("http://localhost/barang"));
    expect(unauthPageRes.status).toBe(307);
    expect(new URL(unauthPageRes.headers.get("location")!).pathname).toBe("/login");

    const loginPageRes = await proxy(new NextRequest("http://localhost/login"));
    expect(loginPageRes.status).toBe(200);

    const loginRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "staf_gudang", password: "StafSandi123!" }),
      })
    );
    const cookiePair = extractCookiePair(loginRes.headers.get("set-cookie") ?? "");

    const authPageRes = await proxy(
      new NextRequest("http://localhost/barang", { headers: { cookie: cookiePair } })
    );
    expect(authPageRes.status).toBe(200);
  });
});
