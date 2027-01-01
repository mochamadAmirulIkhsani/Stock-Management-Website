import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  kategori,
  mutasiStok,
  pemasok,
  persetujuanRequests,
  pesananPembelian,
  roles,
  satuan,
  stokGudang,
  storeSettings,
  transferStok,
  users,
} from "@/db/schema";
import { resolveDefaultGudang } from "@/lib/mutasi-stok";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getDashboard } from "@/app/api/dashboard/route";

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

describe("Dashboard Metrics & Priority Lists (/api/dashboard)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let stafCookie: string;
  let adminId: number;
  let satId: number;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-dashboard";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE persetujuan_requests, pesanan_pembelian, transfer_stok, stok_gudang, mutasi_stok, barang, kategori, satuan, pemasok, store_settings, users RESTART IDENTITY CASCADE"
    );
    await testDb.pool.query("DELETE FROM gudang WHERE is_default = false");
    await testDb.pool.query(
      "UPDATE gudang SET kapasitas_maks_unit = NULL, kapasitas_maks_slot = NULL, is_archived = false WHERE is_default = true"
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Dashboard",
      setupCompletedAt: new Date(),
    });
    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_dash",
          email: "admin@dash.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "staf_dash",
          email: "staf@dash.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
      ])
      .returning();
    adminId = insertedUsers[0].id;

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    satId = sat.id;

    adminCookie = await signInAs("admin_dash", "AdminSandi123!");
    stafCookie = await signInAs("staf_dash", "StafSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("rejects unauthenticated requests and returns accurate 4 metric cards for both Staf and Admin", async () => {
    const unauthRes = await getDashboard(new Request("http://localhost/api/dashboard"));
    expect(unauthRes.status).toBe(401);

    const db = getDb();
    const [bAman, bMenipis, bHabis] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-AMAN",
          namaBarang: "Barang Aman",
          satuanId: satId,
          sisaStok: "25.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-MENIPIS",
          namaBarang: "Barang Menipis",
          satuanId: satId,
          sisaStok: "4.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-HABIS",
          namaBarang: "Barang Habis",
          satuanId: satId,
          sisaStok: "0.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-ARSIP",
          namaBarang: "Barang Arsip",
          satuanId: satId,
          sisaStok: "0.00",
          stokMinimum: "5.00",
          isArchived: true,
        },
      ])
      .returning();

    const now = new Date();
    const twoDaysAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);

    const defaultGudang = await resolveDefaultGudang(db);
    await db.insert(mutasiStok).values([
      {
        gudangId: defaultGudang.id,
        barangId: bAman.id,
        type: "MASUK",
        quantityDelta: "10.00",
        resultingBalance: "25.00",
        note: "Masuk hari ini 1",
        dibuatOleh: adminId,
        createdAt: now,
      },
      {
        gudangId: defaultGudang.id,
        barangId: bMenipis.id,
        type: "MASUK",
        quantityDelta: "5.50",
        resultingBalance: "9.50",
        note: "Masuk hari ini 2",
        dibuatOleh: adminId,
        createdAt: now,
      },
      {
        gudangId: defaultGudang.id,
        barangId: bMenipis.id,
        type: "KELUAR",
        quantityDelta: "-5.50",
        resultingBalance: "4.00",
        note: "Keluar hari ini",
        dibuatOleh: adminId,
        createdAt: now,
      },
      {
        gudangId: defaultGudang.id,
        barangId: bHabis.id,
        type: "KELUAR",
        quantityDelta: "-3.00",
        resultingBalance: "0.00",
        note: "Keluar 2 hari lalu",
        dibuatOleh: adminId,
        createdAt: twoDaysAgo,
      },
    ]);

    for (const cookie of [stafCookie, adminCookie]) {
      const res = await getDashboard(
        new Request("http://localhost/api/dashboard", {
          headers: { cookie },
        })
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.metrics).toEqual({
        totalActiveBarang: 3,
        lowStockCount: 1,
        outOfStockCount: 1,
        todayMasukCount: 2,
        todayKeluarCount: 1,
        todayMasukTotal: "15.50",
        todayKeluarTotal: "5.50",
      });
    }
  });

  it("returns low/out-of-stock barang ordered HABIS first and limits latestMutasi to 10 newest rows", async () => {
    const db = getDb();
    const [bSafe, bLow, bOut] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-SAFE",
          namaBarang: "Barang Aman",
          satuanId: satId,
          sisaStok: "50.00",
          stokMinimum: "10.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-LOW",
          namaBarang: "Barang Menipis",
          satuanId: satId,
          sisaStok: "3.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-OUT",
          namaBarang: "Barang Habis",
          satuanId: satId,
          sisaStok: "0.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-ARCHIVED-OUT",
          namaBarang: "Barang Arsip Habis",
          satuanId: satId,
          sisaStok: "0.00",
          stokMinimum: "5.00",
          isArchived: true,
        },
      ])
      .returning();

    const defaultGudang = await resolveDefaultGudang(db);
    const baseTime = new Date("2026-12-27T01:00:00Z").getTime();
    const mutasiRows = Array.from({ length: 12 }, (_, idx) => ({
      gudangId: defaultGudang.id,
      barangId: idx % 2 === 0 ? bSafe.id : bLow.id,
      type: (idx % 2 === 0 ? "MASUK" : "KELUAR") as "MASUK" | "KELUAR",
      quantityDelta: idx % 2 === 0 ? "2.00" : "-1.00",
      resultingBalance: "10.00",
      note: `Mutasi ke-${idx + 1}`,
      dibuatOleh: adminId,
      createdAt: new Date(baseTime + idx * 60_000),
    }));
    await db.insert(mutasiStok).values(mutasiRows);

    const res = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: stafCookie },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.lowStockItems).toHaveLength(2);
    expect(data.lowStockItems[0]).toMatchObject({
      id: bOut.id,
      kodeSku: "SKU-OUT",
      status: "HABIS",
    });
    expect(data.lowStockItems[1]).toMatchObject({
      id: bLow.id,
      kodeSku: "SKU-LOW",
      status: "MENIPIS",
    });

    expect(data.latestMutasi).toHaveLength(10);
    expect(data.latestMutasi[0]).toMatchObject({
      note: "Mutasi ke-12",
      dibuatOlehUsername: "admin_dash",
      satuanName: "pcs",
    });
    expect(data.latestMutasi[9]).toMatchObject({
      note: "Mutasi ke-3",
    });
  });

  it("filters KPIs, global vs per-warehouse stok_minimum, and highlights by gudangId and validates query params", async () => {
    const db = getDb();
    const defaultGudang = await resolveDefaultGudang(db);
    const [gudangB] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-B",
        namaGudang: "Gudang Cabang B",
        kapasitasMaksUnit: "200.00",
        isDefault: false,
        isArchived: false,
      })
      .returning();
    const [gudangArsip] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-ARS",
        namaGudang: "Gudang Arsip",
        isDefault: false,
        isArchived: true,
      })
      .returning();

    // Validation errors
    const badGudangRes = await getDashboard(
      new Request("http://localhost/api/dashboard?gudangId=abc", {
        headers: { cookie: adminCookie },
      })
    );
    expect(badGudangRes.status).toBe(400);

    const archivedGudangRes = await getDashboard(
      new Request(`http://localhost/api/dashboard?gudangId=${gudangArsip.id}`, {
        headers: { cookie: adminCookie },
      })
    );
    expect(archivedGudangRes.status).toBe(404);

    const badTrendRes = await getDashboard(
      new Request("http://localhost/api/dashboard?trendDays=14", {
        headers: { cookie: adminCookie },
      })
    );
    expect(badTrendRes.status).toBe(400);

    // Barang 1: global sisaStok=20 > global min=10 (AMAN globally),
    // but in Gudang B sisaStok=3 <= per-warehouse min=5 (MENIPIS in Gudang B!)
    // Barang 2: global sisaStok=5 <= global min=8 (MENIPIS globally),
    // in Gudang A sisaStok=5 > per-warehouse min=2 (AMAN in Gudang A),
    // in Gudang B sisaStok=0 (HABIS in Gudang B)
    const [b1, b2] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-MULTI-1",
          namaBarang: "Baut M8",
          satuanId: satId,
          sisaStok: "20.00",
          stokMinimum: "10.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-MULTI-2",
          namaBarang: "Mur M8",
          satuanId: satId,
          sisaStok: "5.00",
          stokMinimum: "8.00",
          isArchived: false,
        },
      ])
      .returning();

    await db.insert(stokGudang).values([
      {
        gudangId: defaultGudang.id,
        barangId: b1.id,
        sisaStok: "17.00",
        stokMinimum: "5.00",
        biayaRataRata: "1000.0000",
        nilaiPersediaan: "17000.00",
      },
      {
        gudangId: defaultGudang.id,
        barangId: b2.id,
        sisaStok: "5.00",
        stokMinimum: "2.00",
        biayaRataRata: "2000.0000",
        nilaiPersediaan: "10000.00",
      },
      {
        gudangId: gudangB.id,
        barangId: b1.id,
        sisaStok: "3.00",
        stokMinimum: "5.00",
        biayaRataRata: "1000.0000",
        nilaiPersediaan: "3000.00",
      },
      {
        gudangId: gudangB.id,
        barangId: b2.id,
        sisaStok: "0.00",
        stokMinimum: "5.00",
        biayaRataRata: "2000.0000",
        nilaiPersediaan: "0.00",
      },
    ]);

    const now = new Date();
    await db.insert(mutasiStok).values([
      {
        gudangId: defaultGudang.id,
        barangId: b1.id,
        type: "MASUK",
        quantityDelta: "17.00",
        resultingBalance: "17.00",
        note: "Masuk Gudang Utama",
        dibuatOleh: adminId,
        createdAt: now,
      },
      {
        gudangId: gudangB.id,
        barangId: b1.id,
        type: "MASUK",
        quantityDelta: "3.00",
        resultingBalance: "3.00",
        note: "Masuk Gudang B",
        dibuatOleh: adminId,
        createdAt: now,
      },
    ]);

    // 1) Semua Gudang -> uses global barang.stok_minimum (only b2 is MENIPIS, 0 HABIS)
    const allRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: adminCookie },
      })
    );
    expect(allRes.status).toBe(200);
    const allData = await allRes.json();
    expect(allData.selectedGudangId).toBeNull();
    expect(allData.warehouses.map((w: { id: number }) => w.id)).not.toContain(
      gudangArsip.id
    );
    expect(allData.metrics).toMatchObject({
      totalActiveBarang: 2,
      lowStockCount: 1,
      outOfStockCount: 0,
      todayMasukCount: 2,
      todayMasukTotal: "20.00",
    });
    expect(allData.adaptiveKpi).toEqual({
      kind: "VALUASI",
      totalValuasiStok: "30000.00",
      unvaluedItemCount: 0,
    });

    // 2) Specific Gudang B -> uses per-warehouse stok_gudang.stok_minimum (b1 MENIPIS, b2 HABIS)
    const gudangBRes = await getDashboard(
      new Request(`http://localhost/api/dashboard?gudangId=${gudangB.id}`, {
        headers: { cookie: adminCookie },
      })
    );
    expect(gudangBRes.status).toBe(200);
    const gudangBData = await gudangBRes.json();
    expect(gudangBData.selectedGudangId).toBe(gudangB.id);
    expect(gudangBData.metrics).toMatchObject({
      totalActiveBarang: 2,
      lowStockCount: 1,
      outOfStockCount: 1,
      todayMasukCount: 1,
      todayMasukTotal: "3.00",
    });
    expect(gudangBData.adaptiveKpi).toEqual({
      kind: "VALUASI",
      totalValuasiStok: "3000.00",
      unvaluedItemCount: 0,
    });
    expect(gudangBData.lowStockItems).toHaveLength(2);
    expect(gudangBData.lowStockItems[0]).toMatchObject({
      kodeSku: "SKU-MULTI-2",
      status: "HABIS",
      sisaStok: "0.00",
    });
    expect(gudangBData.lowStockItems[1]).toMatchObject({
      kodeSku: "SKU-MULTI-1",
      status: "MENIPIS",
      sisaStok: "3.00",
      stokMinimum: "5.00",
    });
    expect(gudangBData.latestMutasi).toHaveLength(1);
    expect(gudangBData.latestMutasi[0].note).toBe("Masuk Gudang B");
  });

  it("aggregates WIB (Asia/Jakarta) daily trend for 7 and 30 days accurately", async () => {
    const db = getDb();
    const defaultGudang = await resolveDefaultGudang(db);
    const [item] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-TREND",
        namaBarang: "Barang Tren",
        satuanId: satId,
        sisaStok: "50.00",
        stokMinimum: "5.00",
        isArchived: false,
      })
      .returning();

    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    await db.insert(mutasiStok).values([
      {
        gudangId: defaultGudang.id,
        barangId: item.id,
        type: "MASUK",
        quantityDelta: "12.00",
        resultingBalance: "12.00",
        note: "Masuk hari ini",
        dibuatOleh: adminId,
        createdAt: now,
      },
      {
        gudangId: defaultGudang.id,
        barangId: item.id,
        type: "KELUAR",
        quantityDelta: "-4.00",
        resultingBalance: "8.00",
        note: "Keluar 10 hari lalu",
        dibuatOleh: adminId,
        createdAt: tenDaysAgo,
      },
    ]);

    const res7 = await getDashboard(
      new Request("http://localhost/api/dashboard?trendDays=7", {
        headers: { cookie: adminCookie },
      })
    );
    expect(res7.status).toBe(200);
    const data7 = await res7.json();
    expect(data7.trendDays).toBe(7);
    expect(data7.stockTrend.points).toHaveLength(7);
    const sumMasuk7 = data7.stockTrend.points.reduce(
      (acc: number, p: { masukTotal: string }) => acc + Number(p.masukTotal),
      0
    );
    const sumKeluar7 = data7.stockTrend.points.reduce(
      (acc: number, p: { keluarTotal: string }) => acc + Number(p.keluarTotal),
      0
    );
    expect(sumMasuk7).toBe(12);
    expect(sumKeluar7).toBe(0);

    const res30 = await getDashboard(
      new Request("http://localhost/api/dashboard?trendDays=30", {
        headers: { cookie: adminCookie },
      })
    );
    expect(res30.status).toBe(200);
    const data30 = await res30.json();
    expect(data30.trendDays).toBe(30);
    expect(data30.stockTrend.points).toHaveLength(30);
    const sumKeluar30 = data30.stockTrend.points.reduce(
      (acc: number, p: { keluarTotal: string }) => acc + Number(p.keluarTotal),
      0
    );
    expect(sumKeluar30).toBe(4);
  });

  it("adapts 4th KPI card, 2nd chart, and highlight panels by RBAC role and redacts restricted payloads", async () => {
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    const defaultGudang = await resolveDefaultGudang(db);
    await db
      .update(gudang)
      .set({ kapasitasMaksUnit: "100.00" })
      .where(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (await import("drizzle-orm")).eq(gudang.id, defaultGudang.id)
      );

    const [gudang2] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-2",
        namaGudang: "Gudang Kedua",
        kapasitasMaksUnit: "50.00",
        isDefault: false,
        isArchived: false,
      })
      .returning();

    const [kat] = await db
      .insert(kategori)
      .values({ name: "Elektronik" })
      .returning();
    const [b] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-RBAC",
        namaBarang: "Kabel HDMI",
        kategoriId: kat.id,
        satuanId: satId,
        sisaStok: "40.00",
        stokMinimum: "5.00",
        isArchived: false,
      })
      .returning();

    await db.insert(stokGudang).values({
      gudangId: defaultGudang.id,
      barangId: b.id,
      sisaStok: "40.00",
      biayaRataRata: "50000.0000",
      nilaiPersediaan: "2000000.00",
    });

    // Seed 1 in-transit transfer, 1 pending approval, 1 open PO
    await db.insert(transferStok).values({
      documentNumber: "TRF-2026-0001",
      sourceGudangId: defaultGudang.id,
      destGudangId: gudang2.id,
      mode: "DUA_TAHAP",
      status: "DALAM_PERJALANAN",
      createdBy: adminId,
      dispatchedBy: adminId,
      dispatchedAt: new Date(),
    });

    const [sup] = await db
      .insert(pemasok)
      .values({
        kodePemasok: "SUP-01",
        namaPemasok: "PT Pemasok Jaya",
      })
      .returning();

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.insert(pesananPembelian).values({
      documentNumber: "PO-2026-0001",
      pemasokId: sup.id,
      gudangId: defaultGudang.id,
      expectedDate: yesterday,
      status: "DITERBITKAN",
      subtotalNet: "1000000.00",
      grandTotal: "1000000.00",
      createdBy: adminId,
    });

    await db.insert(persetujuanRequests).values({
      documentType: "ADJ",
      documentId: 999,
      documentNumber: "ADJ-2026-0001",
      domain: "INVENTARIS",
      status: "MENUNGGU",
      submittedBy: adminId,
      summaryAmountIdr: "500000.00",
      gudangId: defaultGudang.id,
    });

    // Create Pemantau, Manajer Gudang, Staf Pembelian users
    await db.insert(users).values([
      {
        username: "viewer_dash",
        email: "viewer@dash.id",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleIds.viewer,
        isActive: true,
      },
      {
        username: "mgr_dash",
        email: "mgr@dash.id",
        passwordHash: hashPassword("MgrSandi123!"),
        roleId: roleIds.warehouse_manager,
        isActive: true,
      },
      {
        username: "purch_dash",
        email: "purch@dash.id",
        passwordHash: hashPassword("PurchSandi123!"),
        roleId: roleIds.purchasing_staff,
        isActive: true,
      },
    ]);

    const viewerCookie = await signInAs("viewer_dash", "ViewerSandi123!");
    const mgrCookie = await signInAs("mgr_dash", "MgrSandi123!");
    const purchCookie = await signInAs("purch_dash", "PurchSandi123!");

    // 1. Super Admin: VALUASI + VALUASI_DISTRIBUSI + all highlight panels
    const adminRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: adminCookie },
      })
    );
    const adminData = await adminRes.json();
    expect(adminData.adaptiveKpi).toMatchObject({
      kind: "VALUASI",
      totalValuasiStok: "2000000.00",
    });
    expect(adminData.secondaryChart.kind).toBe("VALUASI_DISTRIBUSI");
    expect(adminData.secondaryChart.byGudang[0]).toMatchObject({
      totalValue: "2000000.00",
    });
    expect(adminData.secondaryChart.byKategori[0]).toMatchObject({
      label: "Elektronik",
      totalValue: "2000000.00",
    });
    expect(adminData.pendingApprovals).toMatchObject({
      totalCount: 1,
      inventoryCount: 1,
      purchasingCount: 0,
    });
    expect(adminData.inTransitTransfers).toMatchObject({ totalCount: 1 });
    expect(adminData.upcomingPurchaseOrders).toMatchObject({
      totalCount: 1,
      overdueCount: 1,
    });

    // 2. Pemantau: VALUASI + VALUASI_DISTRIBUSI, but NO pendingApprovals / transfers / POs
    const viewerRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: viewerCookie },
      })
    );
    const viewerData = await viewerRes.json();
    expect(viewerData.adaptiveKpi.kind).toBe("VALUASI");
    expect(viewerData.secondaryChart.kind).toBe("VALUASI_DISTRIBUSI");
    expect(viewerData.pendingApprovals).toBeNull();
    expect(viewerData.inTransitTransfers).toBeNull();
    expect(viewerData.upcomingPurchaseOrders).toBeNull();

    // 3. Manajer Gudang: TRANSFER_DALAM_PERJALANAN + UTILISASI_KAPASITAS + pendingApprovals, NO Rupiah valuation
    const mgrRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: mgrCookie },
      })
    );
    const mgrData = await mgrRes.json();
    expect(mgrData.adaptiveKpi).toEqual({
      kind: "TRANSFER_DALAM_PERJALANAN",
      inTransitCount: 1,
    });
    expect(mgrData.secondaryChart.kind).toBe("UTILISASI_KAPASITAS");
    expect(mgrData.secondaryChart.warehouses[0]).toMatchObject({
      gudangId: defaultGudang.id,
      effectivePct: 40,
    });
    expect(mgrData.pendingApprovals).toMatchObject({ totalCount: 1 });
    expect(mgrData.inTransitTransfers).toMatchObject({ totalCount: 1 });
    expect(mgrData.upcomingPurchaseOrders).toBeNull();
    expect(JSON.stringify(mgrData)).not.toContain("2000000");
    expect(JSON.stringify(mgrData)).not.toContain("500000");

    // 4. Staf Gudang: TRANSFER_DALAM_PERJALANAN + UTILISASI_KAPASITAS, NO pendingApprovals, NO Rupiah valuation
    const stafRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: stafCookie },
      })
    );
    const stafData = await stafRes.json();
    expect(stafData.adaptiveKpi).toEqual({
      kind: "TRANSFER_DALAM_PERJALANAN",
      inTransitCount: 1,
    });
    expect(stafData.secondaryChart.kind).toBe("UTILISASI_KAPASITAS");
    expect(stafData.pendingApprovals).toBeNull();
    expect(stafData.inTransitTransfers).toMatchObject({ totalCount: 1 });
    expect(stafData.upcomingPurchaseOrders).toBeNull();
    expect(JSON.stringify(stafData)).not.toContain("2000000");

    // 5. Staf Pembelian: PESANAN_PEMBELIAN_AKTIF + UTILISASI_KAPASITAS + upcomingPurchaseOrders, NO Rupiah valuation & NO approvals
    const purchRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: purchCookie },
      })
    );
    const purchData = await purchRes.json();
    expect(purchData.adaptiveKpi).toEqual({
      kind: "PESANAN_PEMBELIAN_AKTIF",
      activePoCount: 1,
      overduePoCount: 1,
    });
    expect(purchData.secondaryChart.kind).toBe("UTILISASI_KAPASITAS");
    expect(purchData.pendingApprovals).toBeNull();
    expect(purchData.inTransitTransfers).toBeNull();
    expect(purchData.upcomingPurchaseOrders).toMatchObject({
      totalCount: 1,
      overdueCount: 1,
    });
    expect(JSON.stringify(purchData)).not.toContain("2000000");
  });

  it("enforces beranda:view (403) and respects exact Asia/Jakarta WIB midnight boundary", async () => {
    const db = getDb();
    const defaultGudang = await resolveDefaultGudang(db);

    // 1. Custom role without beranda:view -> 403 Forbidden
    const [noBerandaRole] = await db
      .insert(roles)
      .values({
        slug: "no_beranda_test",
        name: "Tanpa Beranda",
        isSystem: false,
      })
      .returning();
    await db.insert(users).values({
      username: "no_beranda_user",
      email: "noberanda@dash.id",
      passwordHash: hashPassword("NoBeranda123!"),
      roleId: noBerandaRole.id,
      isActive: true,
    });
    const noBerandaCookie = await signInAs("no_beranda_user", "NoBeranda123!");
    const forbiddenRes = await getDashboard(
      new Request("http://localhost/api/dashboard", {
        headers: { cookie: noBerandaCookie },
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // 2. Exact WIB midnight boundary:
    // now = 2026-12-27T17:30:00Z => 2026-12-28 00:30 WIB
    // startOfJakartaDay = 2026-12-27T17:00:00Z (2026-12-28 00:00 WIB)
    const [item] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-WIB",
        namaBarang: "Barang Uji WIB",
        satuanId: satId,
        sisaStok: "15.00",
        stokMinimum: "5.00",
        isArchived: false,
      })
      .returning();

    await db.insert(mutasiStok).values([
      {
        gudangId: defaultGudang.id,
        barangId: item.id,
        type: "MASUK",
        quantityDelta: "10.00",
        resultingBalance: "10.00",
        note: "Sebelum tengah malam WIB (23:30 WIB)",
        dibuatOleh: adminId,
        createdAt: new Date("2026-12-27T16:30:00Z"),
      },
      {
        gudangId: defaultGudang.id,
        barangId: item.id,
        type: "MASUK",
        quantityDelta: "5.00",
        resultingBalance: "15.00",
        note: "Sesudah tengah malam WIB (00:10 WIB)",
        dibuatOleh: adminId,
        createdAt: new Date("2026-12-27T17:10:00Z"),
      },
    ]);

    const { getDashboardData } = await import("@/lib/dashboard");
    const snap = await getDashboardData(db, {
      now: new Date("2026-12-27T17:30:00Z"),
    });
    expect(snap.metrics.todayMasukCount).toBe(1);
    expect(snap.metrics.todayMasukTotal).toBe("5.00");
    // Trend buckets should place 10.00 on 2026-12-27 and 5.00 on 2026-12-28
    const dec27 = snap.stockTrend.points.find((p) => p.date === "2026-12-27");
    const dec28 = snap.stockTrend.points.find((p) => p.date === "2026-12-28");
    expect(dec27?.masukTotal).toBe("10.00");
    expect(dec28?.masukTotal).toBe("5.00");
  });
});
