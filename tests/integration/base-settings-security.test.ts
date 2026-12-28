import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool } from "@/db";
import { runMigrations } from "@/db/migrate";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import {
  GET as getUmum,
  PATCH as patchUmum,
} from "@/app/api/pengaturan/umum/route";
import {
  GET as getProfilUsaha,
  PATCH as patchProfilUsaha,
} from "@/app/api/pengaturan/profil-usaha/route";
import {
  GET as getKeamanan,
  PATCH as patchKeamanan,
} from "@/app/api/pengaturan/keamanan/route";
import { POST as postMassLogout } from "@/app/api/pengaturan/keamanan/paksa-keluar/route";
import { POST as postCreateUser } from "@/app/api/admin/users/route";
import { POST as postResetPassword } from "@/app/api/admin/users/[id]/reset-password/route";
import { POST as postUnlockUser } from "@/app/api/admin/users/[id]/unlock/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { verifySessionToken } from "@/lib/auth";

describe("Base Settings & Security Policies (#39)", () => {
  let testDb: TestDatabase;
  let superAdminId: number;
  let stafId: number;
  let viewOnlyId: number;
  let superAdminCookie: string;
  let stafCookie: string;
  let viewOnlyCookie: string;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-ticket-39";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, store_settings, users RESTART IDENTITY CASCADE"
    );
    await testDb.pool.query(
      `DELETE FROM roles WHERE is_system = false`
    );
    // Reset system_settings to defaults
    await testDb.pool.query(`
      INSERT INTO system_settings ("key", "value") VALUES
        ('umum', '{"currency":"IDR","timezone":"Asia/Jakarta","dateFormat":"DD/MM/YYYY","supportContact":null}'::jsonb),
        ('keamanan', '{"passwordMinLength":8,"passwordRequireAlphanumeric":true,"passwordRequireSymbols":false,"lockoutMaxAttempts":5,"lockoutWindowMinutes":15,"lockoutDurationMinutes":15,"sessionTtlDays":7,"idleTimeoutMinutes":480}'::jsonb)
      ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = NOW(), "updated_by" = NULL
    `);

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");

    const saRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('super39', 'super39@toko.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    superAdminId = saRes.rows[0].id;

    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('staf39', 'staf39@toko.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    stafId = stafRes.rows[0].id;

    // Create a custom role with pengaturan:view only (no pengaturan:manage)
    const viewRoleRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO roles (slug, name, description, is_system)
       VALUES ('settings_viewer', 'Pengamat Pengaturan', 'Hanya lihat pengaturan', false)
       RETURNING id`
    );
    await testDb.pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions WHERE code = 'pengaturan:view'`,
      [viewRoleRes.rows[0].id]
    );

    const viewUserRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('viewer39', 'viewer39@toko.id', $1, $2, true)
       RETURNING id`,
      [pwHash, viewRoleRes.rows[0].id]
    );
    viewOnlyId = viewUserRes.rows[0].id;

    superAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(superAdminId, 1)}`;
    stafCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(stafId, 1)}`;
    viewOnlyCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(viewOnlyId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('Toko Utama', 'Jl. Merdeka 1', NULL, NOW())`
    );
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  describe("Settings APIs (Umum, Profil Usaha, Keamanan) & Audit Diffs", () => {
    it("enforces pengaturan:view and pengaturan:manage across umum, profil-usaha, and keamanan", async () => {
      // Staf (no pengaturan:view) gets 403 on GET
      expect(
        (await getUmum(new Request("http://localhost/api/pengaturan/umum", { headers: { cookie: stafCookie } }))).status
      ).toBe(403);
      expect(
        (await getProfilUsaha(new Request("http://localhost/api/pengaturan/profil-usaha", { headers: { cookie: stafCookie } }))).status
      ).toBe(403);
      expect(
        (await getKeamanan(new Request("http://localhost/api/pengaturan/keamanan", { headers: { cookie: stafCookie } }))).status
      ).toBe(403);

      // View-only role can GET (200) but gets 403 on PATCH
      expect(
        (await getUmum(new Request("http://localhost/api/pengaturan/umum", { headers: { cookie: viewOnlyCookie } }))).status
      ).toBe(200);
      expect(
        (await getKeamanan(new Request("http://localhost/api/pengaturan/keamanan", { headers: { cookie: viewOnlyCookie } }))).status
      ).toBe(200);

      const patchUmumForbidden = await patchUmum(
        new Request("http://localhost/api/pengaturan/umum", {
          method: "PATCH",
          headers: { cookie: viewOnlyCookie, "content-type": "application/json" },
          body: JSON.stringify({
            currency: "IDR",
            timezone: "Asia/Makassar",
            dateFormat: "DD/MM/YYYY",
            supportContact: null,
          }),
        })
      );
      expect(patchUmumForbidden.status).toBe(403);

      const patchKeamananForbidden = await patchKeamanan(
        new Request("http://localhost/api/pengaturan/keamanan", {
          method: "PATCH",
          headers: { cookie: viewOnlyCookie, "content-type": "application/json" },
          body: JSON.stringify({
            passwordMinLength: 10,
            passwordRequireAlphanumeric: true,
            passwordRequireSymbols: false,
            lockoutMaxAttempts: 5,
            lockoutWindowMinutes: 15,
            lockoutDurationMinutes: 15,
            sessionTtlDays: 7,
            idleTimeoutMinutes: 480,
          }),
        })
      );
      expect(patchKeamananForbidden.status).toBe(403);
    });

    it("persists Umum, Profil Usaha (including npwp/telepon/emailUsaha/website), and Keamanan with before -> after audit diffs", async () => {
      // 0. Reject unsupported currency (single-currency IDR only)
      const invalidCurrencyRes = await patchUmum(
        new Request("http://localhost/api/pengaturan/umum", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            currency: "USD",
            timezone: "Asia/Jakarta",
            dateFormat: "DD/MM/YYYY",
            supportContact: null,
          }),
        })
      );
      expect(invalidCurrencyRes.status).toBe(400);

      // 1. Update Umum
      const umumRes = await patchUmum(
        new Request("http://localhost/api/pengaturan/umum", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            currency: "IDR",
            timezone: "Asia/Makassar",
            dateFormat: "YYYY-MM-DD",
            supportContact: "WA IT Support: 0811-2233-4455",
          }),
        })
      );
      expect(umumRes.status).toBe(200);
      const umumData = await umumRes.json();
      expect(umumData).toEqual({
        currency: "IDR",
        timezone: "Asia/Makassar",
        dateFormat: "YYYY-MM-DD",
        supportContact: "WA IT Support: 0811-2233-4455",
      });

      // 2. Update Profil Usaha with new optional fields
      const profilRes = await patchProfilUsaha(
        new Request("http://localhost/api/pengaturan/profil-usaha", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            businessName: "PT Nusantara Logistik",
            addressContact: "Jl. Gatot Subroto No. 12, Jakarta",
            npwp: "01.234.567.8-901.000",
            telepon: "021-555-8899",
            emailUsaha: "halo@nusantaralogistik.id",
            website: "https://nusantaralogistik.id",
          }),
        })
      );
      expect(profilRes.status).toBe(200);
      const profilData = await profilRes.json();
      expect(profilData.businessName).toBe("PT Nusantara Logistik");
      expect(profilData.npwp).toBe("01.234.567.8-901.000");
      expect(profilData.telepon).toBe("021-555-8899");
      expect(profilData.emailUsaha).toBe("halo@nusantaralogistik.id");
      expect(profilData.website).toBe("https://nusantaralogistik.id");

      // 3. Update Keamanan (and reject out-of-range min length)
      const invalidKeamanan = await patchKeamanan(
        new Request("http://localhost/api/pengaturan/keamanan", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            passwordMinLength: 4, // below 8
            passwordRequireAlphanumeric: true,
            passwordRequireSymbols: false,
            lockoutMaxAttempts: 5,
            lockoutWindowMinutes: 15,
            lockoutDurationMinutes: 15,
            sessionTtlDays: 7,
            idleTimeoutMinutes: 480,
          }),
        })
      );
      expect(invalidKeamanan.status).toBe(400);

      const keamananRes = await patchKeamanan(
        new Request("http://localhost/api/pengaturan/keamanan", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            passwordMinLength: 12,
            passwordRequireAlphanumeric: true,
            passwordRequireSymbols: true,
            lockoutMaxAttempts: 3,
            lockoutWindowMinutes: 10,
            lockoutDurationMinutes: 20,
            sessionTtlDays: 3,
            idleTimeoutMinutes: 60,
          }),
        })
      );
      expect(keamananRes.status).toBe(200);
      const keamananData = await keamananRes.json();
      expect(keamananData.passwordMinLength).toBe(12);
      expect(keamananData.passwordRequireSymbols).toBe(true);
      expect(keamananData.sessionTtlDays).toBe(3);
      expect(keamananData.idleTimeoutMinutes).toBe(60);

      // 4. Verify audit_log contains before -> after diffs for all 3 updates
      const auditRes = await testDb.pool.query<{
        action: string;
        actor_username: string;
        details: string;
      }>(`SELECT action, actor_username, details FROM audit_log ORDER BY id ASC`);

      expect(auditRes.rows).toHaveLength(3);
      expect(auditRes.rows.every((r) => r.action === "SETTINGS_UPDATE")).toBe(true);
      expect(auditRes.rows[0].details).toContain("Asia/Jakarta -> Asia/Makassar");
      expect(auditRes.rows[0].details).toContain("DD/MM/YYYY -> YYYY-MM-DD");
      expect(auditRes.rows[1].details).toContain("Toko Utama -> PT Nusantara Logistik");
      expect(auditRes.rows[1].details).toContain("01.234.567.8-901.000");
      expect(auditRes.rows[2].details).toContain("8 -> 12");
      expect(auditRes.rows[2].details).toContain("480 -> 60");
    });
  });

  describe("Prospective Password Policy", () => {
    it("enforces configured password policy on new accounts and resets while allowing existing users to log in", async () => {
      // Tighten policy: min 10, alphanumeric ON, symbols ON
      const policyRes = await patchKeamanan(
        new Request("http://localhost/api/pengaturan/keamanan", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            passwordMinLength: 10,
            passwordRequireAlphanumeric: true,
            passwordRequireSymbols: true,
            lockoutMaxAttempts: 5,
            lockoutWindowMinutes: 15,
            lockoutDurationMinutes: 15,
            sessionTtlDays: 7,
            idleTimeoutMinutes: 480,
          }),
        })
      );
      expect(policyRes.status).toBe(200);

      // Creating user with too short password (9 chars) fails 400
      const shortRes = await postCreateUser(
        new Request("http://localhost/api/admin/users", {
          method: "POST",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            username: "baru_pendek",
            email: "pendek@toko.id",
            password: "Sandi123!",
          }),
        })
      );
      expect(shortRes.status).toBe(400);

      // Creating user without symbol fails 400
      const noSymbolRes = await postCreateUser(
        new Request("http://localhost/api/admin/users", {
          method: "POST",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            username: "baru_nosimbol",
            email: "nosimbol@toko.id",
            password: "SandiPanjang123",
          }),
        })
      );
      expect(noSymbolRes.status).toBe(400);

      // Creating user with valid password succeeds 201
      const validCreateRes = await postCreateUser(
        new Request("http://localhost/api/admin/users", {
          method: "POST",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            username: "baru_valid",
            email: "valid@toko.id",
            password: "SandiKuat123!",
          }),
        })
      );
      expect(validCreateRes.status).toBe(201);

      // Resetting password without symbol fails 400
      const badResetRes = await postResetPassword(
        new Request(`http://localhost/api/admin/users/${stafId}/reset-password`, {
          method: "POST",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({ password: "ResetTanpaSimbol123" }),
        }),
        { params: Promise.resolve({ id: String(stafId) }) }
      );
      expect(badResetRes.status).toBe(400);

      // Existing v1 user with legacy weak password ("legacypw") can STILL log in (prospective only)
      const roleIds = await getSystemRoleIds();
      await testDb.pool.query(
        `INSERT INTO users (username, email, password_hash, role_id, is_active)
         VALUES ('v1_legacy_user', 'v1@toko.id', $1, $2, true)`,
        [hashPassword("legacypw"), roleIds.warehouse_staff]
      );
      const legacyLoginRes = await postLogin(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "v1_legacy_user", password: "legacypw" }),
        })
      );
      expect(legacyLoginRes.status).toBe(200);
    });
  });

  describe("Failed-Login Lockout & Super Admin Early Unlock", () => {
    it("locks account after 5 consecutive failures in window, blocks valid login, and allows Super Admin early unlock", async () => {
      // 4 wrong attempts -> 401
      for (let i = 0; i < 4; i++) {
        const res = await postLogin(
          new Request("http://localhost/api/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ identifier: "staf39", password: "SalahPassword1!" }),
          })
        );
        expect(res.status).toBe(401);
      }

      // 5th wrong attempt triggers lockout -> 423
      const fifthRes = await postLogin(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "staf39", password: "SalahPassword1!" }),
        })
      );
      expect(fifthRes.status).toBe(423);

      // Even correct password is blocked while locked -> 423
      const blockedValidRes = await postLogin(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "staf39", password: "SandiKuat123!" }),
        })
      );
      expect(blockedValidRes.status).toBe(423);

      // Non-Super Admin with pengguna:edit cannot unlock -> 403
      const editRoleRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO roles (slug, name, description, is_system)
         VALUES ('user_editor', 'Editor Pengguna', 'Bisa edit pengguna', false)
         RETURNING id`
      );
      await testDb.pool.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, id FROM permissions WHERE code = 'pengguna:edit'`,
        [editRoleRes.rows[0].id]
      );
      const editorUserRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO users (username, email, password_hash, role_id, is_active)
         VALUES ('editor39', 'editor39@toko.id', $1, $2, true)
         RETURNING id`,
        [hashPassword("SandiKuat123!"), editRoleRes.rows[0].id]
      );
      const editorCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(editorUserRes.rows[0].id, 1)}`;

      const forbiddenUnlock = await postUnlockUser(
        new Request(`http://localhost/api/admin/users/${stafId}/unlock`, {
          method: "POST",
          headers: { cookie: editorCookie },
        }),
        { params: Promise.resolve({ id: String(stafId) }) }
      );
      expect(forbiddenUnlock.status).toBe(403);

      // Super Admin unlocks account -> 200 & audit log USER_UNLOCK
      const unlockRes = await postUnlockUser(
        new Request(`http://localhost/api/admin/users/${stafId}/unlock`, {
          method: "POST",
          headers: { cookie: superAdminCookie },
        }),
        { params: Promise.resolve({ id: String(stafId) }) }
      );
      expect(unlockRes.status).toBe(200);

      const auditRes = await testDb.pool.query<{
        action: string;
        target_username: string | null;
      }>(`SELECT action, target_username FROM audit_log WHERE action = 'USER_UNLOCK'`);
      expect(auditRes.rows).toEqual([
        { action: "USER_UNLOCK", target_username: "staf39" },
      ]);

      // Unlocked user can immediately log in with correct password
      const postUnlockLogin = await postLogin(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "staf39", password: "SandiKuat123!" }),
        })
      );
      expect(postUnlockLogin.status).toBe(200);
    });
  });

  describe("Session TTL, Idle Timeout & Mass Logout", () => {
    it("applies configured Session TTL on login and enforces Idle Timeout on active sessions", async () => {
      // Configure Session TTL = 2 days, Idle Timeout = 30 minutes
      const cfgRes = await patchKeamanan(
        new Request("http://localhost/api/pengaturan/keamanan", {
          method: "PATCH",
          headers: { cookie: superAdminCookie, "content-type": "application/json" },
          body: JSON.stringify({
            passwordMinLength: 8,
            passwordRequireAlphanumeric: true,
            passwordRequireSymbols: false,
            lockoutMaxAttempts: 5,
            lockoutWindowMinutes: 15,
            lockoutDurationMinutes: 15,
            sessionTtlDays: 2,
            idleTimeoutMinutes: 30,
          }),
        })
      );
      expect(cfgRes.status).toBe(200);

      // Login as staf39 -> check Max-Age=172800 and token exp ~ 2 days
      const loginRes = await postLogin(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "staf39", password: "SandiKuat123!" }),
        })
      );
      expect(loginRes.status).toBe(200);
      const setCookie = loginRes.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("Max-Age=172800");

      const tokenMatch = setCookie.match(/stock_session=([^;]+)/);
      expect(tokenMatch).toBeTruthy();
      const token = tokenMatch![1];
      const payload = verifySessionToken(token);
      expect(payload).not.toBeNull();
      const expectedExp = Math.floor(Date.now() / 1000) + 2 * 24 * 60 * 60;
      expect(Math.abs(payload!.exp - expectedExp)).toBeLessThan(15);

      const cookieHeader = `${SESSION_COOKIE_NAME}=${token}`;

      // Simulate 10 minutes idle (within 30m timeout) -> still valid 200
      await testDb.pool.query(
        `UPDATE users SET last_activity_at = NOW() - INTERVAL '10 minutes' WHERE id = $1`,
        [stafId]
      );
      const activeMeRes = await getMe(
        new Request("http://localhost/api/auth/me", {
          headers: { cookie: cookieHeader },
        })
      );
      expect(activeMeRes.status).toBe(200);

      // Simulate 31 minutes idle (exceeds 30m timeout) -> rejected 401
      await testDb.pool.query(
        `UPDATE users SET last_activity_at = NOW() - INTERVAL '31 minutes' WHERE id = $1`,
        [stafId]
      );
      const idleExpiredRes = await getMe(
        new Request("http://localhost/api/auth/me", {
          headers: { cookie: cookieHeader },
        })
      );
      expect(idleExpiredRes.status).toBe(401);
    });

    it("revokes all other users' sessions via session_version on mass logout while keeping acting Super Admin logged in", async () => {
      // Verify both superAdmin and staf are currently authenticated
      expect(
        (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: superAdminCookie } }))).status
      ).toBe(200);
      expect(
        (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookie } }))).status
      ).toBe(200);

      // Non-Super Admin cannot trigger mass logout -> 403
      const forbiddenRes = await postMassLogout(
        new Request("http://localhost/api/pengaturan/keamanan/paksa-keluar", {
          method: "POST",
          headers: { cookie: stafCookie },
        })
      );
      expect(forbiddenRes.status).toBe(403);

      // Super Admin triggers mass logout -> 200
      const massLogoutRes = await postMassLogout(
        new Request("http://localhost/api/pengaturan/keamanan/paksa-keluar", {
          method: "POST",
          headers: { cookie: superAdminCookie },
        })
      );
      expect(massLogoutRes.status).toBe(200);
      const body = await massLogoutRes.json();
      expect(body.ok).toBe(true);
      expect(body.revokedCount).toBe(2); // staf39 + viewer39

      // Staf and viewer sessions are immediately revoked (401)
      expect(
        (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: stafCookie } }))).status
      ).toBe(401);
      expect(
        (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: viewOnlyCookie } }))).status
      ).toBe(401);

      // Acting Super Admin remains logged in (200)
      expect(
        (await getMe(new Request("http://localhost/api/auth/me", { headers: { cookie: superAdminCookie } }))).status
      ).toBe(200);

      // Audit log records SESSION_REVOKE_ALL
      const auditRes = await testDb.pool.query<{ action: string; actor_username: string }>(
        `SELECT action, actor_username FROM audit_log WHERE action = 'SESSION_REVOKE_ALL'`
      );
      expect(auditRes.rows).toEqual([
        { action: "SESSION_REVOKE_ALL", actor_username: "super39" },
      ]);
    });
  });
});
