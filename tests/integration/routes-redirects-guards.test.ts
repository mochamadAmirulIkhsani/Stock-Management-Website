import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { storeSettings, users } from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { proxy } from "@/proxy";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

describe("Proxy HTTP 308 Legacy Redirects & HTTP 403 Route Guards", () => {
  let testDb: TestDatabase;
  let superAdminCookie: string;
  let staffCookie: string;
  let viewerCookie: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-route-guard-secret";
    await runMigrations(testDb.connectionString);

    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Route Guard Test",
      setupCompletedAt: new Date(),
    });

    const [superAdmin, staff, viewer] = await db
      .insert(users)
      .values([
        {
          username: "super_route_test",
          email: "super-route@test.id",
          passwordHash: hashPassword("SuperSandi123!"),
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "staf_route_test",
          email: "staf-route@test.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "viewer_route_test",
          email: "viewer-route@test.id",
          passwordHash: hashPassword("ViewerSandi123!"),
          roleId: roleIds.viewer,
          isActive: true,
        },
      ])
      .returning();

    superAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(superAdmin.id, superAdmin.sessionVersion)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staff.id, staff.sessionVersion)}`;
    viewerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(viewer.id, viewer.sessionVersion)}`;
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("returns HTTP 308 permanent redirects for all 6 v1 legacy routes and preserves query strings", async () => {
    const cases: Array<[string, string]> = [
      ["/kategori", "http://localhost:3000/barang/kategori"],
      ["/satuan", "http://localhost:3000/barang/satuan"],
      [
        "/mutasi?type=MASUK&barangId=42",
        "http://localhost:3000/inventaris/mutasi?type=MASUK&barangId=42",
      ],
      ["/admin/users", "http://localhost:3000/pengguna"],
      ["/admin/audit-log", "http://localhost:3000/log-aktivitas/pengguna"],
      ["/admin/settings", "http://localhost:3000/pengaturan/profil-usaha"],
    ];

    for (const [legacyPath, expectedLocation] of cases) {
      const req = new NextRequest(`http://localhost:3000${legacyPath}`, {
        headers: { cookie: superAdminCookie },
      });
      const res = await proxy(req);
      expect(res.status, `Expected 308 for ${legacyPath}`).toBe(308);
      expect(res.headers.get("location")).toBe(expectedLocation);
    }
  });

  it("returns HTTP 403 when authenticated users directly access unauthorized canonical routes", async () => {
    const staffDenied = [
      "/barang/kategori",
      "/barang/satuan",
      "/pemasok",
      "/pelanggan",
      "/pengguna",
      "/pengguna/tambah",
      "/peran",
      "/peran/buat",
      "/log-aktivitas/pengguna",
      "/pengaturan/umum",
      "/pengaturan/keamanan",
    ];

    for (const deniedPath of staffDenied) {
      const req = new NextRequest(`http://localhost:3000${deniedPath}`, {
        headers: { cookie: staffCookie },
      });
      const res = await proxy(req);
      expect(res.status, `Expected 403 for Staf on ${deniedPath}`).toBe(403);
    }

    // Viewer is denied /inventaris/mutasi with 403
    const viewerMutasiRes = await proxy(
      new NextRequest("http://localhost:3000/inventaris/mutasi", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(viewerMutasiRes.status).toBe(403);
  });

  it("allows authorized users on permitted canonical routes", async () => {
    const staffAllowed = ["/", "/barang", "/inventaris/mutasi", "/akun/profil"];
    for (const allowedPath of staffAllowed) {
      const req = new NextRequest(`http://localhost:3000${allowedPath}`, {
        headers: { cookie: staffCookie },
      });
      const res = await proxy(req);
      expect(res.status, `Expected 200 pass-through for Staf on ${allowedPath}`).toBe(200);
    }

    const superAllowed = [
      "/barang/kategori",
      "/barang/satuan",
      "/inventaris/mutasi",
      "/pemasok",
      "/pelanggan",
      "/pengguna",
      "/peran",
      "/log-aktivitas/pengguna",
      "/pengaturan/umum",
      "/pengaturan/profil-usaha",
      "/pengaturan/keamanan",
    ];
    for (const allowedPath of superAllowed) {
      const req = new NextRequest(`http://localhost:3000${allowedPath}`, {
        headers: { cookie: superAdminCookie },
      });
      const res = await proxy(req);
      expect(res.status, `Expected 200 pass-through for Super Admin on ${allowedPath}`).toBe(200);
    }
  });
});
