import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { POST as postBarang } from "@/app/api/barang/route";
import { GET as getPermissions } from "@/app/api/permissions/route";
import { POST as postResetRole } from "@/app/api/roles/[id]/reset/route";
import {
  DELETE as deleteRole,
  GET as getRoleById,
  PATCH as patchRole,
} from "@/app/api/roles/[id]/route";
import { GET as getRoles, POST as postRoles } from "@/app/api/roles/route";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { auditLog, roles, satuan, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  SYSTEM_ROLES,
} from "@/lib/rbac";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const TEST_AUTH_SECRET = "test-auth-secret-for-roles-permissions";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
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

describe("Roles & Permissions API (Ticket #37)", () => {
  let testDb: TestDatabase;
  let roleIdBySlug: Record<string, number>;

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
    await testDb.pool.query("DELETE FROM roles WHERE is_system = false");

    const db = getDb();
    const allRoles = await db.select().from(roles);
    roleIdBySlug = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko Uji Peran",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "superadmin",
        email: "superadmin@toko.id",
        namaLengkap: "Super Admin Utama",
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
        username: "staf_gudang",
        email: "staf@toko.id",
        namaLengkap: "Staf Gudang",
        passwordHash: hashPassword("StafGudang123!"),
        roleId: roleIdBySlug.warehouse_staff,
        isActive: true,
      },
      {
        username: "staf_nonaktif",
        email: "staf2@toko.id",
        namaLengkap: "Staf Nonaktif",
        passwordHash: hashPassword("StafNonaktif123!"),
        roleId: roleIdBySlug.warehouse_staff,
        isActive: false,
      },
    ]);
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("enforces auth/permissions and lists all 6 system roles with assigned user counts and grouped permissions", async () => {
    // Unauthenticated -> 401
    const unauthRoles = await getRoles(new Request("http://localhost/api/roles"));
    expect(unauthRoles.status).toBe(401);

    const unauthPerms = await getPermissions(
      new Request("http://localhost/api/permissions")
    );
    expect(unauthPerms.status).toBe(401);

    // User without peran:view / peran:manage -> 403
    const { cookie: adminCookie } = await loginAs("op_admin", "OpAdmin123!");
    const forbiddenRoles = await getRoles(
      new Request("http://localhost/api/roles", {
        headers: { cookie: adminCookie },
      })
    );
    expect(forbiddenRoles.status).toBe(403);

    const forbiddenPerms = await getPermissions(
      new Request("http://localhost/api/permissions", {
        headers: { cookie: adminCookie },
      })
    );
    expect(forbiddenPerms.status).toBe(403);

    // Super Admin -> 200 with all 6 system roles + accurate user counts (including inactive users)
    const { cookie: superCookie } = await loginAs("superadmin", "SuperAdmin123!");
    const rolesRes = await getRoles(
      new Request("http://localhost/api/roles", {
        headers: { cookie: superCookie },
      })
    );
    expect(rolesRes.status).toBe(200);
    const rolesData = await rolesRes.json();
    expect(rolesData.roles).toHaveLength(SYSTEM_ROLES.length);

    const superRole = rolesData.roles.find(
      (r: { slug: string }) => r.slug === "super_admin"
    );
    expect(superRole).toBeDefined();
    expect(superRole.isSystem).toBe(true);
    expect(superRole.userCount).toBe(1);
    expect(superRole.permissions).toHaveLength(PERMISSION_CATALOG.length);

    const staffRole = rolesData.roles.find(
      (r: { slug: string }) => r.slug === "warehouse_staff"
    );
    expect(staffRole).toBeDefined();
    expect(staffRole.isSystem).toBe(true);
    expect(staffRole.userCount).toBe(2); // 1 active + 1 inactive

    // Permissions catalog grouped by module
    const permsRes = await getPermissions(
      new Request("http://localhost/api/permissions", {
        headers: { cookie: superCookie },
      })
    );
    expect(permsRes.status).toBe(200);
    const permsData = await permsRes.json();
    expect(permsData.permissions).toHaveLength(PERMISSION_CATALOG.length);
    expect(permsData.groups.length).toBeGreaterThanOrEqual(15);
    expect(permsData.groups[0].module).toBe("Beranda");
  });

  it("creates custom roles with unique name/slug validation, audit logging, and anti-privilege-escalation", async () => {
    const { cookie: superCookie } = await loginAs("superadmin", "SuperAdmin123!");

    // Create custom role with auto-generated slug
    const createRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: superCookie,
        },
        body: JSON.stringify({
          name: "Auditor Stok",
          description: "Memantau stok dan mutasi untuk audit internal",
          permissions: ["beranda:view", "barang:view", "stok:view", "mutasi_stok:view"],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.role.name).toBe("Auditor Stok");
    expect(createdBody.role.slug).toBe("auditor_stok");
    expect(createdBody.role.isSystem).toBe(false);
    expect(createdBody.role.permissions).toEqual(
      expect.arrayContaining(["beranda:view", "barang:view", "stok:view", "mutasi_stok:view"])
    );

    // Duplicate name (case-insensitive) -> 409
    const dupNameRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "auditor stok",
          slug: "auditor_lain",
          permissions: ["beranda:view"],
        }),
      })
    );
    expect(dupNameRes.status).toBe(409);

    // Duplicate slug -> 409
    const dupSlugRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Auditor Lain",
          slug: "auditor_stok",
          permissions: ["beranda:view"],
        }),
      })
    );
    expect(dupSlugRes.status).toBe(409);

    // Unknown permission code -> 400
    const badPermRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Peran Salah",
          permissions: ["tidak_ada:view"],
        }),
      })
    );
    expect(badPermRes.status).toBe(400);

    // Audit log recorded ROLE_CREATE
    const db = getDb();
    const logs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ROLE_CREATE"));
    expect(logs.length).toBe(1);
    expect(logs[0].actorUsername).toBe("superadmin");

    // Non-Super-Admin role manager with peran:manage + barang:view (but NOT cadangan:manage)
    const managerRoleRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Delegasi Peran",
          permissions: ["peran:view", "peran:manage", "beranda:view", "barang:view"],
        }),
      })
    );
    expect(managerRoleRes.status).toBe(201);
    const managerRole = (await managerRoleRes.json()).role;

    await db.insert(users).values({
      username: "delegasi",
      email: "delegasi@toko.id",
      namaLengkap: "Delegasi Peran",
      passwordHash: hashPassword("Delegasi123!"),
      roleId: managerRole.id,
      isActive: true,
    });

    const { cookie: delegasiCookie } = await loginAs("delegasi", "Delegasi123!");

    // Anti privilege-escalation: cannot grant cadangan:manage which actor does not hold -> 403
    const escalateRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: delegasiCookie },
        body: JSON.stringify({
          name: "Eskalasi",
          permissions: ["beranda:view", "cadangan:manage"],
        }),
      })
    );
    expect(escalateRes.status).toBe(403);

    // Can create a role with subset of permissions actor holds -> 201
    const okSubRoleRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: delegasiCookie },
        body: JSON.stringify({
          name: "Pengamat Barang",
          permissions: ["beranda:view", "barang:view"],
        }),
      })
    );
    expect(okSubRoleRes.status).toBe(201);
  });

  it("enforces Super Admin lock, system-role customization + reset-to-defaults, and anti-escalation on PATCH/reset", async () => {
    const { cookie: superCookie } = await loginAs("superadmin", "SuperAdmin123!");

    // Super Admin role is locked even for Super Admin
    const patchSuperRes = await patchRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.super_admin}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({ permissions: ["beranda:view"] }),
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.super_admin) }) }
    );
    expect(patchSuperRes.status).toBe(403);

    const resetSuperRes = await postResetRole(
      new Request(
        `http://localhost/api/roles/${roleIdBySlug.super_admin}/reset`,
        { method: "POST", headers: { cookie: superCookie } }
      ),
      { params: Promise.resolve({ id: String(roleIdBySlug.super_admin) }) }
    );
    expect(resetSuperRes.status).toBe(403);

    // Non-Super-Admin system role (viewer) CAN be customized
    const patchViewerRes = await patchRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.viewer}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          permissions: ["beranda:view", "barang:view"],
        }),
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.viewer) }) }
    );
    expect(patchViewerRes.status).toBe(200);
    const patchedViewer = (await patchViewerRes.json()).role;
    expect(patchedViewer.permissions).toEqual(
      expect.arrayContaining(["beranda:view", "barang:view"])
    );
    expect(patchedViewer.permissions).toHaveLength(2);

    // Renaming a system role is rejected (400)
    const renameSystemRes = await patchRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.viewer}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({ name: "Nama Baru Sistem" }),
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.viewer) }) }
    );
    expect(renameSystemRes.status).toBe(400);

    // One-click reset-to-defaults restores viewer's default permissions
    const resetViewerRes = await postResetRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.viewer}/reset`, {
        method: "POST",
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.viewer) }) }
    );
    expect(resetViewerRes.status).toBe(200);
    const resetViewer = (await resetViewerRes.json()).role;
    expect(resetViewer.permissions.sort()).toEqual(
      [...DEFAULT_ROLE_PERMISSIONS.viewer].sort()
    );

    // Create a custom role, verify GET by id, edit metadata + permissions, and reject reset on custom role
    const createCustomRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Koordinator Stok",
          permissions: ["beranda:view"],
        }),
      })
    );
    const customRole = (await createCustomRes.json()).role;

    const getCustomRes = await getRoleById(
      new Request(`http://localhost/api/roles/${customRole.id}`, {
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(customRole.id) }) }
    );
    expect(getCustomRes.status).toBe(200);

    const editCustomRes = await patchRole(
      new Request(`http://localhost/api/roles/${customRole.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Koordinator Stok Utama",
          description: "Koordinator harian",
          permissions: ["beranda:view", "barang:view"],
        }),
      }),
      { params: Promise.resolve({ id: String(customRole.id) }) }
    );
    expect(editCustomRes.status).toBe(200);
    const editedCustom = (await editCustomRes.json()).role;
    expect(editedCustom.name).toBe("Koordinator Stok Utama");
    expect(editedCustom.permissions).toHaveLength(2);

    const resetCustomRes = await postResetRole(
      new Request(`http://localhost/api/roles/${customRole.id}/reset`, {
        method: "POST",
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(customRole.id) }) }
    );
    expect(resetCustomRes.status).toBe(400);

    // Non-Super-Admin role manager anti-escalation on PATCH and reset
    const delegasiRoleRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Admin Peran Terbatas",
          permissions: ["peran:view", "peran:manage", "beranda:view"],
        }),
      })
    );
    const delegasiRole = (await delegasiRoleRes.json()).role;
    const db = getDb();
    await db.insert(users).values({
      username: "delegasi_patch",
      email: "delegasi_patch@toko.id",
      passwordHash: hashPassword("Delegasi123!"),
      roleId: delegasiRole.id,
      isActive: true,
    });
    const { cookie: delegasiCookie } = await loginAs(
      "delegasi_patch",
      "Delegasi123!"
    );

    // Cannot grant barang:delete which delegasi does not hold
    const escalatePatch = await patchRole(
      new Request(`http://localhost/api/roles/${customRole.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: delegasiCookie },
        body: JSON.stringify({
          permissions: ["beranda:view", "barang:delete"],
        }),
      }),
      { params: Promise.resolve({ id: String(customRole.id) }) }
    );
    expect(escalatePatch.status).toBe(403);

    // Cannot reset admin role whose defaults contain permissions delegasi does not hold
    const escalateReset = await postResetRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.admin}/reset`, {
        method: "POST",
        headers: { cookie: delegasiCookie },
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.admin) }) }
    );
    expect(escalateReset.status).toBe(403);

    // Verify audit logs were recorded
    const permLogs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ROLE_PERMISSIONS_UPDATE"));
    expect(permLogs.length).toBeGreaterThanOrEqual(2);

    const resetLogs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ROLE_RESET_DEFAULTS"));
    expect(resetLogs.length).toBe(1);
  });

  it("forbids deleting system roles and rejects deleting custom roles assigned to active or inactive users with 409", async () => {
    const { cookie: superCookie } = await loginAs("superadmin", "SuperAdmin123!");

    // Deleting system role -> 403
    const delSystemRes = await deleteRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.viewer}`, {
        method: "DELETE",
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.viewer) }) }
    );
    expect(delSystemRes.status).toBe(403);

    // Create custom role
    const createRes = await postRoles(
      new Request("http://localhost/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          name: "Peran Sementara",
          permissions: ["beranda:view"],
        }),
      })
    );
    const tempRole = (await createRes.json()).role;

    const db = getDb();
    const [assignedUser] = await db
      .insert(users)
      .values({
        username: "user_temp_role",
        email: "temp@toko.id",
        passwordHash: hashPassword("TempUser123!"),
        roleId: tempRole.id,
        isActive: true,
      })
      .returning();

    // Assigned to active user -> 409
    const delActiveRes = await deleteRole(
      new Request(`http://localhost/api/roles/${tempRole.id}`, {
        method: "DELETE",
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(tempRole.id) }) }
    );
    expect(delActiveRes.status).toBe(409);

    // Deactivate user; still assigned -> 409 (ON DELETE RESTRICT)
    await db
      .update(users)
      .set({ isActive: false })
      .where(eq(users.id, assignedUser.id));

    const delInactiveRes = await deleteRole(
      new Request(`http://localhost/api/roles/${tempRole.id}`, {
        method: "DELETE",
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(tempRole.id) }) }
    );
    expect(delInactiveRes.status).toBe(409);

    // Reassign user to viewer; now custom role has 0 users -> 200
    await db
      .update(users)
      .set({ roleId: roleIdBySlug.viewer })
      .where(eq(users.id, assignedUser.id));

    const delOkRes = await deleteRole(
      new Request(`http://localhost/api/roles/${tempRole.id}`, {
        method: "DELETE",
        headers: { cookie: superCookie },
      }),
      { params: Promise.resolve({ id: String(tempRole.id) }) }
    );
    expect(delOkRes.status).toBe(200);

    const delLogs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ROLE_DELETE"));
    expect(delLogs.length).toBe(1);
  });

  it("propagates permission updates immediately on the user's next request without forcing logout", async () => {
    const db = getDb();
    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();

    const { cookie: superCookie } = await loginAs("superadmin", "SuperAdmin123!");
    const { cookie: staffCookie } = await loginAs("staf_gudang", "StafGudang123!");

    // Initially warehouse_staff lacks barang:create -> 403
    const deniedBefore = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          kodeSku: "SKU-PROP-01",
          namaBarang: "Barang Uji Propagasi",
          satuanId: pcs.id,
          stokMinimum: 0,
        }),
      })
    );
    expect(deniedBefore.status).toBe(403);

    // Super Admin grants barang:create to warehouse_staff
    const grantRes = await patchRole(
      new Request(`http://localhost/api/roles/${roleIdBySlug.warehouse_staff}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: superCookie },
        body: JSON.stringify({
          permissions: [...DEFAULT_ROLE_PERMISSIONS.warehouse_staff, "barang:create"],
        }),
      }),
      { params: Promise.resolve({ id: String(roleIdBySlug.warehouse_staff) }) }
    );
    expect(grantRes.status).toBe(200);

    // Same staffCookie (NO logout/re-login) immediately sees barang:create in /api/auth/me
    const meRes = await getMe(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: staffCookie },
      })
    );
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.user.permissions).toContain("barang:create");

    // Same staffCookie immediately succeeds on POST /api/barang
    const allowedAfter = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          kodeSku: "SKU-PROP-01",
          namaBarang: "Barang Uji Propagasi",
          satuanId: pcs.id,
          stokMinimum: 0,
        }),
      })
    );
    expect(allowedAfter.status).toBe(201);

    // Reset warehouse_staff back to defaults -> same staffCookie immediately gets 403 again
    const resetRes = await postResetRole(
      new Request(
        `http://localhost/api/roles/${roleIdBySlug.warehouse_staff}/reset`,
        { method: "POST", headers: { cookie: superCookie } }
      ),
      { params: Promise.resolve({ id: String(roleIdBySlug.warehouse_staff) }) }
    );
    expect(resetRes.status).toBe(200);

    const deniedAfterReset = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          kodeSku: "SKU-PROP-02",
          namaBarang: "Barang Uji Kedua",
          satuanId: pcs.id,
          stokMinimum: 0,
        }),
      })
    );
    expect(deniedAfterReset.status).toBe(403);
  });
});
