import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getAdminAuditLogs } from "@/app/api/admin/audit-logs/route";
import { GET as getAdminStoreSettings } from "@/app/api/admin/store-settings/route";
import { POST as postResetPassword } from "@/app/api/admin/users/[id]/reset-password/route";
import { GET as getAdminUsers } from "@/app/api/admin/users/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { POST as postBarang } from "@/app/api/barang/route";
import { POST as postMutasiOpname } from "@/app/api/mutasi-stok/opname/route";
import { GET as getMutasiStok, POST as postMutasiStok } from "@/app/api/mutasi-stok/route";
import { GET as getReportSisaStok } from "@/app/api/reports/sisa-stok/route";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  permissions,
  rolePermissions,
  roles,
  satuan,
  storeSettings,
  users,
} from "@/db/schema";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const TEST_AUTH_SECRET = "test-auth-secret-for-rbac-foundation";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

function createLegacyV1Cookie(userId: number, role: "ADMIN" | "STAF"): string {
  const payload = {
    userId,
    role,
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", TEST_AUTH_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${SESSION_COOKIE_NAME}=${encoded}.${sig}`;
}

async function loginAs(identifier: string, password: string) {
  const res = await postLogin(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    })
  );
  expect(res.status).toBe(200);
  const cookie = extractCookiePair(res.headers.get("set-cookie") ?? "");
  const body = await res.json();
  return { cookie, body };
}

describe("RBAC Foundation & Session v2 (Ticket #35)", () => {
  let testDb: TestDatabase;
  const tsxCli = path.resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const cliScript = path.resolve(process.cwd(), "src/cli/admin-reset-password.ts");

  let roleIdBySlug: Record<string, number>;
  let superAdminId: number;
  let adminId: number;
  let managerId: number;
  let staffId: number;
  let viewerId: number;
  let barangId: number;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();

    const allRoles = await db.select().from(roles);
    roleIdBySlug = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko Uji RBAC",
      setupCompletedAt: new Date(),
    });

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [item] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-RBAC-01",
        namaBarang: "Kopi Arabika",
        satuanId: pcs.id,
        sisaStok: "10.00",
        stokMinimum: "2.00",
      })
      .returning();
    barangId = item.id;

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "superadmin",
          email: "superadmin@toko.id",
          namaLengkap: "Pemilik Toko",
          passwordHash: hashPassword("SuperAdmin123!"),
          roleId: roleIdBySlug.super_admin,
          isActive: true,
        },
        {
          username: "op_admin",
          email: "admin@toko.id",
          namaLengkap: "Admin Operasional",
          passwordHash: hashPassword("OpAdmin123!"),
          roleId: roleIdBySlug.admin,
          isActive: true,
        },
        {
          username: "manajer_gudang",
          email: "manajer@toko.id",
          namaLengkap: "Manajer Gudang",
          passwordHash: hashPassword("Manajer123!"),
          roleId: roleIdBySlug.warehouse_manager,
          isActive: true,
        },
        {
          username: "staf_gudang",
          email: "staf@toko.id",
          namaLengkap: "Staf Gudang",
          passwordHash: hashPassword("StafGudang123!"),
          roleId: roleIdBySlug.warehouse_staff,
          isActive: true,
        },
        {
          username: "pemantau",
          email: "viewer@toko.id",
          namaLengkap: "Pemantau",
          passwordHash: hashPassword("Pemantau123!"),
          roleId: roleIdBySlug.viewer,
          isActive: true,
        },
        {
          username: "superadmin_nonaktif",
          email: "superadmin-off@toko.id",
          passwordHash: hashPassword("SuperAdminOff123!"),
          roleId: roleIdBySlug.super_admin,
          isActive: false,
        },
      ])
      .returning();

    superAdminId = insertedUsers[0].id;
    adminId = insertedUsers[1].id;
    managerId = insertedUsers[2].id;
    staffId = insertedUsers[3].id;
    viewerId = insertedUsers[4].id;
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("issues v2 session cookies, updates last_login_at, and cleanly rejects legacy v1 cookies", async () => {
    const legacyCookie = createLegacyV1Cookie(superAdminId, "ADMIN");
    const legacyRes = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: legacyCookie },
      })
    );
    expect(legacyRes.status).toBe(401);

    const { cookie, body } = await loginAs("superadmin", "SuperAdmin123!");
    expect(body.user).toMatchObject({
      id: superAdminId,
      username: "superadmin",
      roleSlug: "super_admin",
      roleName: "Super Admin",
      isSuperAdmin: true,
    });

    // Verify last_login_at was updated in DB
    const db = getDb();
    const [dbUser] = await db
      .select({ lastLoginAt: users.lastLoginAt, sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, superAdminId));
    expect(dbUser.lastLoginAt).toBeInstanceOf(Date);
    expect(dbUser.sessionVersion).toBe(1);

    // Verify v2 cookie works on /api/auth/me
    const meRes = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie },
      })
    );
    expect(meRes.status).toBe(200);
  });

  it("enforces requirePermission per role with Super Admin implicit wildcard bypass and instant propagation", async () => {
    const superAdmin = await loginAs("superadmin", "SuperAdmin123!");
    const admin = await loginAs("op_admin", "OpAdmin123!");
    const manager = await loginAs("manajer_gudang", "Manajer123!");
    const staff = await loginAs("staf_gudang", "StafGudang123!");
    const viewer = await loginAs("pemantau", "Pemantau123!");

    // Admin can create barang (barang:create) but CANNOT access pengguna/audit-logs/store-settings
    const adminCreateBarang = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: admin.cookie },
        body: JSON.stringify({
          kodeSku: "SKU-ADM-01",
          namaBarang: "Gula Pasir",
          satuanId: 1,
          stokMinimum: 1,
        }),
      })
    );
    expect(adminCreateBarang.status).toBe(201);

    expect(
      (
        await getAdminUsers(
          new Request("http://localhost/api/admin/users", {
            headers: { cookie: admin.cookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getAdminAuditLogs(
          new Request("http://localhost/api/admin/audit-logs", {
            headers: { cookie: admin.cookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getAdminStoreSettings(
          new Request("http://localhost/api/admin/store-settings", {
            headers: { cookie: admin.cookie },
          })
        )
      ).status
    ).toBe(403);

    // Staf Gudang can record MASUK (barang_masuk:create) but gets 403 on OPNAME finalize (stok_opname:finalize) & reports
    const stafMasuk = await postMutasiStok(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staff.cookie },
        body: JSON.stringify({
          barangId,
          type: "MASUK",
          quantity: 5,
          note: "Terima barang",
        }),
      })
    );
    expect(stafMasuk.status).toBe(201);

    const stafOpname = await postMutasiOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staff.cookie },
        body: JSON.stringify({
          barangId,
          actualQuantity: 14,
          note: "Coba opname",
        }),
      })
    );
    expect(stafOpname.status).toBe(403);

    // Manajer Gudang CAN finalize OPNAME (stok_opname:finalize)
    const managerOpname = await postMutasiOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: manager.cookie },
        body: JSON.stringify({
          barangId,
          actualQuantity: 14,
          note: "Opname manajer",
        }),
      })
    );
    expect(managerOpname.status).toBe(201);

    // Pemantau can export Sisa Stok report (laporan_inventaris:view + laporan:export) but gets 403 on mutasi history & create
    expect(
      (
        await getReportSisaStok(
          new Request("http://localhost/api/reports/sisa-stok?format=csv", {
            headers: { cookie: viewer.cookie },
          })
        )
      ).status
    ).toBe(200);
    expect(
      (
        await getMutasiStok(
          new Request("http://localhost/api/mutasi-stok", {
            headers: { cookie: viewer.cookie },
          })
        )
      ).status
    ).toBe(403);

    // Instant propagation: grant pengguna:view to Admin in DB -> immediate 200 without re-login
    const db = getDb();
    const [penggunaViewPerm] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.code, "pengguna:view"));
    await db
      .insert(rolePermissions)
      .values({ roleId: roleIdBySlug.admin, permissionId: penggunaViewPerm.id })
      .onConflictDoNothing();

    expect(
      (
        await getAdminUsers(
          new Request("http://localhost/api/admin/users", {
            headers: { cookie: admin.cookie },
          })
        )
      ).status
    ).toBe(200);

    // Super Admin implicit wildcard bypass: even if all role_permissions rows for super_admin are deleted, Super Admin STILL passes
    await db
      .delete(rolePermissions)
      .where(eq(rolePermissions.roleId, roleIdBySlug.super_admin));

    expect(
      (
        await getAdminUsers(
          new Request("http://localhost/api/admin/users", {
            headers: { cookie: superAdmin.cookie },
          })
        )
      ).status
    ).toBe(200);
    expect(
      (
        await getAdminStoreSettings(
          new Request("http://localhost/api/admin/store-settings", {
            headers: { cookie: superAdmin.cookie },
          })
        )
      ).status
    ).toBe(200);

    // Suppress unused vars lint
    expect([adminId, managerId, staffId, viewerId].every((id) => id > 0)).toBe(true);
  });

  it("increments session_version and revokes active sessions on API password reset and CLI recovery", async () => {
    const superAdmin = await loginAs("superadmin", "SuperAdmin123!");
    const staff = await loginAs("staf_gudang", "StafGudang123!");

    // Verify staff session is currently valid
    expect(
      (
        await getMe(
          new Request("http://localhost/api/auth/me", {
            headers: { cookie: staff.cookie },
          })
        )
      ).status
    ).toBe(200);

    // Super Admin resets staff password via API -> staff's existing cookie is immediately revoked (401)
    const resetRes = await postResetPassword(
      new Request(`http://localhost/api/admin/users/${staffId}/reset-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: superAdmin.cookie,
        },
        body: JSON.stringify({ password: "NewStafPassword123!" }),
      }),
      { params: Promise.resolve({ id: String(staffId) }) }
    );
    expect(resetRes.status).toBe(200);

    expect(
      (
        await getMe(
          new Request("http://localhost/api/auth/me", {
            headers: { cookie: staff.cookie },
          })
        )
      ).status
    ).toBe(401);

    // CLI admin:reset-password resets active Super Admin and revokes its active session
    const output = execFileSync(
      process.execPath,
      [tsxCli, cliScript, "--identifier", "superadmin", "--password", "RecoveredSuper123!"],
      {
        env: { ...process.env, DATABASE_URL: testDb.connectionString },
        encoding: "utf8",
      }
    );
    expect(output).toContain("superadmin");

    expect(
      (
        await getMe(
          new Request("http://localhost/api/auth/me", {
            headers: { cookie: superAdmin.cookie },
          })
        )
      ).status
    ).toBe(401);

    // Re-login with new password succeeds with session_version = 2
    const relogin = await loginAs("superadmin", "RecoveredSuper123!");
    expect(relogin.body.user.sessionVersion).toBe(2);

    // CLI rejects non-Super-Admin (op_admin, staf_gudang) and inactive Super Admin
    for (const badIdentifier of ["op_admin", "staf_gudang", "superadmin_nonaktif"]) {
      expect(() =>
        execFileSync(
          process.execPath,
          [tsxCli, cliScript, "--identifier", badIdentifier, "--password", "SandiDarurat123!"],
          {
            env: { ...process.env, DATABASE_URL: testDb.connectionString },
            stdio: "pipe",
          }
        )
      ).toThrow();
    }
  });
});
