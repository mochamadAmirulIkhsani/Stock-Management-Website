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
  adjustmentReasons,
  barang,
  barangKeluar,
  barangMasuk,
  gudang,
  kategori,
  merek,
  mutasiStok,
  pelanggan,
  pemasok,
  penyesuaianStok,
  permintaanPembelian,
  pesananPembelian,
  permissions,
  returPembelian,
  rolePermissions,
  roles,
  satuan,
  stokOpname,
  storeSettings,
  systemSettings,
  transferStok,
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
  let adminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let purchasingCookie: string;
  let viewerCookie: string;
  let usersOnlyCookie: string;
  let masukOnlyCookie: string;
  let peranOnlyCookie: string;
  let adjDocId: number;
  let trfDocId: number;
  let opnDocId: number;
  let inbDocId: number;
  let outDocId: number;
  let prDocId: number;
  let poDocId: number;
  let retDocId: number;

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
      adminUser,
      managerUser,
      staff,
      purchasingUser,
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
          username: "alpha_admin",
          email: "alpha-admin@test.id",
          namaLengkap: "Alpha Admin",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "alpha_manager",
          email: "alpha-manager@test.id",
          namaLengkap: "Alpha Manajer Gudang",
          passwordHash: hashPassword("ManagerSandi123!"),
          roleId: roleIds.warehouse_manager,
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
          username: "alpha_purchasing",
          email: "alpha-purchasing@test.id",
          namaLengkap: "Alpha Staf Pembelian",
          passwordHash: hashPassword("PurchSandi123!"),
          roleId: roleIds.purchasing_staff,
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
    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(adminUser.id, adminUser.sessionVersion)}`;
    managerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(managerUser.id, managerUser.sessionVersion)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staff.id, staff.sessionVersion)}`;
    purchasingCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(purchasingUser.id, purchasingUser.sessionVersion)}`;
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

    const [merekAlpha] = await db
      .insert(merek)
      .values([{ name: "Merek Alpha Nusantara" }])
      .returning();

    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "ALP-001",
          barcode: "8991234567890",
          namaBarang: "Alpha Kopi Arabika 250g",
          kategoriId: katMinuman.id,
          merekId: merekAlpha.id,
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
    const [gudangCabang] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-ALP",
        namaGudang: "Gudang Alpha Timur",
        alamat: "Jl. Alpha Raya No. 8",
        isDefault: false,
        isArchived: false,
      })
      .returning();

    const [pemasokAlpha] = await db
      .insert(pemasok)
      .values({
        kodePemasok: "SUP-ALP1",
        namaPemasok: "PT Pemasok Alpha Sentosa",
        contactPerson: "Budi Alpha",
        phone: "0812-1111-2222",
        email: "sales@pemasokalpha.id",
      })
      .returning();

    const [pelangganAlpha] = await db
      .insert(pelanggan)
      .values({
        kodePelanggan: "CUS-ALP1",
        namaPelanggan: "CV Pelanggan Alpha Jaya",
        tipePelanggan: "GROSIR",
        contactPerson: "Siti Alpha",
        phone: "0813-3333-4444",
      })
      .returning();

    const [firstReason] = await db.select().from(adjustmentReasons).limit(1);
    const [adjRow] = await db
      .insert(penyesuaianStok)
      .values({
        documentNumber: "ADJ-202612-0001",
        gudangId: defaultGudang.id,
        reasonId: firstReason.id,
        note: "Penyesuaian Alpha batch 1",
        status: "DRAFT",
        createdBy: superAdmin.id,
      })
      .returning();
    adjDocId = adjRow.id;

    const [trfRow] = await db
      .insert(transferStok)
      .values({
        documentNumber: "TRF-202612-0001",
        sourceGudangId: defaultGudang.id,
        destGudangId: gudangCabang.id,
        mode: "DUA_TAHAP",
        status: "DRAFT",
        notes: "Transfer Alpha ke cabang timur",
        createdBy: superAdmin.id,
      })
      .returning();
    trfDocId = trfRow.id;

    const [opnRow] = await db
      .insert(stokOpname)
      .values({
        documentNumber: "OPN-202612-0001",
        gudangId: defaultGudang.id,
        status: "DRAFT",
        notes: "Opname Alpha akhir bulan",
        dibuatOleh: superAdmin.id,
      })
      .returning();
    opnDocId = opnRow.id;

    const [inbRow] = await db
      .insert(barangMasuk)
      .values({
        documentNumber: "INB-202612-0001",
        gudangId: defaultGudang.id,
        sourceType: "LANGSUNG",
        pemasokId: pemasokAlpha.id,
        externalRef: "SJ-ALPHA-01",
        notes: "Penerimaan Alpha batch 1",
        status: "TERPOSTING",
        createdBy: superAdmin.id,
        postedBy: superAdmin.id,
        postedAt: new Date(),
      })
      .returning();
    inbDocId = inbRow.id;

    const [outRow] = await db
      .insert(barangKeluar)
      .values({
        documentNumber: "OUT-202612-0001",
        gudangId: defaultGudang.id,
        reason: "PENJUALAN",
        pelangganId: pelangganAlpha.id,
        externalRef: "INV-ALPHA-01",
        notes: "Pengeluaran Alpha penjualan batch 1",
        status: "TERPOSTING",
        createdBy: superAdmin.id,
        postedBy: superAdmin.id,
        postedAt: new Date(),
      })
      .returning();
    outDocId = outRow.id;

    const [prRow] = await db
      .insert(permintaanPembelian)
      .values({
        documentNumber: "PR-202612-0001",
        gudangId: defaultGudang.id,
        suggestedPemasokId: pemasokAlpha.id,
        notes: "Permintaan pembelian Alpha batch 1",
        status: "DISETUJUI",
        createdBy: superAdmin.id,
      })
      .returning();
    prDocId = prRow.id;

    const [poRow] = await db
      .insert(pesananPembelian)
      .values({
        documentNumber: "PO-202612-0001",
        pemasokId: pemasokAlpha.id,
        gudangId: defaultGudang.id,
        expectedDate: new Date("2026-12-31T00:00:00.000Z"),
        notes: "Pesanan pembelian Alpha batch 1",
        status: "DITERBITKAN",
        createdBy: superAdmin.id,
      })
      .returning();
    poDocId = poRow.id;

    const [retRow] = await db
      .insert(returPembelian)
      .values({
        documentNumber: "RET-202612-0001",
        gudangId: defaultGudang.id,
        pemasokId: pemasokAlpha.id,
        sourceType: "LANGSUNG",
        reason: "RUSAK_SAAT_TERIMA",
        notes: "Retur pembelian Alpha batch 1",
        status: "TERPOSTING",
        createdBy: superAdmin.id,
        postedBy: superAdmin.id,
        postedAt: new Date(),
      })
      .returning();
    retDocId = retRow.id;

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

    it("returns M2 groups (Merek, Pemasok, Pelanggan, Gudang, ADJ/TRF/OPN) and matches Barang barcode for Super Admin", async () => {
      // Barcode search
      const barcodeRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=8991234567890", superAdminCookie)
      );
      expect(barcodeRes.status).toBe(200);
      const barcodeData = await barcodeRes.json();
      const barangGroup = barcodeData.groups.find((g: { id: string }) => g.id === "barang");
      expect(barangGroup).toBeDefined();
      expect(barangGroup.items).toHaveLength(1);
      expect(barangGroup.items[0].code).toBe("ALP-001");
      expect(barangGroup.items[0].meta).toContain("8991234567890");

      // Broad query "Alpha" returns all M2 groups
      const alphaRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", superAdminCookie)
      );
      expect(alphaRes.status).toBe(200);
      const alphaData = await alphaRes.json();
      const groupMap = Object.fromEntries(
        alphaData.groups.map((g: { id: string; items: Array<{ href: string; title: string; code: string }> }) => [g.id, g])
      );

      expect(groupMap.merek.items[0].title).toBe("Merek Alpha Nusantara");
      expect(groupMap.merek.items[0].href).toBe("/barang/merek");

      expect(groupMap.pemasok.items[0].code).toBe("SUP-ALP1");
      expect(groupMap.pemasok.items[0].href).toBe("/pemasok?q=SUP-ALP1");

      expect(groupMap.pelanggan.items[0].code).toBe("CUS-ALP1");
      expect(groupMap.pelanggan.items[0].href).toBe("/pelanggan?q=CUS-ALP1");

      expect(groupMap.gudang.items[0].code).toBe("GDG-ALP");
      expect(groupMap.gudang.items[0].href).toBe("/gudang");

      expect(groupMap.penyesuaian_stok.items[0].title).toContain("ADJ-202612-0001");
      expect(groupMap.penyesuaian_stok.items[0].href).toBe(`/inventaris/penyesuaian/${adjDocId}`);

      expect(groupMap.transfer_stok.items[0].title).toContain("TRF-202612-0001");
      expect(groupMap.transfer_stok.items[0].href).toBe(`/inventaris/transfer/${trfDocId}`);

      expect(groupMap.stok_opname.items[0].title).toContain("OPN-202612-0001");
      expect(groupMap.stok_opname.items[0].href).toBe(`/inventaris/opname/${opnDocId}`);

      // Direct Nomor Dokumen lookups
      for (const [docNum, expectedGroup, expectedHref] of [
        ["ADJ-202612-0001", "penyesuaian_stok", `/inventaris/penyesuaian/${adjDocId}`],
        ["TRF-202612-0001", "transfer_stok", `/inventaris/transfer/${trfDocId}`],
        ["OPN-202612-0001", "stok_opname", `/inventaris/opname/${opnDocId}`],
      ] as const) {
        const docRes = await searchGet(
          authedReq(`http://localhost:3000/api/search?q=${encodeURIComponent(docNum)}`, superAdminCookie)
        );
        expect(docRes.status).toBe(200);
        const docData = await docRes.json();
        const grp = docData.groups.find((g: { id: string }) => g.id === expectedGroup);
        expect(grp?.items[0]?.href).toBe(expectedHref);
      }
    });

    it("enforces RBAC omission across M2 Global Search groups for Staf Gudang, Staf Pembelian, Manajer Gudang, Admin, and Pemantau", async () => {
      // Staf Gudang: sees TRF & OPN, omits Merek, Pemasok, Pelanggan, Gudang, ADJ
      const staffRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", staffCookie)
      );
      const staffIds = (await staffRes.json()).groups.map((g: { id: string }) => g.id);
      expect(staffIds).toContain("transfer_stok");
      expect(staffIds).toContain("stok_opname");
      expect(staffIds).not.toContain("merek");
      expect(staffIds).not.toContain("pemasok");
      expect(staffIds).not.toContain("pelanggan");
      expect(staffIds).not.toContain("gudang");
      expect(staffIds).not.toContain("penyesuaian_stok");

      // Staf Pembelian: sees Pemasok, omits Pelanggan, Gudang, Merek, ADJ, TRF, OPN
      const purchRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", purchasingCookie)
      );
      const purchIds = (await purchRes.json()).groups.map((g: { id: string }) => g.id);
      expect(purchIds).toContain("pemasok");
      expect(purchIds).not.toContain("pelanggan");
      expect(purchIds).not.toContain("gudang");
      expect(purchIds).not.toContain("merek");
      expect(purchIds).not.toContain("penyesuaian_stok");
      expect(purchIds).not.toContain("transfer_stok");
      expect(purchIds).not.toContain("stok_opname");

      // Manajer Gudang: sees Gudang, ADJ, TRF, OPN; omits Merek, Pemasok, Pelanggan
      const mgrRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", managerCookie)
      );
      const mgrIds = (await mgrRes.json()).groups.map((g: { id: string }) => g.id);
      expect(mgrIds).toContain("gudang");
      expect(mgrIds).toContain("penyesuaian_stok");
      expect(mgrIds).toContain("transfer_stok");
      expect(mgrIds).toContain("stok_opname");
      expect(mgrIds).not.toContain("merek");
      expect(mgrIds).not.toContain("pemasok");
      expect(mgrIds).not.toContain("pelanggan");

      // Admin: sees all M2 groups, omits Pengguna & Peran
      const adminRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", adminCookie)
      );
      const adminIds = (await adminRes.json()).groups.map((g: { id: string }) => g.id);
      expect(adminIds).toEqual(
        expect.arrayContaining([
          "barang",
          "merek",
          "pemasok",
          "pelanggan",
          "gudang",
          "penyesuaian_stok",
          "transfer_stok",
          "stok_opname",
        ])
      );
      expect(adminIds).not.toContain("pengguna");
      expect(adminIds).not.toContain("peran");

      // Pemantau: omits all M2 master/operational groups except Barang
      const viewerRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", viewerCookie)
      );
      const viewerIds = (await viewerRes.json()).groups.map((g: { id: string }) => g.id);
      expect(viewerIds).toContain("barang");
      expect(viewerIds).not.toContain("merek");
      expect(viewerIds).not.toContain("pemasok");
      expect(viewerIds).not.toContain("pelanggan");
      expect(viewerIds).not.toContain("gudang");
      expect(viewerIds).not.toContain("penyesuaian_stok");
      expect(viewerIds).not.toContain("transfer_stok");
      expect(viewerIds).not.toContain("stok_opname");
    });

    it("returns M3 Barang Masuk (INB) and Barang Keluar (OUT) documents and enforces barang_masuk:view / barang_keluar:view RBAC", async () => {
      // Super Admin finds both INB and OUT by Nomor Dokumen and by keyword
      const inbRes = await searchGet(
        authedReq(
          "http://localhost:3000/api/search?q=INB-202612-0001",
          superAdminCookie
        )
      );
      expect(inbRes.status).toBe(200);
      const inbData = await inbRes.json();
      const inbGroup = inbData.groups.find(
        (g: { id: string }) => g.id === "barang_masuk"
      );
      expect(inbGroup).toBeDefined();
      expect(inbGroup.seeAllHref).toBe("/barang-masuk");
      expect(inbGroup.items[0]).toMatchObject({
        href: `/barang-masuk/${inbDocId}`,
        code: "TERPOSTING",
      });
      expect(inbGroup.items[0].title).toContain("INB-202612-0001");

      const outRes = await searchGet(
        authedReq(
          "http://localhost:3000/api/search?q=OUT-202612-0001",
          superAdminCookie
        )
      );
      expect(outRes.status).toBe(200);
      const outData = await outRes.json();
      const outGroup = outData.groups.find(
        (g: { id: string }) => g.id === "barang_keluar"
      );
      expect(outGroup).toBeDefined();
      expect(outGroup.seeAllHref).toBe("/barang-keluar");
      expect(outGroup.items[0]).toMatchObject({
        href: `/barang-keluar/${outDocId}`,
        code: "TERPOSTING",
      });
      expect(outGroup.items[0].title).toContain("OUT-202612-0001");

      // Staf Gudang has both barang_masuk:view and barang_keluar:view -> sees both
      const staffRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", staffCookie)
      );
      const staffGroupIds = (await staffRes.json()).groups.map(
        (g: { id: string }) => g.id
      );
      expect(staffGroupIds).toContain("barang_masuk");
      expect(staffGroupIds).toContain("barang_keluar");

      // Staf Pembelian has barang_masuk:view, NOT barang_keluar:view -> sees INB only
      const purchRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", purchasingCookie)
      );
      const purchGroupIds = (await purchRes.json()).groups.map(
        (g: { id: string }) => g.id
      );
      expect(purchGroupIds).toContain("barang_masuk");
      expect(purchGroupIds).not.toContain("barang_keluar");

      // Pemantau has neither barang_masuk:view nor barang_keluar:view -> omits both
      const viewerRes = await searchGet(
        authedReq("http://localhost:3000/api/search?q=Alpha", viewerCookie)
      );
      const viewerGroupIds = (await viewerRes.json()).groups.map(
        (g: { id: string }) => g.id
      );
      expect(viewerGroupIds).not.toContain("barang_masuk");
      expect(viewerGroupIds).not.toContain("barang_keluar");

      // Custom role with ONLY barang_masuk:create (no barang_masuk:view) -> omits barang_masuk
      const masukOnlyRes = await searchGet(
        authedReq(
          "http://localhost:3000/api/search?q=INB-202612-0001",
          masukOnlyCookie
        )
      );
      const masukOnlyIds = (await masukOnlyRes.json()).groups.map(
        (g: { id: string }) => g.id
      );
      expect(masukOnlyIds).not.toContain("barang_masuk");
      expect(masukOnlyIds).not.toContain("barang_keluar");
    });

    it("returns M4 purchasing documents (PR, PO, RET) by Nomor Dokumen or Pemasok and enforces RBAC", async () => {
      // Direct Nomor Dokumen lookups for Super Admin
      for (const [docNum, expectedGroup, expectedHref, expectedSeeAll] of [
        [
          "PR-202612-0001",
          "permintaan_pembelian",
          `/pembelian/permintaan/${prDocId}`,
          "/pembelian/permintaan",
        ],
        [
          "PO-202612-0001",
          "pesanan_pembelian",
          `/pembelian/pesanan/${poDocId}`,
          "/pembelian/pesanan",
        ],
        [
          "RET-202612-0001",
          "retur_pembelian",
          `/pembelian/retur/${retDocId}`,
          "/pembelian/retur",
        ],
      ] as const) {
        const res = await searchGet(
          authedReq(
            `http://localhost:3000/api/search?q=${encodeURIComponent(docNum)}`,
            superAdminCookie
          )
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        const grp = data.groups.find(
          (g: { id: string }) => g.id === expectedGroup
        );
        expect(grp).toBeDefined();
        expect(grp.seeAllHref).toBe(expectedSeeAll);
        expect(grp.items[0].href).toBe(expectedHref);
        expect(grp.items[0].title).toContain(docNum);
      }

      // Search by Pemasok name ("PT Pemasok Alpha Sentosa") returns PR, PO, and RET for Staf Pembelian
      const purchBySupRes = await searchGet(
        authedReq(
          `http://localhost:3000/api/search?q=${encodeURIComponent("Pemasok Alpha Sentosa")}`,
          purchasingCookie
        )
      );
      expect(purchBySupRes.status).toBe(200);
      const purchGroupIds = (await purchBySupRes.json()).groups.map(
        (g: { id: string }) => g.id
      );
      expect(purchGroupIds).toContain("permintaan_pembelian");
      expect(purchGroupIds).toContain("pesanan_pembelian");
      expect(purchGroupIds).toContain("retur_pembelian");

      // Staf Gudang & Pemantau lack PR/PO/RET view permissions -> omit all 3 groups
      for (const cookie of [staffCookie, viewerCookie]) {
        const res = await searchGet(
          authedReq(
            `http://localhost:3000/api/search?q=${encodeURIComponent("Pemasok Alpha Sentosa")}`,
            cookie
          )
        );
        expect(res.status).toBe(200);
        const ids = (await res.json()).groups.map((g: { id: string }) => g.id);
        expect(ids).not.toContain("permintaan_pembelian");
        expect(ids).not.toContain("pesanan_pembelian");
        expect(ids).not.toContain("retur_pembelian");
      }
    });

    it("escapes ILIKE wildcard characters (% and _) safely", async () => {
      const res = await searchGet(
        authedReq("http://localhost:3000/api/search?q=%25_NONEXISTENT_%25", superAdminCookie)
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.groups).toEqual([]);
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
