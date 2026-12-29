import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { runMigrations } from "../../src/db/migrate";
import {
  barang,
  kategori,
  pelanggan,
  pemasok,
  roles,
  satuan,
  storeSettings,
  users,
} from "../../src/db/schema";
import { hashPassword } from "../../src/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3121;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url: string, timeoutMs = 40_000): Promise<void> {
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

async function loginAs(page: Page, identifier: string, password: string) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel("Username atau Email").fill(identifier);
  await page.getByLabel("Kata Sandi").fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/`);
}

test.describe("Milestone 3 End-to-End Workflows (Desktop 1280px, Mobile 390px, RBAC)", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;
  let postedInbNumber = "";
  let voidedInbNumber = "";
  let postedOutNumber = "";
  let voidedOutNumber = "";

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "stock-e2e-m3-workflows-uploads-")
    );

    const db = drizzle(testDb.pool);
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko M3 Release Gate",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "super_m3",
        email: "super-m3@e2e.id",
        namaLengkap: "Super Admin M3",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleMap.super_admin,
        isActive: true,
      },
      {
        username: "viewer_m3",
        email: "viewer-m3@e2e.id",
        namaLengkap: "Pemantau M3",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleMap.viewer,
        isActive: true,
      },
    ]);

    const [satPcs] = await db
      .insert(satuan)
      .values([{ name: "pcs" }])
      .returning();
    const [katMinuman] = await db
      .insert(kategori)
      .values([{ name: "Minuman" }])
      .returning();

    await db.insert(barang).values([
      {
        kodeSku: "M3-KOPI-01",
        barcode: "8993000111222",
        namaBarang: "Kopi M3 Arabika",
        kategoriId: katMinuman.id,
        satuanId: satPcs.id,
        hargaBeliDefault: "15000.00",
        hargaJualDefault: "25000.00",
        sisaStok: "0.00",
        stokMinimum: "5.00",
        isArchived: false,
      },
    ]);

    await db.insert(pemasok).values({
      kodePemasok: "SUP-M301",
      namaPemasok: "PT Pemasok M3 Prima",
      contactPerson: "Andi M3",
      phone: "0812-3000-4000",
    });

    await db.insert(pelanggan).values({
      kodePelanggan: "CUS-M301",
      namaPelanggan: "CV Pelanggan M3 Sejahtera",
      tipePelanggan: "GROSIR",
      contactPerson: "Sari M3",
      phone: "0813-5000-6000",
    });

    const nextBin = path.resolve(
      process.cwd(),
      "node_modules",
      "next",
      "dist",
      "bin",
      "next"
    );
    serverProc = spawn(
      process.execPath,
      [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: testDb.connectionString,
          UPLOADS_DIR: uploadsDir,
          AUTH_SECRET: "e2e-m3-workflows-secret",
          NODE_ENV: "production",
        },
        stdio: "pipe",
      }
    );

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

  test.describe.configure({ mode: "serial" });

  test("Desktop (1280px) Super Admin: Progressive Disclosure M3, INB/OUT create->post->VOID, Riwayat Pelanggan, Valuasi & Revaluasi Biaya, Quick Create, and Global Search", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    page.on("dialog", (dialog) => dialog.accept());
    await loginAs(page, "super_m3", "SuperSandi123!");

    // 1. Progressive Disclosure M3 sidebar verification
    const sidebar = page.locator("aside").first();
    await expect(sidebar).toContainText("Barang Masuk");
    await expect(sidebar).toContainText("Barang Keluar");
    await expect(sidebar).toContainText("Inventaris");

    // Expand Barang Masuk -> 3 submenus
    await sidebar.getByRole("button", { name: "Barang Masuk" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Semua Barang Masuk" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Catat Barang Masuk" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Riwayat Penerimaan" })
    ).toBeVisible();

    // Expand Barang Keluar -> 3 submenus
    await sidebar.getByRole("button", { name: "Barang Keluar" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Semua Barang Keluar" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Catat Barang Keluar" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Riwayat Pengeluaran" })
    ).toBeVisible();

    // Expand Inventaris -> Valuasi Stok visible
    await sidebar.getByRole("button", { name: "Inventaris" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Valuasi Stok" })
    ).toBeVisible();

    // M4 active; M5 modules remain hidden
    await expect(sidebar).toContainText("Pembelian");
    await expect(sidebar).toContainText("Persetujuan");
    await expect(sidebar).not.toContainText("Laporan & Analitik");
    await expect(sidebar).not.toContainText("Notifikasi");

    // 2. Quick Create -> Barang Masuk navigates directly to /barang-masuk/catat
    await page.getByTestId("quick-create-trigger").click();
    await page.getByTestId("quick-create-action-barang-masuk").click();
    await expect(page).toHaveURL(`${BASE_URL}/barang-masuk/catat`);

    // 3. Create INB #1 as Draft -> Post (20 pcs @ Rp 15.000)
    const inbPemasokSelect = page
      .locator("select")
      .filter({ hasText: "PT Pemasok M3 Prima" })
      .first();
    const pemasokVal = await inbPemasokSelect
      .locator("option", { hasText: "PT Pemasok M3 Prima" })
      .getAttribute("value");
    await inbPemasokSelect.selectOption(pemasokVal!);

    const inbBarangSelect = page
      .locator("select")
      .filter({ hasText: "M3-KOPI-01" })
      .first();
    const barangVal = await inbBarangSelect
      .locator("option", { hasText: "M3-KOPI-01" })
      .getAttribute("value");
    await inbBarangSelect.selectOption(barangVal!);

    const inbDecimalInputs = page.locator('input[inputmode="decimal"]');
    await inbDecimalInputs.nth(0).fill("20");
    await inbDecimalInputs.nth(1).fill("15000");

    await page.getByRole("button", { name: "Simpan sebagai Draft" }).click();
    await expect(page).toHaveURL(/\/barang-masuk\/\d+$/);
    postedInbNumber = (await page.locator("h1").innerText()).trim();
    expect(postedInbNumber).toMatch(/^INB-/);
    await expect(page.getByText("Draft").first()).toBeVisible();

    await page.getByRole("button", { name: "Posting Sekarang" }).click();
    await expect(page.getByText("Terposting").first()).toBeVisible();

    // 4. Create INB #2 (5 pcs @ Rp 18.000) -> Simpan & Langsung Posting -> VOID
    await page.goto(`${BASE_URL}/barang-masuk/catat`);
    const inb2BarangSelect = page
      .locator("select")
      .filter({ hasText: "M3-KOPI-01" })
      .first();
    await inb2BarangSelect.selectOption(barangVal!);
    const inb2DecimalInputs = page.locator('input[inputmode="decimal"]');
    await inb2DecimalInputs.nth(0).fill("5");
    await inb2DecimalInputs.nth(1).fill("18000");
    await page
      .getByRole("button", { name: "Simpan & Langsung Posting" })
      .click();
    await expect(page).toHaveURL(/\/barang-masuk\/\d+$/);
    voidedInbNumber = (await page.locator("h1").innerText()).trim();
    expect(voidedInbNumber).toMatch(/^INB-/);
    await expect(page.getByText("Terposting").first()).toBeVisible();

    await page.getByRole("button", { name: "VOID Dokumen" }).click();
    await page
      .getByPlaceholder("Tuliskan alasan VOID secara jelas...")
      .fill("Salah input penerimaan E2E");
    await page.getByRole("button", { name: "Konfirmasi VOID" }).click();
    await expect(page.getByText("Di-VOID").first()).toBeVisible();

    // 5. Quick Create -> Barang Keluar navigates directly to /barang-keluar/catat
    await page.getByTestId("quick-create-trigger").click();
    await page.getByTestId("quick-create-action-barang-keluar").click();
    await expect(page).toHaveURL(`${BASE_URL}/barang-keluar/catat`);

    // 6. Create OUT #1 (PENJUALAN with Pelanggan, 6 pcs @ Rp 25.000) as Draft -> Post
    const outPelangganSelect = page
      .locator("select")
      .filter({ hasText: "CV Pelanggan M3 Sejahtera" })
      .first();
    const pelangganVal = await outPelangganSelect
      .locator("option", { hasText: "CV Pelanggan M3 Sejahtera" })
      .getAttribute("value");
    await outPelangganSelect.selectOption(pelangganVal!);

    const outBarangSelect = page
      .locator("tbody select")
      .filter({ hasText: "M3-KOPI-01" })
      .first();
    const outBarangVal = await outBarangSelect
      .locator("option", { hasText: "M3-KOPI-01" })
      .getAttribute("value");
    await outBarangSelect.selectOption(outBarangVal!);

    const outNumberInputs = page.locator('tbody input[type="number"]');
    await outNumberInputs.nth(0).fill("6");
    await outNumberInputs.nth(1).fill("25000");

    await page.getByRole("button", { name: "Simpan sebagai Draft" }).click();
    await expect(page).toHaveURL(/\/barang-keluar\/\d+$/);
    postedOutNumber = (await page.locator("h1").innerText()).trim();
    expect(postedOutNumber).toMatch(/^OUT-/);
    await expect(page.getByText("Draft").first()).toBeVisible();

    await page.getByRole("button", { name: "Posting Dokumen" }).click();
    await expect(page.getByText("Terposting").first()).toBeVisible();

    // 7. Create OUT #2 (2 pcs) -> Simpan & Langsung Posting -> VOID
    await page.goto(`${BASE_URL}/barang-keluar/catat`);
    const out2PelangganSelect = page
      .locator("select")
      .filter({ hasText: "CV Pelanggan M3 Sejahtera" })
      .first();
    await out2PelangganSelect.selectOption(pelangganVal!);
    const out2BarangSelect = page
      .locator("tbody select")
      .filter({ hasText: "M3-KOPI-01" })
      .first();
    await out2BarangSelect.selectOption(outBarangVal!);
    const out2NumberInputs = page.locator('tbody input[type="number"]');
    await out2NumberInputs.nth(0).fill("2");
    await out2NumberInputs.nth(1).fill("25000");
    await page
      .getByRole("button", { name: "Simpan & Langsung Posting" })
      .click();
    await expect(page).toHaveURL(/\/barang-keluar\/\d+$/);
    voidedOutNumber = (await page.locator("h1").innerText()).trim();
    expect(voidedOutNumber).toMatch(/^OUT-/);
    await expect(page.getByText("Terposting").first()).toBeVisible();

    await page.getByRole("button", { name: "VOID Dokumen" }).click();
    await page.locator("#void-note").fill("Pembatalan pengiriman E2E");
    await page.getByRole("button", { name: "Konfirmasi VOID" }).click();
    await expect(page.getByText("Di-VOID").first()).toBeVisible();

    // 8. Riwayat Pelanggan panel on /pelanggan (shows posted OUT #1, excludes VOIDed OUT #2)
    await page.goto(`${BASE_URL}/pelanggan`);
    await expect(page.getByText("CV Pelanggan M3 Sejahtera")).toBeVisible();
    await page.getByRole("button", { name: "Riwayat", exact: true }).first().click();
    await expect(
      page.getByText("Riwayat Pelanggan — CV Pelanggan M3 Sejahtera")
    ).toBeVisible();
    await expect(page.getByText(postedOutNumber)).toBeVisible();
    await expect(page.getByText(voidedOutNumber)).toHaveCount(0);

    // 9. Valuasi Stok + Revaluasi Biaya modal (/inventaris/valuasi)
    await page.goto(`${BASE_URL}/inventaris/valuasi`);
    await expect(
      page.getByRole("heading", { name: "Valuasi Stok" })
    ).toBeVisible();
    await expect(page.getByText("M3-KOPI-01")).toBeVisible();

    // Switch to per-gudang mode or expand row to click Revaluasi Biaya
    const revalBtn = page.getByRole("button", { name: "Revaluasi Biaya" }).first();
    if (!(await revalBtn.isVisible())) {
      // Expand global row breakdown if in global mode
      await page.getByText("M3-KOPI-01").first().click();
    }
    await page.getByRole("button", { name: "Revaluasi Biaya" }).first().click();
    await page
      .getByPlaceholder("Contoh: 15000 atau 12500.5000")
      .fill("16500");
    await page
      .getByPlaceholder("Contoh: Penetapan biaya awal stok pasca migrasi v1")
      .fill("Penyesuaian biaya revaluasi E2E");
    await page.getByRole("button", { name: "Simpan Revaluasi Biaya" }).click();
    await expect(page.getByText(/berhasil disimpan/i)).toBeVisible();

    // 10. Global Search (Ctrl+K) finds both INB & OUT documents and navigates to detail
    await page.keyboard.press("Control+k");
    await expect(page.getByTestId("global-search-modal")).toBeVisible();

    await page.getByTestId("global-search-input").fill(postedInbNumber);
    await expect(page.getByTestId("search-group-barang_masuk")).toContainText(
      postedInbNumber
    );

    await page.getByTestId("global-search-input").fill(postedOutNumber);
    await expect(page.getByTestId("search-group-barang_keluar")).toContainText(
      postedOutNumber
    );
    await page
      .getByTestId("search-group-barang_keluar")
      .locator("button")
      .last()
      .click();
    await expect(page).toHaveURL(/\/barang-keluar\/\d+$/);
    await expect(page.locator("h1")).toContainText(postedOutNumber);
  });

  test("RBAC Pemantau: can view Valuasi Stok read-only, cannot see or invoke Revaluasi Biaya, and Global Search omits INB/OUT", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, "viewer_m3", "ViewerSandi123!");

    // Pemantau CAN view /inventaris/valuasi
    const valRes = await page.goto(`${BASE_URL}/inventaris/valuasi`);
    expect(valRes?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Valuasi Stok" })
    ).toBeVisible();
    await expect(page.getByText("M3-KOPI-01")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Revaluasi Biaya" })
    ).toHaveCount(0);

    // Direct API attempt to invoke Revaluasi Biaya is rejected with 403
    const revalStatus = await page.evaluate(async () => {
      const res = await fetch("/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          gudangId: 1,
          barangId: 1,
          newUnitCost: "9999",
          note: "Unauthorized attempt",
        }),
      });
      return res.status;
    });
    expect(revalStatus).toBe(403);

    // Global Search omits INB & OUT for Pemantau
    await page.keyboard.press("Control+k");
    await page.getByTestId("global-search-input").fill(postedInbNumber);
    await expect(page.getByTestId("search-group-barang_masuk")).toHaveCount(0);
    await page.getByTestId("global-search-input").fill(postedOutNumber);
    await expect(page.getByTestId("search-group-barang_keluar")).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("Mobile (390px): Super Admin bottom bar (+ Masuk / - Keluar), M3 pages, and Global Search", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "super_m3", "SuperSandi123!");

    const bottomNav = page.getByRole("navigation", {
      name: "Navigasi bawah mobile",
    });
    await expect(bottomNav).toBeVisible();

    // + Masuk routes directly to /barang-masuk/catat
    await bottomNav.getByRole("link", { name: "+ Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/barang-masuk/catat`);

    // - Keluar routes directly to /barang-keluar/catat
    await bottomNav.getByRole("link", { name: "- Keluar" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/barang-keluar/catat`);

    // Mobile Global Search finds INB document
    await page.getByTestId("global-search-trigger").click();
    await expect(page.getByTestId("global-search-modal")).toBeVisible();
    await page.getByTestId("global-search-input").fill(postedInbNumber);
    await expect(page.getByTestId("search-group-barang_masuk")).toContainText(
      postedInbNumber
    );
    await page.keyboard.press("Escape");

    // Verify M3 operational routes load cleanly at 390px
    for (const routePath of [
      "/barang-masuk",
      "/barang-masuk/riwayat",
      "/barang-keluar",
      "/barang-keluar/riwayat",
      "/inventaris/valuasi",
    ]) {
      const res = await page.goto(`${BASE_URL}${routePath}`);
      expect(res?.status()).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
    }
  });
});
