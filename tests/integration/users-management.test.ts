import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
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
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/rbac";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds, type SystemRoleIdMap } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { GET as getUsers, POST as postUsers } from "@/app/api/admin/users/route";
import { PATCH as patchUser } from "@/app/api/admin/users/[id]/route";
import { POST as postResetPassword } from "@/app/api/admin/users/[id]/reset-password/route";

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

describe("Expanded User Management (/api/admin/users) — Ticket #38", () => {
  let testDb: TestDatabase;
  let roleIds: SystemRoleIdMap;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-ticket-38-users";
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
      businessName: "Toko Uji Pengguna #38",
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
        username: "staf_gudang",
        email: "staf@toko.id",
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

  it("supports nama_lengkap, dynamic roleId assignment, and soft deactivate/reactivate with session revocation", async () => {
    const superCookie = await loginAs("super_utama", "SuperSandi123!");

    // Create user with namaLengkap and dynamic roleId (purchasing_staff)
    const createRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({
          username: "pembelian_satu",
          email: "pembelian@toko.id",
          namaLengkap: "Andi Wijaya",
          password: "PasswordBaru123!",
          roleId: roleIds.purchasing_staff,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).user;
    expect(created).toMatchObject({
      username: "pembelian_satu",
      email: "pembelian@toko.id",
      namaLengkap: "Andi Wijaya",
      roleId: roleIds.purchasing_staff,
      roleSlug: "purchasing_staff",
      roleName: "Staf Pembelian",
      isActive: true,
    });

    // User signs in and has a valid session
    const userCookie = await loginAs("pembelian_satu", "PasswordBaru123!");
    const meBefore = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: userCookie },
      })
    );
    expect(meBefore.status).toBe(200);

    // Update namaLengkap and roleId to warehouse_manager
    const updateRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${created.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({
          namaLengkap: "Andi Wijaya Kusuma",
          roleId: roleIds.warehouse_manager,
        }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()).user;
    expect(updated).toMatchObject({
      namaLengkap: "Andi Wijaya Kusuma",
      roleId: roleIds.warehouse_manager,
      roleSlug: "warehouse_manager",
    });

    // Soft deactivate user
    const deactRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${created.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(deactRes.status).toBe(200);
    expect((await deactRes.json()).user.isActive).toBe(false);

    // Old session is rejected while inactive
    const meWhileInactive = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: userCookie },
      })
    );
    expect(meWhileInactive.status).toBe(401);

    // Reactivate user
    const reactRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${created.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({ isActive: true }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(reactRes.status).toBe(200);
    expect((await reactRes.json()).user.isActive).toBe(true);

    // Pre-deactivation cookie MUST remain revoked even after reactivation (session_version incremented on deactivate)
    const meAfterReactivateWithOldCookie = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: userCookie },
      })
    );
    expect(meAfterReactivateWithOldCookie.status).toBe(401);

    // Fresh login succeeds after reactivation
    const freshCookie = await loginAs("pembelian_satu", "PasswordBaru123!");
    const meFresh = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: freshCookie },
      })
    );
    expect(meFresh.status).toBe(200);

    // Verify audit log recorded USER_DEACTIVATE and USER_REACTIVATE
    const db = getDb();
    const logs = await db.select().from(auditLog);
    expect(logs.some((l) => l.action === "USER_DEACTIVATE" && l.targetUserId === created.id)).toBe(true);
    expect(logs.some((l) => l.action === "USER_REACTIVATE" && l.targetUserId === created.id)).toBe(true);
  });

  it("enforces anti-escalation: non-Super Admin with pengguna:* cannot assign, edit, or reset Super Admin", async () => {
    const db = getDb();
    // Create a custom role with pengguna:view, pengguna:create, pengguna:edit
    const [hrRole] = await db
      .insert(roles)
      .values({
        slug: "hr_operator",
        name: "Operator HR",
        description: "Mengelola akun staf non-Super Admin",
        isSystem: false,
      })
      .returning();

    const permRows = await db.select().from(permissions);
    const hrPermCodes = new Set<string>([
      ...DEFAULT_ROLE_PERMISSIONS.viewer,
      "pengguna:view",
      "pengguna:create",
      "pengguna:edit",
    ]);
    const needed = permRows.filter((p) => hrPermCodes.has(p.code));
    await db.insert(rolePermissions).values(
      needed.map((p) => ({ roleId: hrRole.id, permissionId: p.id }))
    );

    await db.insert(users).values({
      username: "hr_user",
      email: "hr@toko.id",
      namaLengkap: "Dewi HR",
      passwordHash: hashPassword("HrSandi123!"),
      roleId: hrRole.id,
      isActive: true,
    });

    const hrCookie = await loginAs("hr_user", "HrSandi123!");

    // Can list users
    const listRes = await getUsers(
      new Request("http://localhost/api/admin/users", {
        headers: { cookie: hrCookie },
      })
    );
    expect(listRes.status).toBe(200);

    // Can create regular user
    const createRegularRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({
          username: "staf_hr_created",
          email: "staf.hr@toko.id",
          namaLengkap: "Riko",
          password: "Password123!",
          roleId: roleIds.viewer,
        }),
      })
    );
    expect(createRegularRes.status).toBe(201);

    // Cannot create Super Admin
    const createSuperRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({
          username: "fake_super",
          email: "fake.super@toko.id",
          password: "Password123!",
          roleId: roleIds.super_admin,
        }),
      })
    );
    expect(createSuperRes.status).toBe(403);

    // Cannot promote staf_gudang (id=2) to Super Admin
    const promoteRes = await patchUser(
      new Request("http://localhost/api/admin/users/2", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({ roleId: roleIds.super_admin }),
      }),
      { params: Promise.resolve({ id: "2" }) }
    );
    expect(promoteRes.status).toBe(403);

    // Cannot edit Super Admin (id=1)
    const editSuperRes = await patchUser(
      new Request("http://localhost/api/admin/users/1", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({ namaLengkap: "Dibajak" }),
      }),
      { params: Promise.resolve({ id: "1" }) }
    );
    expect(editSuperRes.status).toBe(403);

    // Cannot reset Super Admin password (id=1)
    const resetSuperRes = await postResetPassword(
      new Request("http://localhost/api/admin/users/1/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({ password: "NewPassword123!" }),
      }),
      { params: Promise.resolve({ id: "1" }) }
    );
    expect(resetSuperRes.status).toBe(403);
  });

  it("blocks non-Super Admin from assigning or editing users with permissions exceeding actor's own role", async () => {
    const db = getDb();
    const [hrRole] = await db
      .insert(roles)
      .values({
        slug: "limited_user_mgr",
        name: "Manajer Akun Terbatas",
        description: "Hanya bisa mengelola pengguna tanpa eskalasi hak akses",
        isSystem: false,
      })
      .returning();

    const permRows = await db.select().from(permissions);
    const hrPermCodes = new Set<string>([
      ...DEFAULT_ROLE_PERMISSIONS.viewer,
      "pengguna:view",
      "pengguna:create",
      "pengguna:edit",
    ]);
    await db.insert(rolePermissions).values(
      permRows
        .filter((p) => hrPermCodes.has(p.code))
        .map((p) => ({ roleId: hrRole.id, permissionId: p.id }))
    );

    const [hrUser] = await db
      .insert(users)
      .values({
        username: "limited_mgr",
        email: "limited.mgr@toko.id",
        namaLengkap: "Manager Terbatas",
        passwordHash: hashPassword("Limited123!"),
        roleId: hrRole.id,
        isActive: true,
      })
      .returning();

    const [adminUser] = await db
      .insert(users)
      .values({
        username: "ops_admin",
        email: "ops.admin@toko.id",
        namaLengkap: "Admin Operasional",
        passwordHash: hashPassword("OpsAdmin123!"),
        roleId: roleIds.admin,
        isActive: true,
      })
      .returning();

    const [viewerUser] = await db
      .insert(users)
      .values({
        username: "viewer_target",
        email: "viewer.target@toko.id",
        namaLengkap: "Target Pemantau",
        passwordHash: hashPassword("Viewer123!"),
        roleId: roleIds.viewer,
        isActive: true,
      })
      .returning();

    const hrCookie = await loginAs("limited_mgr", "Limited123!");

    // 1. Cannot create an Admin user (Admin has permissions hrRole lacks)
    const createAdminRes = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({
          username: "escalated_admin",
          email: "escalated.admin@toko.id",
          password: "Password123!",
          roleId: roleIds.admin,
        }),
      })
    );
    expect(createAdminRes.status).toBe(403);
    expect((await createAdminRes.json()).error).toBe(
      "Tidak dapat menetapkan atau mengubah pengguna dengan hak akses yang melebihi peran Anda."
    );

    // 2. Cannot promote a viewer user to Admin
    const promoteViewerRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${viewerUser.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({ roleId: roleIds.admin }),
      }),
      { params: Promise.resolve({ id: String(viewerUser.id) }) }
    );
    expect(promoteViewerRes.status).toBe(403);
    expect((await promoteViewerRes.json()).error).toBe(
      "Tidak dapat menetapkan atau mengubah pengguna dengan hak akses yang melebihi peran Anda."
    );

    // 3. Cannot self-promote to Admin
    const selfPromoteRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${hrUser.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({ roleId: roleIds.admin }),
      }),
      { params: Promise.resolve({ id: String(hrUser.id) }) }
    );
    expect(selfPromoteRes.status).toBe(403);

    // 4. Cannot edit an existing Admin user (target's current role has permissions actor lacks)
    const editAdminRes = await patchUser(
      new Request(`http://localhost/api/admin/users/${adminUser.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: hrCookie,
        },
        body: JSON.stringify({ namaLengkap: "Diubah Tanpa Izin" }),
      }),
      { params: Promise.resolve({ id: String(adminUser.id) }) }
    );
    expect(editAdminRes.status).toBe(403);
    expect((await editAdminRes.json()).error).toBe(
      "Tidak dapat menetapkan atau mengubah pengguna dengan hak akses yang melebihi peran Anda."
    );
  });

  it("revokes all active sessions via session_version on admin password reset", async () => {
    const superCookie = await loginAs("super_utama", "SuperSandi123!");
    const stafCookieA = await loginAs("staf_gudang", "StafSandi123!");
    const stafCookieB = await loginAs("staf_gudang", "StafSandi123!");

    // Both sessions work before reset
    expect(
      (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookieA } }))).status
    ).toBe(200);
    expect(
      (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookieB } }))).status
    ).toBe(200);

    // Admin resets staf_gudang password
    const resetRes = await postResetPassword(
      new Request("http://localhost/api/admin/users/2/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({ password: "ResetSandiBaru123!" }),
      }),
      { params: Promise.resolve({ id: "2" }) }
    );
    expect(resetRes.status).toBe(200);

    // Both existing sessions are immediately revoked
    expect(
      (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookieA } }))).status
    ).toBe(401);
    expect(
      (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookieB } }))).status
    ).toBe(401);

    // Verify session_version incremented in DB
    const db = getDb();
    const [stafRow] = await db.select().from(users).where(eq(users.id, 2));
    expect(stafRow?.sessionVersion).toBe(2);

    // New password logs in cleanly
    const newCookie = await loginAs("staf_gudang", "ResetSandiBaru123!");
    expect(
      (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: newCookie } }))).status
    ).toBe(200);
  });

  it("prevents concurrent deactivation of the last two active Super Admins via FOR UPDATE locking", async () => {
    const superCookie = await loginAs("super_utama", "SuperSandi123!");

    // Create second Super Admin
    const createSecond = await postUsers(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({
          username: "super_dua",
          email: "super2@toko.id",
          namaLengkap: "Super Kedua",
          password: "SuperDua123!",
          roleId: roleIds.super_admin,
        }),
      })
    );
    expect(createSecond.status).toBe(201);
    const secondId = (await createSecond.json()).user.id as number;
    const secondSuperCookie = await loginAs("super_dua", "SuperDua123!");

    // Fire two concurrent deactivation requests: super_utama deactivates super_dua, and super_dua deactivates super_utama
    const [res1, res2] = await Promise.all([
      patchUser(
        new Request(`http://localhost/api/admin/users/${secondId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            cookie: superCookie,
          },
          body: JSON.stringify({ isActive: false }),
        }),
        { params: Promise.resolve({ id: String(secondId) }) }
      ),
      patchUser(
        new Request("http://localhost/api/admin/users/1", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            cookie: secondSuperCookie,
          },
          body: JSON.stringify({ isActive: false }),
        }),
        { params: Promise.resolve({ id: "1" }) }
      ),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses[0]).toBe(200);
    expect([400, 401]).toContain(statuses[1]);

    // Verify exactly one active Super Admin remains in DB (never 0)
    const db = getDb();
    const allSupers = await db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(eq(users.roleId, roleIds.super_admin));
    expect(allSupers).toHaveLength(2);
    const remainingActive = allSupers.filter((u) => u.isActive);
    expect(remainingActive).toHaveLength(1);

    // Attempting to deactivate the sole remaining Super Admin always returns 400
    const survivorCookie =
      remainingActive[0]!.id === 1 ? superCookie : secondSuperCookie;
    const blockLast = await patchUser(
      new Request(`http://localhost/api/admin/users/${remainingActive[0]!.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: survivorCookie,
        },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: String(remainingActive[0]!.id) }) }
    );
    expect(blockLast.status).toBe(400);
    expect((await blockLast.json()).error).toContain("Super Admin aktif terakhir");
  });
});
