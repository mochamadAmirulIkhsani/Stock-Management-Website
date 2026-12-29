import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { barang, mutasiStok, satuan, storeSettings, users } from "@/db/schema";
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
      "TRUNCATE TABLE mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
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
});
