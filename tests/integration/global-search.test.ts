import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { GET as searchGet } from "@/app/api/search/route";
import { GET as lookupBarangGet } from "@/app/api/lookups/barang/route";
import { GET as lookupKategoriGet } from "@/app/api/lookups/kategori/route";
import { GET as lookupSatuanGet } from "@/app/api/lookups/satuan/route";
import { GET as lookupRolesGet } from "@/app/api/lookups/roles/route";
import { GET as helpInfoGet } from "@/app/api/help-info/route";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  kategori,
  mutasiStok,
  permissions,
  rolePermissions,
  roles,
  satuan,
  storeSettings,
  systemSettings,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { resolveDefaultGudang } from "@/lib/mutasi-stok";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function authedReq(url: string, cookie?: string) {
  return new Request(url, {
    method: "GET",
    headers: cookie ? { cookie } : {},
  });
}

describe("Global Search, Lightweight Lookups, and Help Info Integration", () => {
  let testDb: TestDatabase;
  let superAdminCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let usersOnlyCookie: string;
  let masukOnlyCookie: string;
  let peranOnlyCookie: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-global-search-secret";
    await runMigrations(testDb.connectionString);

    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Search Integration",
      setupCompletedAt: new Date(),
    });

    await db
      .insert(systemSettings)
      .values({
        key: "umum",
        value: {
          currency: "IDR",
          timezone: "Asia/Jakarta",
          dateFormat: "DD/MM/YYYY",
          supportContact: "IT Helpdesk: helpdesk@tokosearch.id / 0812-0000-1111",
        },
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: {
            currency: "IDR",
            timezone: "Asia/Jakarta",
            dateFormat: "DD/MM/YYYY",
            supportContact:
              "IT Helpdesk: helpdesk@tokosearch.id / 0812-0000-1111",
          },
        },
      });

    // Create custom roles to test fine-grained RBAC seams
    const [usersOnlyRole, masukOnlyRole, peranOnlyRole] = await db
      .insert(roles)
      .values([
        {
          slug: "custom_users_only",
          name: "Operator Pengguna Alpha",
          description: "Hanya bisa melihat dan menambah pengguna",
          isSystem: false,
        },
        {
          slug: "custom_masuk_only",
          name: "Penerima Gudang Alpha",
          description: "Hanya bisa mencatat barang masuk",
          isSystem: false,
        },
        {
          slug: "custom_peran_only",
          name: "Auditor Peran Alpha",
          description: "Hanya bisa melihat peran",
          isSystem: false,
        },
      ])
      .returning();

    const permRows = await db.select().from(permissions);
    const permId = (code: string) => {
      const found = permRows.find((p) => p.code === code);
      if (!found) throw new Error(`Missing permission ${code}`);
      return found.id;
    };

    await db.insert(rolePermissions).values([
      { roleId: usersOnlyRole.id, permissionId: permId("pengguna:view") },
      { roleId: usersOnlyRole.id, permissionId: permId("pengguna:create") },
      { roleId: masukOnlyRole.id, permissionId: permId("barang_masuk:create") },
      { roleId: peranOnlyRole.id, permissionId: permId("peran:view") },
    ]);

    const [
      superAdmin,
      staff,
      viewer,
      usersOnly,
      masukOnly,
      peranOnly,
    ] = await db
      .insert(users)
      .values([
        {
          username: "alpha_super",
          email: "alpha-super@test.id",
          namaLengkap: "Alpha Super Admin",
          passwordHash: hashPassword("SuperSandi123!"),
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "alpha_staf",
          email: "alpha-staf@test.id",
          namaLengkap: "Alpha Staf Gudang",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "alpha_viewer",
          email: "alpha-viewer@test.id",
          namaLengkap: "Alpha Pemantau",
          passwordHash: hashPassword("ViewerSandi123!"),
          roleId: roleIds.viewer,
          isActive: true,
        },
        {
          username: "users_only_op",
          email: "users-only@test.id",
          namaLengkap: "Operator Pengguna",
          passwordHash: hashPassword("CustomSandi123!"),
          roleId: usersOnlyRole.id,
          isActive: true,
        },
        {
          username: "masuk_only_op",
          email: "masuk-only@test.id",
          namaLengkap: "Operator Masuk",
          passwordHash: hashPassword("CustomSandi123!"),
          roleId: masukOnlyRole.id,
          isActive: true,
        },
        {
          username: "peran_only_op",
          email: "peran-only@test.id",
          namaLengkap: "Auditor Peran",
          passwordHash: hashPassword("CustomSandi123!"),
          roleId: peranOnlyRole.id,
          isActive: true,
        },
      ])
      .returning();

    superAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(superAdmin.id, superAdmin.sessionVersion)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staff.id, staff.sessionVersion)}`;
    viewerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(viewer.id, viewer.sessionVersion)}`;
    usersOnlyCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(usersOnly.id, usersOnly.sessionVersion)}`;
    masukOnlyCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(masukOnly.id, masukOnly.sessionVersion)}`;
    peranOnlyCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(peranOnly.id, peranOnly.sessionVersion)}`;

    // Seed Satuan, Kategori, 7 active Barang + 1 archived Barang, and Mutasi Stok
    const [satPcs, satDus] = await db
      .insert(satuan)
      .values([{ name: "pcs" }, { name: "dus" }])
      .returning();

    const [katMinuman, katSembako] = await db
      .insert(kategori)
      .values([{ name: "Minuman" }, { name: "Sembako" }])
      .returning();

    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "ALP-001",
          namaBarang: "Alpha Kopi Arabika 250g",
          kategoriId: katMinuman.id,
          satuanId: satPcs.id,
          sisaStok: "25.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "ALP-002",
          namaBarang: "Alpha Teh Hijau 100g",
          kategoriId: katMinuman.id,
          satuanId: satPcs.id,
          sisaStok: "12.00",
          stokMinimum: "3.00",
          isArchived: false,
        },
        {
          kodeSku: "ALP-003",
          namaBarang: "Alpha Gula Pasir 1kg",
          kategoriId: katSembako.id,
          satuanId: satDus.id,
          sisaStok: "40.00",
          stokMinimum: "10.00",
          isArchived: false,
        },
        {
          kodeSku: "ALP-004",
          namaBarang: "Alpha Beras Premium 5kg",
          kategoriId: katSembako.id,
          satuanId: satDus.id,
          sisaStok: "18.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "ALP-005",
          namaBarang: "Alpha Minyak Goreng 2L",
          kategoriId: katSembako.id,
          satuanId: satDus.id,
          sisaStok: "9.00",
          stokMinimum: "4.00",
          isArchived: false,
        },
        {
          kodeSku: "ALP-006",
          namaBarang: "Alpha Susu UHT 1L",
          kategoriId: katMinuman.id,
          satuanId: satDus.id,
          sisaStok: "30.00",
          stokMinimum: "6.00",
          isArchived: false,
        },
        {
          kodeSku: "ALP-ARCH",
          namaBarang: "Alpha Barang Arsip",
          kategoriId: katSembako.id,
          satuanId: satPcs.id,
          sisaStok: "0.00",
          stokMinimum: "0.00",
          isArchived: true,
        },
      ])
      .returning();

    const defaultGudang = await resolveDefaultGudang(db);
    await db.insert(mutasiStok).values({
      gudangId: defaultGudang.id,
      barangId: insertedBarang[0].id,
      type: "MASUK",
      quantityDelta: "25.00",
      resultingBalance: "25.00",
      note: "Penerimaan awal Alpha batch 1",
      dibuatOleh: superAdmin.id,
    });
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  describe("GET /api/search (Server-side RBAC Global Search)", () => {
    it("returns HTTP 401 when unauthenticated", async () => {
      const res = await searchGet(authedReq("http://localhost:3000/api/search?q=Alpha"));
      expect(res.status).toBe(401);
    });

    it("returns grouped RBAC-filtered results (max 5 per group) with seeAllHref for Super Admin", async () => {
      const res = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", superAdminCookie)
      );
      expect(res.status).toBe(200);
      const data = await res.json();

      const groupIds = data.groups.map((g: { id: string }) => g.id);
      expect(groupIds).toContain("barang");
      expect(groupIds).toContain("mutasi_stok");
      expect(groupIds).toContain("pengguna");
      expect(groupIds).toContain("peran");

      const barangGroup = data.groups.find((g: { id: string }) => g.id === "barang");
      expect(barangGroup.items.length).toBe(5); // Capped at 5 even though 6+ match
      expect(barangGroup.seeAllHref).toBe("/barang?q=Alpha");
      expect(barangGroup.items[0].href).toContain("/barang?q=");

      const mutasiGroup = data.groups.find((g: { id: string }) => g.id === "mutasi_stok");
      expect(mutasiGroup.items.length).toBeGreaterThanOrEqual(1);
      expect(mutasiGroup.seeAllHref).toBe("/inventaris/mutasi");

      const penggunaGroup = data.groups.find((g: { id: string }) => g.id === "pengguna");
      expect(penggunaGroup.items.length).toBeGreaterThanOrEqual(1);
      expect(penggunaGroup.seeAllHref).toBe("/pengguna");

      const peranGroup = data.groups.find((g: { id: string }) => g.id === "peran");
      expect(peranGroup.items.length).toBeGreaterThanOrEqual(1);
      expect(peranGroup.seeAllHref).toBe("/peran");
    });

    it("restricts Staf Gudang to Barang, Mutasi Stok, and authorized Menu shortcuts (no Pengguna or Peran)", async () => {
      const res = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", staffCookie)
      );
      expect(res.status).toBe(200);
      const data = await res.json();

      const groupIds = data.groups.map((g: { id: string }) => g.id);
      expect(groupIds).toContain("barang");
      expect(groupIds).toContain("mutasi_stok");
      expect(groupIds).not.toContain("pengguna");
      expect(groupIds).not.toContain("peran");
    });

    it("restricts Pemantau to Barang and authorized Menu shortcuts (no Mutasi, Pengguna, or Peran)", async () => {
      const res = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", viewerCookie)
      );
      expect(res.status).toBe(200);
      const data = await res.json();

      const groupIds = data.groups.map((g: { id: string }) => g.id);
      expect(groupIds).toContain("barang");
      expect(groupIds).not.toContain("mutasi_stok");
      expect(groupIds).not.toContain("pengguna");
      expect(groupIds).not.toContain("peran");
    });

    it("blocks Barang results when custom role lacks barang:view and filters menu shortcuts by RBAC", async () => {
      const res = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", usersOnlyCookie)
      );
      expect(res.status).toBe(200);
      const data = await res.json();

      const groupIds = data.groups.map((g: { id: string }) => g.id);
      expect(groupIds).toContain("pengguna");
      expect(groupIds).not.toContain("barang");
      expect(groupIds).not.toContain("peran");
      expect(groupIds).not.toContain("mutasi_stok");

      // Search for menu shortcuts: "Pengaturan" should NOT appear for usersOnlyCookie
      const menuRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Pengaturan", usersOnlyCookie)
      );
      expect(menuRes.status).toBe(200);
      const menuData = await menuRes.json();
      const menuGroup = menuData.groups.find((g: { id: string }) => g.id === "menu");
      // Only self-service "/akun/pengaturan" is allowed, never "/pengaturan/umum"
      const hrefs = (menuGroup?.items ?? []).map((i: { href: string }) => i.href);
      expect(hrefs).not.toContain("/pengaturan/umum");
      expect(hrefs).not.toContain("/pengaturan/keamanan");
    });
  });

  describe("Lightweight Active-Reference Lookup Endpoints ({ id, kode, nama })", () => {
    it("GET /api/lookups/barang returns only active barang as { id, kode, nama } and authorizes operational roles without barang:view", async () => {
      // Unauthenticated -> 401
      const unauth = await lookupBarangGet(
        authedReq("http://localhost:3000/api/lookups/barang")
      );
      expect(unauth.status).toBe(401);

      // Custom role with ONLY peran:view -> 403
      const forbidden = await lookupBarangGet(
        authedReq("http://localhost:3000/api/lookups/barang", peranOnlyCookie)
      );
      expect(forbidden.status).toBe(403);

      // Custom role with ONLY barang_masuk:create (no barang:view) -> 200
      const ok = await lookupBarangGet(
        authedReq("http://localhost:3000/api/lookups/barang?q=ALP", masukOnlyCookie)
      );
      expect(ok.status).toBe(200);
      const data = await ok.json();

      // Excludes archived ALP-ARCH
      const codes = data.items.map((i: { kode: string }) => i.kode);
      expect(codes).toContain("ALP-001");
      expect(codes).not.toContain("ALP-ARCH");
      expect(data.items[0]).toMatchObject({
        id: expect.any(Number),
        kode: expect.any(String),
        nama: expect.any(String),
      });
    });

    it("GET /api/lookups/kategori and /api/lookups/satuan work without kategori:manage or satuan:manage", async () => {
      // Viewer has barang:view, NOT kategori:manage / satuan:manage
      const katRes = await lookupKategoriGet(
        authedReq("http://localhost:3000/api/lookups/kategori", viewerCookie)
      );
      expect(katRes.status).toBe(200);
      const katData = await katRes.json();
      expect(katData.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(Number),
            kode: null,
            nama: "Minuman",
          }),
        ])
      );

      const satRes = await lookupSatuanGet(
        authedReq("http://localhost:3000/api/lookups/satuan", viewerCookie)
      );
      expect(satRes.status).toBe(200);
      const satData = await satRes.json();
      expect(satData.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(Number),
            kode: null,
            nama: "pcs",
          }),
        ])
      );

      // Role with only peran:view is blocked
      const katForbidden = await lookupKategoriGet(
        authedReq("http://localhost:3000/api/lookups/kategori", peranOnlyCookie)
      );
      expect(katForbidden.status).toBe(403);
    });

    it("GET /api/lookups/roles allows pengguna:create without peran:view and blocks Staf Gudang", async () => {
      const ok = await lookupRolesGet(
        authedReq("http://localhost:3000/api/lookups/roles", usersOnlyCookie)
      );
      expect(ok.status).toBe(200);
      const data = await ok.json();
      expect(data.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(Number),
            kode: "super_admin",
            nama: "Super Admin",
          }),
        ])
      );

      const forbidden = await lookupRolesGet(
        authedReq("http://localhost:3000/api/lookups/roles", staffCookie)
      );
      expect(forbidden.status).toBe(403);
    });
  });

  describe("GET /api/help-info (Local Help & Support metadata)", () => {
    it("returns app version and supportContact from Pengaturan Umum for any authenticated user", async () => {
      const unauth = await helpInfoGet(
        authedReq("http://localhost:3000/api/help-info")
      );
      expect(unauth.status).toBe(401);

      // Viewer does NOT have pengaturan:view, but can still open Help & Support
      const res = await helpInfoGet(
        authedReq("http://localhost:3000/api/help-info", viewerCookie)
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.appVersion).toMatch(/^\d+\.\d+\.\d+/);
      expect(data.mode).toBe("Client Instance");
      expect(data.supportContact).toBe(
        "IT Helpdesk: helpdesk@tokosearch.id / 0812-0000-1111"
      );

      // Verify update to supportContact=null is reflected
      const db = getDb();
      await db
        .update(systemSettings)
        .set({
          value: {
            currency: "IDR",
            timezone: "Asia/Jakarta",
            dateFormat: "DD/MM/YYYY",
            supportContact: null,
          },
        })
        .where(eq(systemSettings.key, "umum"));

      const res2 = await helpInfoGet(
        authedReq("http://localhost:3000/api/help-info", viewerCookie)
      );
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.supportContact).toBeNull();
    });
  });
});
