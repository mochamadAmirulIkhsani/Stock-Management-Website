import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { runMigrations } from "../../src/db/migrate";
import { barang, gudang, mutasiStok, roles, satuan, storeSettings, users } from "../../src/db/schema";
import { hashPassword } from "../../src/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3102;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url: string, timeoutMs = 30_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/setup/status`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Next.js server did not become ready within ${timeoutMs}ms`);
}

test.describe("Dashboard, Mobile Nav & Barcode SKU E2E", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-e2e-dash-uploads-"));

    const db = drizzle(testDb.pool);
    const allRoles = await db.select({ id: roles.id, slug: roles.slug }).from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));
    await db.insert(storeSettings).values({
      businessName: "Toko Dashboard E2E",
      setupCompletedAt: new Date(),
    });
    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_dash_e2e",
          email: "admin-dash@e2e.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleMap.super_admin,
          isActive: true,
        },
        {
          username: "staf_dash_e2e",
          email: "staf-dash@e2e.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleMap.warehouse_staff,
          isActive: true,
        },
      ])
      .returning();
    const stafId = insertedUsers[1].id;

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [bAman, bMenipis, bHabis] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "8991002003001",
          namaBarang: "Kopi Arabika 250g",
          satuanId: sat.id,
          sisaStok: "20.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "8991002003002",
          namaBarang: "Gula Aren 500g",
          satuanId: sat.id,
          sisaStok: "3.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "8991002003003",
          namaBarang: "Susu UHT 1L",
          satuanId: sat.id,
          sisaStok: "0.00",
          stokMinimum: "4.00",
          isArchived: false,
        },
      ])
      .returning();

    const [defaultGudang] = await db.select({ id: gudang.id }).from(gudang).limit(1);
    await db.insert(mutasiStok).values([
      {
        gudangId: defaultGudang.id,
        barangId: bAman.id,
        type: "MASUK",
        quantityDelta: "20.00",
        resultingBalance: "20.00",
        note: "Stok awal kopi",
        dibuatOleh: stafId,
      },
      {
        gudangId: defaultGudang.id,
        barangId: bMenipis.id,
        type: "KELUAR",
        quantityDelta: "-2.00",
        resultingBalance: "3.00",
        note: "Penjualan gula",
        dibuatOleh: stafId,
      },
      {
        gudangId: defaultGudang.id,
        barangId: bHabis.id,
        type: "KELUAR",
        quantityDelta: "-4.00",
        resultingBalance: "0.00",
        note: "Stok susu habis",
        dibuatOleh: stafId,
      },
    ]);

    const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: testDb.connectionString,
        UPLOADS_DIR: uploadsDir,
        AUTH_SECRET: "e2e-dash-auth-secret",
        NODE_ENV: "production",
      },
      stdio: "pipe",
    });

    await waitForServer(BASE_URL);
  });

  test.afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
    }
    if (uploadsDir && fs.existsSync(uploadsDir)) {
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
    if (testDb) {
      await testDb.cleanup();
    }
  });

  test("displays desktop dashboard metrics & priority lists, mobile bottom/drawer nav, and barcode SKU entry into MASUK", async ({
    page,
  }) => {
    // Sign in as Staf on desktop
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel("Username atau Email").fill("staf_dash_e2e");
    await page.getByLabel("Kata Sandi").fill("StafSandi123!");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/`);

    // 1. Desktop dashboard shows 4 metric cards, quick actions, low/out-of-stock list, and latest mutasi
    await expect(page.getByTestId("metric-total-barang")).toContainText("3");
    await expect(page.getByTestId("metric-stok-menipis")).toContainText("1");
    await expect(page.getByTestId("metric-stok-habis")).toContainText("1");
    await expect(page.getByTestId("metric-mutasi-hari-ini")).toContainText("1x (20.00)");
    await expect(page.getByTestId("metric-mutasi-hari-ini")).toContainText("2x (6.00)");

    await expect(page.getByRole("link", { name: "+ Barang Masuk" })).toBeVisible();
    await expect(page.getByRole("link", { name: "- Barang Keluar" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Barang Stok Menipis & Habis" })).toBeVisible();
    await expect(page.getByText("Susu UHT 1L").first()).toBeVisible();
    await expect(page.getByText("Gula Aren 500g").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "10 Mutasi Stok Terbaru" })).toBeVisible();

    // 2. Switch to mobile viewport and verify bottom & drawer navigation
    await page.setViewportSize({ width: 390, height: 844 });
    const bottomNav = page.getByRole("navigation", { name: "Navigasi bawah mobile" });
    await expect(bottomNav).toBeVisible();

    // Open mobile drawer
    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu navigasi mobile" });
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("button", { name: "Barang", exact: true })
    ).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Kategori" })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Tutup menu navigasi" }).click();
    await expect(drawer).toBeHidden();

    // 3. Navigate to + Masuk via mobile bottom nav (M3 Catat Barang Masuk), then test legacy Mutasi Stok barcode SKU entry
    await bottomNav.getByRole("link", { name: "+ Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/barang-masuk/catat`);

    await page.goto(`${BASE_URL}/inventaris/mutasi?type=MASUK`);
    await expect(page).toHaveURL(`${BASE_URL}/inventaris/mutasi?type=MASUK`);

    const skuInput = page.getByLabel("Scan / Input Kode SKU");
    await skuInput.fill("8991002003003");
    await skuInput.press("Enter");

    await expect(page.getByRole("status")).toContainText("Susu UHT 1L");
    await expect(page.getByLabel("Jumlah (pcs)")).toBeFocused();
    await page.getByLabel("Jumlah (pcs)").fill("10");
    await page.getByRole("button", { name: "Simpan Barang Masuk" }).click();

    await expect(page.getByRole("status")).toContainText("Sisa stok terbaru: 10.00 pcs");

    // 4. Verify camera scanner modal opens and supports manual fallback
    await page.getByRole("button", { name: "Scan Kamera" }).click();
    const scannerModal = page.getByRole("dialog", { name: "Pemindai Barcode Kamera" });
    await expect(scannerModal).toBeVisible();
    await scannerModal.getByRole("button", { name: "Tutup" }).click();
    await expect(scannerModal).toBeHidden();

    // 5. Return to dashboard and verify out-of-stock count dropped from 1 to 0
    await bottomNav.getByRole("link", { name: "Beranda" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/`);
    await expect(page.getByTestId("metric-stok-habis")).toContainText("0");
  });
});
