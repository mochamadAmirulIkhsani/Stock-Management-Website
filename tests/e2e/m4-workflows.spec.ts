import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  kategori,
  pemasok,
  roles,
  satuan,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import {
  startTestDatabase,
  type TestDatabase,
} from "../helpers/pg-test-harness";

const PORT = 3122;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/setup/status`);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function loginAs(page: Page, identifier: string, password: string) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.fill("#identifier", identifier);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), {
    timeout: 15_000,
  });
}

async function logout(page: Page) {
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("sidebar-logout-btn").click();
  await expect(page).toHaveURL(`${BASE_URL}/login`);
}

test.describe("Milestone 4 E2E Workflows (PR -> Approval -> PO -> Partial INB -> RET -> Kinerja/Riwayat)", () => {
  let testDb: TestDatabase;
  let serverProc: ChildProcess;
  let uploadsDir: string;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);

    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stok-e2e-m4-"));

    const db = getDb();
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko M4 Release Gate",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "super_m4",
        email: "super-m4@e2e.id",
        namaLengkap: "Super Admin M4",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleMap.super_admin,
        isActive: true,
      },
      {
        username: "purchasing_m4",
        email: "purchasing-m4@e2e.id",
        namaLengkap: "Staf Pembelian M4",
        passwordHash: hashPassword("PurchSandi123!"),
        roleId: roleMap.purchasing_staff,
        isActive: true,
      },
      {
        username: "staf_m4",
        email: "staf-m4@e2e.id",
        namaLengkap: "Staf Gudang M4",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleMap.warehouse_staff,
        isActive: true,
      },
    ]);

    const [satPcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [katMinuman] = await db
      .insert(kategori)
      .values({ name: "Minuman" })
      .returning();

    await db.insert(barang).values({
      kodeSku: "M4-KOPI-01",
      namaBarang: "Kopi Robusta M4 500g",
      kategoriId: katMinuman.id,
      satuanId: satPcs.id,
      hargaBeliDefault: "20000.0000",
      sisaStok: "0.00",
      stokMinimum: "5.00",
      isArchived: false,
    });

    await db.insert(pemasok).values({
      kodePemasok: "SUP-M401",
      namaPemasok: "PT Pemasok M4 Prima",
      contactPerson: "Andi M4",
      phone: "0812-4444-5555",
      paymentTermsDays: 30,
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
          AUTH_SECRET: "e2e-m4-secret-key",
          NODE_ENV: "production",
        },
        stdio: "pipe",
      }
    );

    await waitForServer(BASE_URL);
  });

  test.afterAll(async () => {
    await closePool();
    delete process.env.DATABASE_URL;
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

  test("Desktop (1280px): Progressive Disclosure, Pengaturan, Quick Create, PR -> Approve -> PO -> Approve -> Partial INB -> RET -> Kinerja/Riwayat & Global Search", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    page.on("dialog", (dialog) => dialog.accept());

    // 1. Super Admin Progressive Disclosure & Pengaturan Pembelian / Inventaris
    await loginAs(page, "super_m4", "SuperSandi123!");
    const sidebar = page.getByTestId("desktop-sidebar");
    await expect(sidebar).toContainText("Pembelian");
    await expect(sidebar).toContainText("Persetujuan");
    await expect(sidebar).toContainText("Laporan & Analitik");
    await expect(sidebar).toContainText("Notifikasi");

    await sidebar.getByRole("button", { name: "Pembelian" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Permintaan Pembelian" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Pesanan Pembelian" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Retur Pembelian" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Riwayat Pembelian" })
    ).toBeVisible();

    await sidebar.getByRole("button", { name: "Pemasok" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Kinerja Pemasok" })
    ).toBeVisible();

    await sidebar.getByRole("button", { name: "Pengaturan" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Pembelian" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Cadangan & Pemulihan" })
    ).toBeVisible();

    // Verify Pengaturan Pembelian & Pengaturan Inventaris load cleanly
    await page.goto(`${BASE_URL}/pengaturan/pembelian`);
    await expect(
      page.getByRole("heading", { name: "Pengaturan Pembelian" })
    ).toBeVisible();
    await page.goto(`${BASE_URL}/pengaturan/inventaris`);
    await expect(
      page.getByRole("heading", { name: /Pengaturan Inventaris/i })
    ).toBeVisible();

    // Verify Quick Create has PR, PO, RET shortcuts for Super Admin
    await page.getByTestId("quick-create-trigger").click();
    await expect(
      page.getByTestId("quick-create-action-permintaan-pembelian")
    ).toBeVisible();
    await expect(
      page.getByTestId("quick-create-action-pesanan-pembelian")
    ).toBeVisible();
    await expect(
      page.getByTestId("quick-create-action-retur-pembelian")
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await logout(page);

    // 2. Staf Pembelian: Create & Submit PR via Quick Create
    await loginAs(page, "purchasing_m4", "PurchSandi123!");
    await page.getByTestId("quick-create-trigger").click();
    await page.getByTestId("quick-create-action-permintaan-pembelian").click();
    await expect(page).toHaveURL(`${BASE_URL}/pembelian/permintaan/buat`);

    const prSupplierSelect = page
      .locator("select")
      .filter({ hasText: "PT Pemasok M4 Prima" })
      .first();
    const prSupVal = await prSupplierSelect
      .locator("option", { hasText: "PT Pemasok M4 Prima" })
      .getAttribute("value");
    await prSupplierSelect.selectOption(prSupVal!);

    const prBarangSelect = page
      .locator("select")
      .filter({ hasText: "M4-KOPI-01" })
      .first();
    const prBarangVal = await prBarangSelect
      .locator("option", { hasText: "M4-KOPI-01" })
      .getAttribute("value");
    await prBarangSelect.selectOption(prBarangVal!);

    await page.getByPlaceholder("Jumlah").fill("10");
    await page.getByPlaceholder("Est. Harga (Rp)").fill("20000");
    await page.getByRole("button", { name: "Simpan & Ajukan" }).click();

    await expect(page).toHaveURL(/\/pembelian\/permintaan\/\d+$/);
    const prUrl = page.url();
    const prNumber = (
      await page.getByText(/^PR-/).first().innerText()
    ).trim();
    expect(prNumber).toMatch(/^PR-/);
    await expect(page.getByText("Menunggu Persetujuan").first()).toBeVisible();

    await logout(page);

    // 3. Super Admin: Approve PR at /persetujuan/menunggu
    await loginAs(page, "super_m4", "SuperSandi123!");
    await page.goto(`${BASE_URL}/persetujuan/menunggu`);
    await expect(page.getByText(prNumber).first()).toBeVisible();
    await page
      .locator("tr", { hasText: prNumber })
      .getByRole("button", { name: "Tinjau" })
      .click();
    await page.getByRole("button", { name: "Setujui", exact: true }).click();
    await page.getByRole("button", { name: "Konfirmasi Setujui" }).click();
    await expect(page.locator("tr", { hasText: prNumber })).toHaveCount(0);

    await logout(page);

    // 4. Staf Pembelian: Convert approved PR -> PO & Submit PO
    await loginAs(page, "purchasing_m4", "PurchSandi123!");
    await page.goto(prUrl);
    await expect(page.getByText("Disetujui").first()).toBeVisible();
    await page.getByRole("link", { name: "Konversi ke PO" }).click();
    await expect(page).toHaveURL(/\/pembelian\/pesanan\/buat/);

    const poSupSelect = page
      .locator("select")
      .filter({ hasText: "PT Pemasok M4 Prima" })
      .first();
    const poSupVal = await poSupSelect
      .locator("option", { hasText: "PT Pemasok M4 Prima" })
      .getAttribute("value");
    await poSupSelect.selectOption(poSupVal!);

    // Fill Estimasi Kedatangan
    const expectedDateInput = page
      .locator("label", { hasText: "Estimasi Kedatangan" })
      .locator('input[type="date"]');
    await expectedDateInput.fill("2026-12-31");

    await page
      .getByRole("button", { name: "Simpan & Ajukan / Terbitkan" })
      .click();

    await expect(page).toHaveURL(/\/pembelian\/pesanan\/\d+$/);
    const poNumber = (
      await page.getByText(/^PO-/).first().innerText()
    ).trim();
    expect(poNumber).toMatch(/^PO-/);
    await expect(page.getByText("Menunggu Persetujuan").first()).toBeVisible();

    await logout(page);

    // 5. Super Admin: Approve PO at /persetujuan/menunggu
    await loginAs(page, "super_m4", "SuperSandi123!");
    await page.goto(`${BASE_URL}/persetujuan/menunggu`);
    await expect(page.getByText(poNumber).first()).toBeVisible();
    await page
      .locator("tr", { hasText: poNumber })
      .getByRole("button", { name: "Tinjau" })
      .click();
    await page.getByRole("button", { name: "Setujui", exact: true }).click();
    await page.getByRole("button", { name: "Konfirmasi Setujui" }).click();
    await expect(page.locator("tr", { hasText: poNumber })).toHaveCount(0);

    // 6. PO-linked partial Barang Masuk (INB): receive 6 of 10 pcs
    await page.goto(`${BASE_URL}/barang-masuk/catat`);
    await page
      .getByRole("button", { name: "Dari Pesanan Pembelian" })
      .click();
    const poSelectInb = page
      .locator("select")
      .filter({ hasText: poNumber })
      .first();
    const poOptVal = await poSelectInb
      .locator("option", { hasText: poNumber })
      .getAttribute("value");
    await poSelectInb.selectOption(poOptVal!);

    // Change qty to 6 (partial)
    const qtyInput = page.locator('input[inputmode="decimal"]').first();
    await qtyInput.fill("6");

    await page.getByRole("button", { name: "Simpan sebagai Draft" }).click();
    await expect(page).toHaveURL(/\/barang-masuk\/\d+$/);
    const inbNumber = (
      await page.getByText(/^INB-/).first().innerText()
    ).trim();
    expect(inbNumber).toMatch(/^INB-/);

    await page.getByRole("button", { name: "Posting Sekarang" }).click();
    await expect(page.getByText("Terposting").first()).toBeVisible();

    // 7. Retur Pembelian (RET) via Quick Create referencing the posted INB (2 pcs)
    await page.getByTestId("quick-create-trigger").click();
    await page.getByTestId("quick-create-action-retur-pembelian").click();
    await expect(page).toHaveURL(`${BASE_URL}/pembelian/retur/buat`);

    await page.locator("#select-inb").selectOption({
      label: await page
        .locator("#select-inb option", { hasText: inbNumber })
        .innerText(),
    });
    await page.locator("#retur-reason").fill("Barang Rusak");
    const retQtyInput = page.locator('input[type="number"]').first();
    await retQtyInput.fill("2");
    await page.getByRole("button", { name: "Simpan & Posting Retur" }).click();

    await expect(page).toHaveURL(/\/pembelian\/retur\/\d+$/);
    const retNumber = (
      await page.getByText(/^RET-/).first().innerText()
    ).trim();
    expect(retNumber).toMatch(/^RET-/);
    await expect(page.getByText("Terposting").first()).toBeVisible();

    // 8. Kinerja Pemasok & Riwayat Pembelian
    await page.goto(`${BASE_URL}/pemasok/kinerja`);
    await expect(
      page.getByRole("heading", { name: "Kinerja Pemasok" })
    ).toBeVisible();
    await expect(
      page.locator("tbody").getByText("PT Pemasok M4 Prima").first()
    ).toBeVisible();

    await page.goto(`${BASE_URL}/pembelian/riwayat`);
    await expect(
      page.getByRole("heading", { name: "Riwayat Pembelian" })
    ).toBeVisible();
    await expect(page.getByText(poNumber).first()).toBeVisible();
    await expect(page.getByText(retNumber).first()).toBeVisible();

    // 9. Global Search (Ctrl+K) finds PR, PO, and RET by Nomor Dokumen and Pemasok
    await page.keyboard.press("Control+k");
    const searchModal = page.getByTestId("global-search-modal");
    await expect(searchModal).toBeVisible();

    await page.getByTestId("global-search-input").fill(prNumber);
    await expect(
      page.getByTestId("search-group-permintaan_pembelian")
    ).toContainText(prNumber);

    await page.getByTestId("global-search-input").fill(poNumber);
    await expect(
      page.getByTestId("search-group-pesanan_pembelian")
    ).toContainText(poNumber);

    await page.getByTestId("global-search-input").fill(retNumber);
    await expect(
      page.getByTestId("search-group-retur_pembelian")
    ).toContainText(retNumber);

    await page.getByTestId("global-search-input").fill("PT Pemasok M4 Prima");
    await expect(
      page.getByTestId("search-group-pesanan_pembelian")
    ).toContainText(poNumber);
    await expect(
      page.getByTestId("search-group-retur_pembelian")
    ).toContainText(retNumber);
    await page.keyboard.press("Escape");

    // 10. RBAC check for Staf Gudang (no PR/PO/RET in Quick Create; 403 on /pembelian/pesanan)
    await logout(page);
    await loginAs(page, "staf_m4", "StafSandi123!");
    await page.getByTestId("quick-create-trigger").click();
    await expect(
      page.getByTestId("quick-create-action-permintaan-pembelian")
    ).toHaveCount(0);
    await expect(
      page.getByTestId("quick-create-action-pesanan-pembelian")
    ).toHaveCount(0);
    await expect(
      page.getByTestId("quick-create-action-retur-pembelian")
    ).toHaveCount(0);

    const poForbiddenRes = await page.goto(`${BASE_URL}/pembelian/pesanan`);
    expect(poForbiddenRes?.status()).toBe(403);
  });

  test("Mobile (390px): M4 drawer navigation, Persetujuan, Pembelian, Kinerja Pemasok without horizontal overflow", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "super_m4", "SuperSandi123!");

    // Open drawer and verify Utama (Pembelian) & Manajemen (Persetujuan) tabs
    await page.getByTestId("mobile-drawer-open-btn").click();
    const drawer = page.getByTestId("mobile-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("Pembelian");
    await drawer.getByTestId("mobile-drawer-tab-manajemen").click();
    await expect(drawer).toContainText("Persetujuan");

    for (const route of [
      "/pembelian/permintaan",
      "/pembelian/pesanan",
      "/pembelian/retur",
      "/pembelian/riwayat",
      "/pemasok/kinerja",
      "/persetujuan/riwayat",
      "/pengaturan/pembelian",
    ]) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(() => {
        return (
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
        );
      });
      expect(
        overflow,
        `Unexpected horizontal overflow on mobile route ${route}`
      ).toBeLessThanOrEqual(2);
    }
  });
});
