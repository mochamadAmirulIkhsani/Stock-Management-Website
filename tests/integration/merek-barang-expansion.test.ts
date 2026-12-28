import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { barang, gudang, merek, satuan, stokGudang, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMerek, POST as postMerek } from "@/app/api/merek/route";
import { PATCH as patchMerek, DELETE as deleteMerek } from "@/app/api/merek/[id]/route";
import { GET as getLookupMerek } from "@/app/api/lookups/merek/route";
import { GET as getLookupBarang } from "@/app/api/lookups/barang/route";
import { GET as getGlobalSearch } from "@/app/api/search/route";
import { GET as getBarang, POST as postBarang } from "@/app/api/barang/route";
import {
  GET as getBarangById,
  PATCH as patchBarang,
} from "@/app/api/barang/[id]/route";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

async function signInAs(identifier: string, password: string): Promise<string> {
  const res = await postLogin(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    })
  );
  if (res.status !== 200) {
    throw new Error(`Failed to sign in as ${identifier}: ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing set-cookie header");
  return extractCookiePair(setCookie);
}

describe("M2.2: Master Merek & Expanded Barang", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let stafCookie: string;
  let viewerCookie: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-m2-merek-barang";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE mutasi_stok, stok_gudang, barang, merek, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji M2.2",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "admin_m2",
        email: "admin.m2@toko.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleIds.admin,
        isActive: true,
      },
      {
        username: "staf_m2",
        email: "staf.m2@toko.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
      {
        username: "viewer_m2",
        email: "viewer.m2@toko.id",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleIds.viewer,
        isActive: true,
      },
    ]);
    await db.insert(satuan).values([{ name: "pcs" }, { name: "dus" }]);

    adminCookie = await signInAs("admin_m2", "AdminSandi123!");
    stafCookie = await signInAs("staf_m2", "StafSandi123!");
    viewerCookie = await signInAs("viewer_m2", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("creates merek table and additive nullable barang expansion columns with constraints", async () => {
    const tablesResult = await testDb.pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    const tableNames = tablesResult.rows.map((r) => r.table_name);
    expect(tableNames).toContain("merek");

    const barangCols = await testDb.pool.query<{
      column_name: string;
      data_type: string;
      numeric_precision: number | null;
      numeric_scale: number | null;
      is_nullable: string;
    }>(`
      SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'barang'
    `);

    const byCol = new Map(barangCols.rows.map((r) => [r.column_name, r]));
    expect(byCol.get("merek_id")?.is_nullable).toBe("YES");
    expect(byCol.get("barcode")?.is_nullable).toBe("YES");
    expect(byCol.get("deskripsi")?.is_nullable).toBe("YES");
    expect(byCol.get("harga_beli_default")).toMatchObject({
      data_type: "numeric",
      numeric_precision: 14,
      numeric_scale: 2,
      is_nullable: "YES",
    });
    expect(byCol.get("harga_jual_default")).toMatchObject({
      data_type: "numeric",
      numeric_precision: 14,
      numeric_scale: 2,
      is_nullable: "YES",
    });

    // Existing/legacy insert without new fields succeeds with null defaults
    const db = getDb();
    const [sat] = await db.select().from(satuan).limit(1);
    const [legacyRow] = await db
      .insert(barang)
      .values({
        kodeSku: "LEGACY-001",
        namaBarang: "Barang V1 Lama",
        satuanId: sat.id,
      })
      .returning();

    expect(legacyRow.merekId).toBeNull();
    expect(legacyRow.barcode).toBeNull();
    expect(legacyRow.deskripsi).toBeNull();
    expect(legacyRow.hargaBeliDefault).toBeNull();
    expect(legacyRow.hargaJualDefault).toBeNull();

    // Ensure stokGudang & gudang imports stay type-checked for upcoming slices
    expect(gudang).toBeDefined();
    expect(stokGudang).toBeDefined();
  });

  it("allows merek:manage CRUD, enforces case-insensitive uniqueness, blocks in-use DELETE with 409, and serves /api/lookups/merek", async () => {
    // Unauthenticated rejected with 401
    const unauthRes = await getMerek(new Request("http://localhost/api/merek"));
    expect(unauthRes.status).toBe(401);

    // Staf (without merek:manage) gets 403 on write
    const stafCreate = await postMerek(
      new Request("http://localhost/api/merek", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: stafCookie },
        body: JSON.stringify({ name: "Indofood" }),
      })
    );
    expect(stafCreate.status).toBe(403);

    // Admin (with merek:manage) creates Merek
    const createRes = await postMerek(
      new Request("http://localhost/api/merek", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Indofood" }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.name).toBe("Indofood");

    // Case-insensitive duplicate rejected with 409
    const dupRes = await postMerek(
      new Request("http://localhost/api/merek", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "INDOFOOD" }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Create second Merek for rename-conflict test
    const createSecond = await postMerek(
      new Request("http://localhost/api/merek", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Unilever" }),
      })
    );
    expect(createSecond.status).toBe(201);
    const second = (await createSecond.json()).item;

    // Rename to case-insensitive duplicate returns 409
    const dupRename = await patchMerek(
      new Request(`http://localhost/api/merek/${second.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "indofood" }),
      }),
      { params: Promise.resolve({ id: String(second.id) }) }
    );
    expect(dupRename.status).toBe(409);

    // Valid rename succeeds
    const renameRes = await patchMerek(
      new Request(`http://localhost/api/merek/${second.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Unilever Indonesia" }),
      }),
      { params: Promise.resolve({ id: String(second.id) }) }
    );
    expect(renameRes.status).toBe(200);
    expect((await renameRes.json()).item.name).toBe("Unilever Indonesia");

    // Lookup endpoint returns filtered results for authorized users (e.g. Viewer with barang:view)
    const lookupRes = await getLookupMerek(
      new Request("http://localhost/api/lookups/merek?q=indo", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(lookupRes.status).toBe(200);
    const lookupBody = await lookupRes.json();
    expect(lookupBody.items.map((i: { nama: string }) => i.nama)).toEqual([
      "Indofood",
      "Unilever Indonesia",
    ]);

    // Attach a Barang to Indofood -> DELETE must return 409 and NOT delete
    const db = getDb();
    const [sat] = await db.select().from(satuan).limit(1);
    await db.insert(barang).values({
      kodeSku: "SKU-MRK-1",
      namaBarang: "Mi Goreng",
      merekId: created.id,
      satuanId: sat.id,
    });

    const delInUse = await deleteMerek(
      new Request(`http://localhost/api/merek/${created.id}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(delInUse.status).toBe(409);

    // Confirm Indofood still exists
    const listAfterBlockedDel = await getMerek(
      new Request("http://localhost/api/merek", {
        headers: { cookie: adminCookie },
      })
    );
    const listBody = await listAfterBlockedDel.json();
    expect(listBody.items.find((m: { id: number }) => m.id === created.id)).toBeTruthy();

    // Delete unreferenced Merek succeeds
    const delUnused = await deleteMerek(
      new Request(`http://localhost/api/merek/${second.id}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(second.id) }) }
    );
    expect(delUnused.status).toBe(200);
  });

  it("validates and saves expanded Barang fields (merekId, barcode, deskripsi, IDR prices) with blank-to-null normalization and 409/400 guards", async () => {
    const db = getDb();
    const [sat] = await db.select().from(satuan).limit(1);
    const [mrk] = await db.insert(merek).values({ name: "SariWangi" }).returning();

    // Negative hargaBeliDefault rejected with 400
    const negBeli = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-NEG-1",
          namaBarang: "Teh Celup",
          satuanId: sat.id,
          hargaBeliDefault: -500,
        }),
      })
    );
    expect(negBeli.status).toBe(400);

    // Negative hargaJualDefault rejected with 400
    const negJual = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-NEG-2",
          namaBarang: "Teh Celup",
          satuanId: sat.id,
          hargaJualDefault: "-10.50",
        }),
      })
    );
    expect(negJual.status).toBe(400);

    // Non-existent merekId rejected with 400
    const badMerek = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-BAD-MRK",
          namaBarang: "Teh Celup",
          satuanId: sat.id,
          merekId: 99999,
        }),
      })
    );
    expect(badMerek.status).toBe(400);

    // Create Barang with full expanded metadata
    const createRes = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-TEH-01",
          namaBarang: "Teh Celup Asli 25s",
          satuanId: sat.id,
          merekId: mrk.id,
          barcode: "8991234567890",
          deskripsi: "Teh hitam celup isi 25 kantong",
          hargaBeliDefault: 8500,
          hargaJualDefault: "11000.50",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created).toMatchObject({
      kodeSku: "SKU-TEH-01",
      merekId: mrk.id,
      barcode: "8991234567890",
      deskripsi: "Teh hitam celup isi 25 kantong",
      hargaBeliDefault: "8500.00",
      hargaJualDefault: "11000.50",
    });

    // Duplicate case-insensitive barcode returns 409
    const dupBarcode = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-TEH-02",
          namaBarang: "Teh Lain",
          satuanId: sat.id,
          barcode: "8991234567890",
        }),
      })
    );
    expect(dupBarcode.status).toBe(409);

    // Blank/whitespace barcode normalized to NULL (multiple items allowed)
    const blankA = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-BLANK-1",
          namaBarang: "Gula Pasir Curah",
          satuanId: sat.id,
          barcode: "   ",
          deskripsi: "  ",
          hargaBeliDefault: "",
          hargaJualDefault: null,
        }),
      })
    );
    expect(blankA.status).toBe(201);
    const itemBlankA = (await blankA.json()).item;
    expect(itemBlankA.barcode).toBeNull();
    expect(itemBlankA.deskripsi).toBeNull();
    expect(itemBlankA.hargaBeliDefault).toBeNull();
    expect(itemBlankA.hargaJualDefault).toBeNull();

    const blankB = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-BLANK-2",
          namaBarang: "Tepung Curah",
          satuanId: sat.id,
          barcode: "",
        }),
      })
    );
    expect(blankB.status).toBe(201);
    expect((await blankB.json()).item.barcode).toBeNull();

    // Update duplicate barcode returns 409
    const patchDupBarcode = await patchBarang(
      new Request(`http://localhost/api/barang/${itemBlankA.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ barcode: "8991234567890" }),
      }),
      { params: Promise.resolve({ id: String(itemBlankA.id) }) }
    );
    expect(patchDupBarcode.status).toBe(409);

    // Update valid expanded fields and clear barcode with empty string -> null
    const patchOk = await patchBarang(
      new Request(`http://localhost/api/barang/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          barcode: "",
          deskripsi: "Diperbarui",
          hargaBeliDefault: 0,
          hargaJualDefault: "12500",
        }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchOk.status).toBe(200);
    const patched = (await patchOk.json()).item;
    expect(patched).toMatchObject({
      barcode: null,
      deskripsi: "Diperbarui",
      hargaBeliDefault: "0.00",
      hargaJualDefault: "12500.00",
    });
  });

  it("supports barcode/SKU search, Merek filtering, global search by barcode, and per-Gudang Sisa Stok breakdown", async () => {
    const db = getDb();
    const [sat] = await db.select().from(satuan).limit(1);
    const [mrkIndofood, mrkWings] = await db
      .insert(merek)
      .values([{ name: "Indofood" }, { name: "Wings" }])
      .returning();

    const [defaultGudang] = await db.select().from(gudang).limit(1);
    const [cabangGudang] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-TIMUR",
        namaGudang: "Gudang Timur",
        isDefault: false,
        isArchived: false,
      })
      .returning();

    const [b1, b2] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-IND-01",
          namaBarang: "Indomie Goreng",
          merekId: mrkIndofood.id,
          satuanId: sat.id,
          barcode: "8998866200578",
          hargaBeliDefault: "2800.00",
          hargaJualDefault: "3500.00",
          sisaStok: "15.00",
        },
        {
          kodeSku: "SKU-WNG-01",
          namaBarang: "Mie Sedaap Goreng",
          merekId: mrkWings.id,
          satuanId: sat.id,
          barcode: "8998866200999",
          sisaStok: "8.00",
        },
        {
          kodeSku: "SKU-NOMRK-01",
          namaBarang: "Kacang Curah",
          merekId: null,
          satuanId: sat.id,
          barcode: null,
          sisaStok: "4.00",
        },
      ])
      .returning();

    await db.insert(stokGudang).values([
      { gudangId: defaultGudang.id, barangId: b1.id, sisaStok: "10.00" },
      { gudangId: cabangGudang.id, barangId: b1.id, sisaStok: "5.00" },
      { gudangId: defaultGudang.id, barangId: b2.id, sisaStok: "8.00" },
    ]);

    // Search by exact scanned barcode
    const barcodeSearchRes = await getBarang(
      new Request("http://localhost/api/barang?q=8998866200578", {
        headers: { cookie: stafCookie },
      })
    );
    expect(barcodeSearchRes.status).toBe(200);
    const barcodeSearch = await barcodeSearchRes.json();
    expect(barcodeSearch.items).toHaveLength(1);
    expect(barcodeSearch.items[0]).toMatchObject({
      kodeSku: "SKU-IND-01",
      barcode: "8998866200578",
      merekId: mrkIndofood.id,
      merekName: "Indofood",
      hargaBeliDefault: "2800.00",
      hargaJualDefault: "3500.00",
    });
    expect(barcodeSearch.items[0].stokPerGudang).toEqual([
      expect.objectContaining({
        gudangId: defaultGudang.id,
        kodeGudang: "GDG-UTAMA",
        namaGudang: "Gudang Utama",
        sisaStok: "10.00",
      }),
      expect.objectContaining({
        gudangId: cabangGudang.id,
        kodeGudang: "GDG-TIMUR",
        namaGudang: "Gudang Timur",
        sisaStok: "5.00",
      }),
    ]);

    // Detail endpoint includes stokPerGudang & merekName
    const detailRes = await getBarangById(
      new Request(`http://localhost/api/barang/${b1.id}`, {
        headers: { cookie: viewerCookie },
      }),
      { params: Promise.resolve({ id: String(b1.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()).item;
    expect(detail.merekName).toBe("Indofood");
    expect(detail.stokPerGudang).toHaveLength(2);

    // Filter by merekId
    const byMerekRes = await getBarang(
      new Request(`http://localhost/api/barang?merekId=${mrkWings.id}`, {
        headers: { cookie: stafCookie },
      })
    );
    expect(byMerekRes.status).toBe(200);
    expect((await byMerekRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual([
      "SKU-WNG-01",
    ]);

    // Filter by merekId=none
    const noMerekRes = await getBarang(
      new Request("http://localhost/api/barang?merekId=none", {
        headers: { cookie: stafCookie },
      })
    );
    expect(noMerekRes.status).toBe(200);
    expect((await noMerekRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual([
      "SKU-NOMRK-01",
    ]);

    // Lookup & Global Search also find Barang by barcode
    const lookupByBarcode = await getLookupBarang(
      new Request("http://localhost/api/lookups/barang?q=8998866200999", {
        headers: { cookie: stafCookie },
      })
    );
    expect(lookupByBarcode.status).toBe(200);
    expect((await lookupByBarcode.json()).items.map((i: { kode: string }) => i.kode)).toEqual([
      "SKU-WNG-01",
    ]);

    const globalSearchByBarcode = await getGlobalSearch(
      new Request("http://localhost/api/search?q=8998866200578", {
        headers: { cookie: stafCookie },
      })
    );
    expect(globalSearchByBarcode.status).toBe(200);
    const gsBody = await globalSearchByBarcode.json();
    const barangGroup = gsBody.groups.find((g: { id: string }) => g.id === "barang");
    expect(barangGroup?.items.map((i: { code: string }) => i.code)).toEqual(["SKU-IND-01"]);
  });
});
