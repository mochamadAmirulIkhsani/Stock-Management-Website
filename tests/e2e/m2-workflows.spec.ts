import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { runMigrations } from "../../src/db/migrate";
import {
  kategori,
  roles,
  satuan,
  storeSettings,
  users,
} from "../../src/db/schema";
import { hashPassword } from "../../src/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3120;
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

test.describe("Milestone 2 End-to-End Workflows (Desktop 1280px, Mobile 390px, RBAC)", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;
  let createdAdjNumber = "";
  let createdTrfNumber = "";
  let createdOpnNumber = "";

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "stock-e2e-m2-workflows-uploads-")
    );

    const db = drizzle(testDb.pool);
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko M2 Release Gate",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "super_m2",
        email: "super-m2@e2e.id",
        namaLengkap: "Super Admin M2",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleMap.super_admin,
        isActive: true,
      },
      {
        username: "staf_m2",
        email: "staf-m2@e2e.id",
        namaLengkap: "Staf Gudang M2",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleMap.warehouse_staff,
        isActive: true,
      },
      {
        username: "viewer_m2",
        email: "viewer-m2@e2e.id",
        namaLengkap: "Pemantau M2",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleMap.viewer,
        isActive: true,
      },
    ]);

    await db.insert(satuan).values([{ name: "pcs" }, { name: "dus" }]);
    await db.insert(kategori).values([{ name: "Minuman" }, { name: "Sembako" }]);

    // M2 direct ADJ/OPN workflow test disables M4 default approval gates
    await testDb.pool.query(
      `UPDATE system_settings
       SET value = '{"requireAdjApproval":false,"requireOpnameApproval":false,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb
       WHERE key = 'inventaris'`
    );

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
          AUTH_SECRET: "e2e-m2-workflows-secret",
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

  test("Desktop (1280px) Super Admin: Progressive Disclosure, Master Data, Gudang, Settings, ADJ/TRF/OPN, Quick Create, and Global Search", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    page.on("dialog", (dialog) => dialog.accept());
    await loginAs(page, "super_m2", "SuperSandi123!");

    // 1. Progressive Disclosure check on sidebar
    const sidebar = page.locator("aside").first();
    await expect(sidebar).toContainText("Pemasok");
    await expect(sidebar).toContainText("Pelanggan");
    await expect(sidebar).toContainText("Gudang");
    // All 16 modules (M1-M5) active
    await expect(sidebar).toContainText("Pembelian");
    await expect(sidebar).toContainText("Persetujuan");
    await expect(sidebar).toContainText("Laporan & Analitik");
    await expect(sidebar).toContainText("Notifikasi");

    // 2. Master Merek (/barang/merek)
    await page.goto(`${BASE_URL}/barang/merek`);
    await expect(
      page.getByRole("heading", { name: "Master Merek" })
    ).toBeVisible();
    await page
      .getByPlaceholder("Contoh: Indofood, Unilever, Wings")
      .fill("Merek E2E Prima");
    await page.getByRole("button", { name: /Tambah Merek/i }).click();
    await expect(page.getByText("Merek E2E Prima")).toBeVisible();

    // 3. Expanded Barang via Quick Create inline modal (with barcode & Merek)
    await page.getByTestId("quick-create-trigger").click();
    await page.getByTestId("quick-create-action-tambah-barang").click();
    const barangModal = page.getByTestId("quick-create-barang-modal");
    await expect(barangModal).toBeVisible();
    await barangModal.locator("#qc-barang-sku").fill("M2-SKU-01");
    await barangModal.locator("#qc-barang-barcode").fill("8990001112223");
    await barangModal.locator("#qc-barang-nama").fill("Kopi M2 Spesial");
    await barangModal
      .locator("#qc-barang-merek")
      .selectOption({ label: "Merek E2E Prima" });
    await barangModal.getByRole("button", { name: "Simpan Barang" }).click();
    await expect(barangModal).toBeHidden();
    await expect(page.getByTestId("quick-create-toast")).toContainText(
      "M2-SKU-01"
    );

    // 4. Pemasok (/pemasok)
    await page.goto(`${BASE_URL}/pemasok`);
    await page.getByRole("button", { name: /\+ Tambah Pemasok/i }).click();
    const pemasokDialog = page.getByRole("dialog", { name: "Tambah Pemasok" });
    await pemasokDialog
      .getByPlaceholder("Contoh: PT Sumber Makmur")
      .fill("PT Pemasok E2E Nusantara");
    await pemasokDialog.getByRole("button", { name: "Simpan" }).click();
    await expect(pemasokDialog).toBeHidden();
    await expect(page.getByText("PT Pemasok E2E Nusantara")).toBeVisible();
    await expect(page.getByText("SUP-0001")).toBeVisible();

    // 5. Pelanggan (/pelanggan)
    await page.goto(`${BASE_URL}/pelanggan`);
    await page.getByRole("button", { name: /\+ Tambah Pelanggan/i }).click();
    const pelangganDialog = page.getByRole("dialog", {
      name: "Tambah Pelanggan",
    });
    await pelangganDialog
      .getByPlaceholder("Contoh: Toko Sinar Terang")
      .fill("CV Pelanggan E2E Jaya");
    await pelangganDialog.getByRole("button", { name: "Simpan" }).click();
    await expect(pelangganDialog).toBeHidden();
    await expect(page.getByText("CV Pelanggan E2E Jaya")).toBeVisible();
    await expect(page.getByText("CUS-0001")).toBeVisible();

    // 6. Gudang (/gudang), Zona & Lokasi (/gudang/zona-lokasi), Kapasitas (/gudang/kapasitas)
    await page.goto(`${BASE_URL}/gudang`);
    await expect(page.getByText("GDG-UTAMA")).toBeVisible();
    await page.getByRole("button", { name: /\+ Tambah Gudang/i }).click();
    await page.getByPlaceholder("GDG-TIMUR").fill("GDG-E2E");
    await page.getByPlaceholder("Gudang Timur").fill("Gudang Cabang E2E");
    await page.getByPlaceholder("Contoh: 5000", { exact: true }).fill("100");
    await page.getByPlaceholder("Contoh: 50", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect(page.getByText("Gudang Cabang E2E", { exact: true }).first()).toBeVisible();

    await page.goto(`${BASE_URL}/gudang/zona-lokasi`);
    await expect(
      page.getByRole("heading", { name: /Zona Gudang & Lokasi Gudang/i })
    ).toBeVisible();

    await page.goto(`${BASE_URL}/gudang/kapasitas`);
    await expect(
      page.getByRole("heading", { name: /Kapasitas Gudang/i })
    ).toBeVisible();
    await expect(page.getByText("Gudang Cabang E2E", { exact: true }).first()).toBeVisible();

    // 7. Pengaturan -> Penomoran Dokumen / Gudang / Inventaris
    await page.goto(`${BASE_URL}/pengaturan/penomoran-dokumen`);
    await expect(
      page.getByRole("heading", { name: "Penomoran Dokumen" })
    ).toBeVisible();
    await page.goto(`${BASE_URL}/pengaturan/gudang`);
    await expect(
      page.getByRole("heading", { name: "Pengaturan Gudang" })
    ).toBeVisible();
    await page.goto(`${BASE_URL}/pengaturan/inventaris`);
    await expect(
      page.getByRole("heading", { name: /Pengaturan Inventaris/i })
    ).toBeVisible();

    // 8. Penyesuaian Stok (ADJ): create draft (+25 on M2-SKU-01 in Gudang Utama) and Post
    await page.goto(`${BASE_URL}/inventaris/penyesuaian`);
    await page
      .getByRole("button", { name: /\+ Buat Penyesuaian Stok/i })
      .click();
    await page
      .locator("textarea")
      .first()
      .fill("Penyesuaian awal stok E2E M2");
    const adjBarangSelect = page
      .locator("form select")
      .filter({ hasText: "M2-SKU-01" })
      .first();
    const adjBarangVal = await adjBarangSelect
      .locator("option", { hasText: "M2-SKU-01" })
      .getAttribute("value");
    await adjBarangSelect.selectOption(adjBarangVal!);
    await page.getByPlaceholder("Delta (cth: +5 atau -2)").fill("25");
    await page.getByRole("button", { name: "Simpan sebagai Draft" }).click();

    await expect(page).toHaveURL(/\/inventaris\/penyesuaian\/\d+$/);
    createdAdjNumber = (await page.locator("h1").innerText()).trim();
    expect(createdAdjNumber).toMatch(/^ADJ-/);
    await page.getByRole("button", { name: "Ajukan / Posting" }).click();
    await expect(page.getByText("Selesai").first()).toBeVisible();

    // 9. Transfer Stok (TRF) via Quick Create: 2-step Dispatch -> Receive (10 pcs)
    await page.getByTestId("quick-create-trigger").click();
    await page.getByTestId("quick-create-action-transfer-stok").click();
    await expect(page).toHaveURL(`${BASE_URL}/inventaris/transfer/buat`);

    const trfBarangSelect = page
      .locator("select")
      .filter({ hasText: "M2-SKU-01" })
      .first();
    const trfBarangVal = await trfBarangSelect
      .locator("option", { hasText: "M2-SKU-01" })
      .getAttribute("value");
    await trfBarangSelect.selectOption(trfBarangVal!);
    await page.locator('input[type="number"]').first().fill("10");
    await page
      .getByRole("button", { name: /Simpan & Kirim \(Dalam Perjalanan\)/i })
      .click();

    await expect(page).toHaveURL(/\/inventaris\/transfer\/\d+$/);
    createdTrfNumber = (
      await page.getByText(/^TRF-/).first().innerText()
    ).trim();
    expect(createdTrfNumber).toMatch(/^TRF-/);
    await expect(page.getByText("Dalam Perjalanan").first()).toBeVisible();

    await page.getByRole("button", { name: "Terima Penuh" }).click();
    await expect(page.getByText("Diterima").first()).toBeVisible();

    // 10. Stok Opname (OPN): Create Draft on Gudang Cabang E2E, count 12 (+2), Finalize
    await page.goto(`${BASE_URL}/inventaris/opname`);
    await page.getByRole("button", { name: "Buat Sesi Stok Opname" }).click();
    const opnameGudangSelect = page
      .locator("form select")
      .filter({ hasText: "Gudang Cabang E2E" })
      .first();
    const e2eGudangValue = await opnameGudangSelect
      .locator("option", { hasText: "Gudang Cabang E2E" })
      .getAttribute("value");
    await opnameGudangSelect.selectOption(e2eGudangValue!);
    await page.getByRole("button", { name: "Buat Draf Opname" }).click();

    await expect(page).toHaveURL(/\/inventaris\/opname\/\d+$/);
    createdOpnNumber = (await page.locator("h1").innerText()).trim();
    expect(createdOpnNumber).toMatch(/^OPN-/);

    const countedInput = page.locator('tbody input[type="number"]').first();
    await countedInput.fill("12");
    await page.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByText(/berhasil disimpan/i)).toBeVisible();

    await page.getByRole("button", { name: "Ajukan / Finalisasi" }).click();
    await expect(page.getByText("Selesai").first()).toBeVisible();

    // 11. Expanded Global Search (Ctrl+K): barcode, M2 master data, and ADJ/TRF/OPN documents
    await page.keyboard.press("Control+k");
    const searchModal = page.getByTestId("global-search-modal");
    await expect(searchModal).toBeVisible();

    // Barcode match
    await page.getByTestId("global-search-input").fill("8990001112223");
    await expect(page.getByTestId("search-group-barang")).toContainText(
      "Kopi M2 Spesial"
    );

    // M2 Master Data groups
    await page.getByTestId("global-search-input").fill("E2E");
    await expect(page.getByTestId("search-group-merek")).toContainText(
      "Merek E2E Prima"
    );
    await expect(page.getByTestId("search-group-pemasok")).toContainText(
      "PT Pemasok E2E Nusantara"
    );
    await expect(page.getByTestId("search-group-pelanggan")).toContainText(
      "CV Pelanggan E2E Jaya"
    );
    await expect(page.getByTestId("search-group-gudang")).toContainText(
      "Gudang Cabang E2E"
    );

    // Nomor Dokumen navigation (ADJ)
    await page.getByTestId("global-search-input").fill(createdAdjNumber);
    await expect(
      page.getByTestId("search-group-penyesuaian_stok")
    ).toContainText(createdAdjNumber);
    await page
      .getByTestId("search-group-penyesuaian_stok")
      .locator("button")
      .last()
      .click();
    await expect(page).toHaveURL(/\/inventaris\/penyesuaian\/\d+$/);
  });

  test("RBAC & 403 Guards: Staf Gudang and Pemantau cannot access unauthorized M2 routes or search groups", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // Staf Gudang
    await loginAs(page, "staf_m2", "StafSandi123!");
    for (const deniedPath of [
      "/barang/merek",
      "/pemasok",
      "/pelanggan",
      "/gudang",
      "/inventaris/penyesuaian",
      "/pengaturan/penomoran-dokumen",
    ]) {
      const res = await page.goto(`${BASE_URL}${deniedPath}`);
      expect(res?.status()).toBe(403);
    }

    // Staf Gudang CAN visit /inventaris/transfer and /inventaris/opname
    const trfRes = await page.goto(`${BASE_URL}/inventaris/transfer`);
    expect(trfRes?.status()).toBe(200);
    const opnRes = await page.goto(`${BASE_URL}/inventaris/opname`);
    expect(opnRes?.status()).toBe(200);

    // Staf Gudang Global Search omits restricted M2 groups, shows TRF & OPN
    await page.getByTestId("global-search-trigger").click();
    await expect(page.getByTestId("global-search-modal")).toBeVisible();
    await page.getByTestId("global-search-input").fill("E2E");
    await expect(page.getByTestId("search-group-merek")).toHaveCount(0);
    await expect(page.getByTestId("search-group-pemasok")).toHaveCount(0);
    await expect(page.getByTestId("search-group-pelanggan")).toHaveCount(0);
    await expect(page.getByTestId("search-group-gudang")).toHaveCount(0);
    await expect(page.getByTestId("search-group-penyesuaian_stok")).toHaveCount(
      0
    );
    await page.getByTestId("global-search-input").fill(createdTrfNumber);
    await expect(page.getByTestId("search-group-transfer_stok")).toContainText(
      createdTrfNumber
    );
    await page.getByTestId("global-search-input").fill(createdOpnNumber);
    await expect(page.getByTestId("search-group-stok_opname")).toContainText(
      createdOpnNumber
    );
    await page.keyboard.press("Escape");

    // Pemantau
    await page.context().clearCookies();
    await loginAs(page, "viewer_m2", "ViewerSandi123!");
    await expect(page.getByTestId("quick-create-trigger")).toHaveCount(0);
    for (const deniedPath of [
      "/inventaris/transfer",
      "/inventaris/opname",
      "/gudang",
    ]) {
      const res = await page.goto(`${BASE_URL}${deniedPath}`);
      expect(res?.status()).toBe(403);
    }
  });

  test("Mobile (390px): Super Admin drawer navigation, M2 pages layout, and Global Search", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "super_m2", "SuperSandi123!");

    // Open Global Search via topbar trigger on mobile
    await page.getByTestId("global-search-trigger").click();
    await expect(page.getByTestId("global-search-modal")).toBeVisible();
    await page.getByTestId("global-search-input").fill(createdTrfNumber);
    await expect(page.getByTestId("search-group-transfer_stok")).toContainText(
      createdTrfNumber
    );
    await page.keyboard.press("Escape");

    // Verify M2 routes load cleanly on mobile 390px without server errors
    for (const routePath of [
      "/gudang",
      "/inventaris/penyesuaian",
      "/inventaris/transfer",
      "/inventaris/opname",
    ]) {
      const res = await page.goto(`${BASE_URL}${routePath}`);
      expect(res?.status()).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
    }
  });
});
