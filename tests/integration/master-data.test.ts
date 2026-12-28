import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { barang, kategori, satuan, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getKategori, POST as postKategori } from "@/app/api/kategori/route";
import { PATCH as patchKategori, DELETE as deleteKategori } from "@/app/api/kategori/[id]/route";
import { GET as getSatuan, POST as postSatuan } from "@/app/api/satuan/route";
import { PATCH as patchSatuan, DELETE as deleteSatuan } from "@/app/api/satuan/[id]/route";
import { GET as getBarang, POST as postBarang } from "@/app/api/barang/route";
import {
  GET as getBarangById,
  PATCH as patchBarang,
  DELETE as deleteBarang,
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

describe("Master Data Schema & API (/api/kategori, /api/satuan, /api/barang)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let stafCookie: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-master-data";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Master Data",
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
    ]);
    await db.insert(satuan).values([{ name: "pcs" }, { name: "dus" }]);

    adminCookie = await signInAs("admin_toko", "AdminSandi123!");
    stafCookie = await signInAs("staf_gudang", "StafSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("creates kategori and barang tables with required columns and constraints", async () => {
    const tablesResult = await testDb.pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    const tableNames = tablesResult.rows.map((r) => r.table_name);

    expect(tableNames).toContain("kategori");
    expect(tableNames).toContain("barang");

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
    expect(byCol.get("kode_sku")?.is_nullable).toBe("NO");
    expect(byCol.get("nama_barang")?.is_nullable).toBe("NO");
    expect(byCol.get("satuan_id")?.is_nullable).toBe("NO");
    expect(byCol.get("kategori_id")?.is_nullable).toBe("YES");
    expect(byCol.get("is_archived")?.is_nullable).toBe("NO");

    expect(byCol.get("sisa_stok")).toMatchObject({
      data_type: "numeric",
      numeric_precision: 12,
      numeric_scale: 2,
    });
    expect(byCol.get("stok_minimum")).toMatchObject({
      data_type: "numeric",
      numeric_precision: 12,
      numeric_scale: 2,
    });
  });

  it("allows Admin to create, list, rename, and delete unused Kategori, while rejecting duplicates and in-use deletion", async () => {
    const createRes = await postKategori(
      new Request("http://localhost/api/kategori", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Minuman" }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.item).toMatchObject({ name: "Minuman" });

    // Duplicate name rejected
    const dupRes = await postKategori(
      new Request("http://localhost/api/kategori", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Minuman" }),
      })
    );
    expect(dupRes.status).toBe(409);

    // List
    const listRes = await getKategori(
      new Request("http://localhost/api/kategori", {
        headers: { cookie: stafCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.items).toHaveLength(1);

    // Rename
    const renameRes = await patchKategori(
      new Request(`http://localhost/api/kategori/${created.item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Minuman Dingin" }),
      }),
      { params: Promise.resolve({ id: String(created.item.id) }) }
    );
    expect(renameRes.status).toBe(200);
    expect((await renameRes.json()).item.name).toBe("Minuman Dingin");

    // Attach a barang to prevent deletion
    const db = getDb();
    const [satuanRow] = await db.select().from(satuan).limit(1);
    await db.insert(barang).values({
      kodeSku: "SKU-KAT-1",
      namaBarang: "Es Teh",
      kategoriId: created.item.id,
      satuanId: satuanRow.id,
    });

    const delInUseRes = await deleteKategori(
      new Request(`http://localhost/api/kategori/${created.item.id}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(created.item.id) }) }
    );
    expect(delInUseRes.status).toBe(409);

    // Create another unused kategori and delete it
    const unusedRes = await postKategori(
      new Request("http://localhost/api/kategori", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "Snack" }),
      })
    );
    const unusedId = (await unusedRes.json()).item.id;

    const delUnusedRes = await deleteKategori(
      new Request(`http://localhost/api/kategori/${unusedId}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(unusedId) }) }
    );
    expect(delUnusedRes.status).toBe(200);
  });

  it("allows Admin to manage Satuan and enforces RBAC (403 for Staf, 401 for unauthenticated)", async () => {
    // Unauthenticated
    const unauthRes = await getSatuan(new Request("http://localhost/api/satuan"));
    expect(unauthRes.status).toBe(401);

    // Staf can read
    const stafListRes = await getSatuan(
      new Request("http://localhost/api/satuan", {
        headers: { cookie: stafCookie },
      })
    );
    expect(stafListRes.status).toBe(200);
    expect((await stafListRes.json()).items).toHaveLength(2);

    // Staf cannot write Kategori or Satuan
    const stafPostKat = await postKategori(
      new Request("http://localhost/api/kategori", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: stafCookie },
        body: JSON.stringify({ name: "Terlarang" }),
      })
    );
    expect(stafPostKat.status).toBe(403);

    const stafPostSat = await postSatuan(
      new Request("http://localhost/api/satuan", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: stafCookie },
        body: JSON.stringify({ name: "box" }),
      })
    );
    expect(stafPostSat.status).toBe(403);

    // Admin creates, edits, deletes unused Satuan
    const createSatRes = await postSatuan(
      new Request("http://localhost/api/satuan", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "karung" }),
      })
    );
    expect(createSatRes.status).toBe(201);
    const createdSat = (await createSatRes.json()).item;

    const editSatRes = await patchSatuan(
      new Request(`http://localhost/api/satuan/${createdSat.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ name: "sak" }),
      }),
      { params: Promise.resolve({ id: String(createdSat.id) }) }
    );
    expect(editSatRes.status).toBe(200);
    expect((await editSatRes.json()).item.name).toBe("sak");

    const delSatRes = await deleteSatuan(
      new Request(`http://localhost/api/satuan/${createdSat.id}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(createdSat.id) }) }
    );
    expect(delSatRes.status).toBe(200);
  });

  it("creates and edits Barang metadata without allowing direct sisa_stok edits, and enforces RBAC", async () => {
    const db = getDb();
    const [kat] = await db.insert(kategori).values({ name: "Sembako" }).returning();
    const [sat] = await db.select().from(satuan).limit(1);

    // Staf cannot create barang
    const stafCreate = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: stafCookie },
        body: JSON.stringify({
          kodeSku: "SKU-001",
          namaBarang: "Beras 5kg",
          satuanId: sat.id,
        }),
      })
    );
    expect(stafCreate.status).toBe(403);

    // Missing satuanId rejected
    const missingSat = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-001",
          namaBarang: "Beras 5kg",
        }),
      })
    );
    expect(missingSat.status).toBe(400);

    // Create barang with sisaStok attempt (must stay 0.00)
    const createRes = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-001",
          namaBarang: "Beras Premium",
          kategoriId: kat.id,
          satuanId: sat.id,
          stokMinimum: "5.50",
          sisaStok: "999.00",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created).toMatchObject({
      kodeSku: "SKU-001",
      namaBarang: "Beras Premium",
      kategoriId: kat.id,
      satuanId: sat.id,
      stokMinimum: "5.50",
      sisaStok: "0.00",
      isArchived: false,
    });

    // Duplicate kodeSku rejected
    const dupRes = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "SKU-001",
          namaBarang: "Beras Lain",
          satuanId: sat.id,
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Staf can view single barang, cannot edit or delete
    const stafGet = await getBarangById(
      new Request(`http://localhost/api/barang/${created.id}`, {
        headers: { cookie: stafCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(stafGet.status).toBe(200);

    const stafPatch = await patchBarang(
      new Request(`http://localhost/api/barang/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: stafCookie },
        body: JSON.stringify({ namaBarang: "Diubah Staf" }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(stafPatch.status).toBe(403);

    const stafDel = await deleteBarang(
      new Request(`http://localhost/api/barang/${created.id}`, {
        method: "DELETE",
        headers: { cookie: stafCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(stafDel.status).toBe(403);

    // Admin updates metadata; sisaStok remains 0.00 even if sent in payload
    const patchRes = await patchBarang(
      new Request(`http://localhost/api/barang/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          namaBarang: "Beras Super",
          kategoriId: null,
          stokMinimum: 12.25,
          sisaStok: "100.00",
        }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()).item;
    expect(updated).toMatchObject({
      namaBarang: "Beras Super",
      kategoriId: null,
      stokMinimum: "12.25",
      sisaStok: "0.00",
    });
  });

  it("allows permanent delete when Barang has zero Mutasi Stok, and forces soft-archive when Mutasi Stok exists", async () => {
    const db = getDb();
    const [sat] = await db.select().from(satuan).limit(1);

    const resA = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "DEL-ZERO",
          namaBarang: "Barang Tanpa Mutasi",
          satuanId: sat.id,
        }),
      })
    );
    const barangZero = (await resA.json()).item;

    const delZeroRes = await deleteBarang(
      new Request(`http://localhost/api/barang/${barangZero.id}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(barangZero.id) }) }
    );
    expect(delZeroRes.status).toBe(200);

    const getDeleted = await getBarangById(
      new Request(`http://localhost/api/barang/${barangZero.id}`, {
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(barangZero.id) }) }
    );
    expect(getDeleted.status).toBe(404);

    // Create barang with mutasi_stok row
    const resB = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          kodeSku: "DEL-MUTASI",
          namaBarang: "Barang Ada Mutasi",
          satuanId: sat.id,
        }),
      })
    );
    const barangWithMutasi = (await resB.json()).item;

    await testDb.pool.query(
      `INSERT INTO mutasi_stok (gudang_id, barang_id, type, quantity_delta, resulting_balance, dibuat_oleh)
       VALUES ((SELECT id FROM gudang WHERE is_default = true LIMIT 1), $1, 'MASUK', 1.00, 1.00, (SELECT id FROM users WHERE username = 'admin_toko' LIMIT 1))`,
      [barangWithMutasi.id]
    );

    const delWithMutasiRes = await deleteBarang(
      new Request(`http://localhost/api/barang/${barangWithMutasi.id}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(barangWithMutasi.id) }) }
    );
    expect(delWithMutasiRes.status).toBe(409);

    // Soft-archive succeeds
    const archiveRes = await patchBarang(
      new Request(`http://localhost/api/barang/${barangWithMutasi.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ isArchived: true }),
      }),
      { params: Promise.resolve({ id: String(barangWithMutasi.id) }) }
    );
    expect(archiveRes.status).toBe(200);
    expect((await archiveRes.json()).item.isArchived).toBe(true);
  });

  it("supports Staf server-side search, Kategori/status/archived filtering, and pagination", async () => {
    const db = getDb();
    const [katMinuman, katSnack] = await db
      .insert(kategori)
      .values([{ name: "Minuman" }, { name: "Snack" }])
      .returning();
    const [satPcs] = await db.select().from(satuan).limit(1);

    await db.insert(barang).values([
      {
        kodeSku: "MNM-001",
        namaBarang: "Air Mineral 600ml",
        kategoriId: katMinuman.id,
        satuanId: satPcs.id,
        sisaStok: "25.00",
        stokMinimum: "10.00",
        isArchived: false,
      },
      {
        kodeSku: "MNM-002",
        namaBarang: "Teh Botol",
        kategoriId: katMinuman.id,
        satuanId: satPcs.id,
        sisaStok: "5.00",
        stokMinimum: "5.00",
        isArchived: false,
      },
      {
        kodeSku: "SNK-001",
        namaBarang: "Keripik Kentang",
        kategoriId: katSnack.id,
        satuanId: satPcs.id,
        sisaStok: "0.00",
        stokMinimum: "5.00",
        isArchived: false,
      },
      {
        kodeSku: "SNK-002",
        namaBarang: "Biskuit Coklat",
        kategoriId: katSnack.id,
        satuanId: satPcs.id,
        sisaStok: "12.00",
        stokMinimum: "4.00",
        isArchived: false,
      },
      {
        kodeSku: "ARC-001",
        namaBarang: "Produk Lama",
        kategoriId: katSnack.id,
        satuanId: satPcs.id,
        sisaStok: "0.00",
        stokMinimum: "0.00",
        isArchived: true,
      },
    ]);

    // Default active list with pagination (pageSize=2)
    const page1Res = await getBarang(
      new Request("http://localhost/api/barang?page=1&pageSize=2", {
        headers: { cookie: stafCookie },
      })
    );
    expect(page1Res.status).toBe(200);
    const page1 = await page1Res.json();
    expect(page1).toMatchObject({ total: 4, page: 1, pageSize: 2, totalPages: 2 });
    expect(page1.items).toHaveLength(2);

    const page2Res = await getBarang(
      new Request("http://localhost/api/barang?page=2&pageSize=2", {
        headers: { cookie: stafCookie },
      })
    );
    const page2 = await page2Res.json();
    expect(page2.items).toHaveLength(2);

    // Search by kode_sku or nama_barang
    const searchSkuRes = await getBarang(
      new Request("http://localhost/api/barang?q=mnm-002", {
        headers: { cookie: stafCookie },
      })
    );
    const searchSku = await searchSkuRes.json();
    expect(searchSku.items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual(["MNM-002"]);

    const searchNameRes = await getBarang(
      new Request("http://localhost/api/barang?q=kentang", {
        headers: { cookie: stafCookie },
      })
    );
    expect((await searchNameRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual([
      "SNK-001",
    ]);

    // Filter by Kategori
    const katRes = await getBarang(
      new Request(`http://localhost/api/barang?kategoriId=${katMinuman.id}`, {
        headers: { cookie: stafCookie },
      })
    );
    expect((await katRes.json()).total).toBe(2);

    // Filter by stock status: aman, stok_menipis, habis
    const amanRes = await getBarang(
      new Request("http://localhost/api/barang?status=aman", {
        headers: { cookie: stafCookie },
      })
    );
    expect(
      (await amanRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku).sort()
    ).toEqual(["MNM-001", "SNK-002"]);

    const menipisRes = await getBarang(
      new Request("http://localhost/api/barang?status=stok_menipis", {
        headers: { cookie: stafCookie },
      })
    );
    expect((await menipisRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual([
      "MNM-002",
    ]);

    const habisRes = await getBarang(
      new Request("http://localhost/api/barang?status=habis", {
        headers: { cookie: stafCookie },
      })
    );
    expect((await habisRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual([
      "SNK-001",
    ]);

    // Archived toggle
    const archivedRes = await getBarang(
      new Request("http://localhost/api/barang?archived=true", {
        headers: { cookie: stafCookie },
      })
    );
    expect((await archivedRes.json()).items.map((i: { kodeSku: string }) => i.kodeSku)).toEqual([
      "ARC-001",
    ]);
  });
});
