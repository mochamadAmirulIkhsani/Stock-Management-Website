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
  roles,
  satuan,
  storeSettings,
  systemSettings,
  users,
} from "../../src/db/schema";
import { hashPassword } from "../../src/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3111;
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

async function loginAs(page: Page, identifier: string, password: string) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel("Username atau Email").fill(identifier);
  await page.getByLabel("Kata Sandi").fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/`);
}

test.describe("Topbar Utilities: Global Search (Ctrl+K), Hybrid Quick Create, and Help & Support", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "stock-e2e-topbar-uploads-")
    );

    const db = drizzle(testDb.pool);
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko Topbar E2E",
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
          supportContact: "Tim IT Internal: support@tokotopbar.id (Ext. 101)",
        },
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: {
            currency: "IDR",
            timezone: "Asia/Jakarta",
            dateFormat: "DD/MM/YYYY",
            supportContact: "Tim IT Internal: support@tokotopbar.id (Ext. 101)",
          },
        },
      });

    await db.insert(users).values([
      {
        username: "super_topbar",
        email: "super-topbar@e2e.id",
        namaLengkap: "Raka Kopi Admin",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleMap.super_admin,
        isActive: true,
      },
      {
        username: "staf_topbar",
        email: "staf-topbar@e2e.id",
        namaLengkap: "Dimas Staf Gudang",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleMap.warehouse_staff,
        isActive: true,
      },
      {
        username: "viewer_topbar",
        email: "viewer-topbar@e2e.id",
        namaLengkap: "Lina Pemantau",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleMap.viewer,
        isActive: true,
      },
    ]);

    const [satPcs] = await db
      .insert(satuan)
      .values([{ name: "pcs" }, { name: "dus" }])
      .returning();
    const [katMinuman] = await db
      .insert(kategori)
      .values([{ name: "Minuman" }])
      .returning();

    await db.insert(barang).values([
      {
        kodeSku: "TOP-001",
        namaBarang: "Kopi Arabika Gayo 250g",
        kategoriId: katMinuman.id,
        satuanId: satPcs.id,
        sisaStok: "15.00",
        stokMinimum: "5.00",
        isArchived: false,
      },
    ]);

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
          AUTH_SECRET: "e2e-topbar-secret",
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
    await testDb.cleanup();
  });

  test("Super Admin: Ctrl+K Global Search, Hybrid Quick Create inline Tambah Barang modal, and Help & Support panel", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, "super_topbar", "SuperSandi123!");

    // 1. Open Global Search via Ctrl+K
    await page.keyboard.press("Control+k");
    const modal = page.getByTestId("global-search-modal");
    await expect(modal).toBeVisible();

    await page.getByTestId("global-search-input").fill("Kopi");
    await expect(page.getByTestId("search-group-barang")).toBeVisible();
    await expect(page.getByTestId("search-group-barang")).toContainText(
      "Kopi Arabika Gayo 250g"
    );
    await expect(page.getByTestId("search-group-pengguna")).toBeVisible();
    await expect(page.getByTestId("search-group-pengguna")).toContainText(
      "Raka Kopi Admin"
    );

    // Click "Lihat semua" on Barang group -> navigates to /barang?q=Kopi
    await page.getByTestId("search-see-all-barang").click();
    await expect(page).toHaveURL(`${BASE_URL}/barang?q=Kopi`);
    await expect(modal).toBeHidden();

    // 2. Hybrid Quick Create: open dropdown and create Barang via inline modal without leaving page
    await page.goto(`${BASE_URL}/`);
    await page.getByTestId("quick-create-trigger").click();
    const qcMenu = page.getByTestId("quick-create-menu");
    await expect(qcMenu).toBeVisible();
    await expect(page.getByTestId("quick-create-action-tambah-barang")).toBeVisible();
    await expect(page.getByTestId("quick-create-action-barang-masuk")).toBeVisible();

    await page.getByTestId("quick-create-action-tambah-barang").click();
    const barangModal = page.getByTestId("quick-create-barang-modal");
    await expect(barangModal).toBeVisible();

    await barangModal.getByLabel(/Kode SKU/).fill("QC-901");
    await barangModal.getByLabel(/Nama Barang/).fill("Gula Aren Cair 1L");
    await barangModal.getByRole("button", { name: "Simpan Barang" }).click();

    await expect(barangModal).toBeHidden();
    await expect(page.getByTestId("quick-create-toast")).toContainText("QC-901");
    await expect(page).toHaveURL(`${BASE_URL}/`);

    // Confirm newly created Barang appears in Global Search
    await page.getByTestId("global-search-trigger").click();
    await page.getByTestId("global-search-input").fill("QC-901");
    await expect(page.getByTestId("search-group-barang")).toContainText(
      "Gula Aren Cair 1L"
    );
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();

    // 3. Help & Support modal renders guide, shortcuts, version, and live supportContact
    await page.getByTestId("help-support-trigger").click();
    const helpModal = page.getByTestId("help-support-modal");
    await expect(helpModal).toBeVisible();
    await expect(helpModal).toContainText("Panduan Operasional Singkat");
    await expect(helpModal).toContainText("Ctrl + K");
    await expect(page.getByTestId("help-system-info")).toContainText("v0.1.0");
    await expect(page.getByTestId("help-support-contact")).toContainText(
      "Tim IT Internal: support@tokotopbar.id (Ext. 101)"
    );
    await page.keyboard.press("Escape");
    await expect(helpModal).toBeHidden();
  });

  test("Staf Gudang: Quick Create navigates to full operational form; Global Search hides Pengguna & Peran", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, "staf_topbar", "StafSandi123!");

    // Global Search RBAC filtering
    await page.keyboard.press("Control+k");
    await page.getByTestId("global-search-input").fill("Kopi");
    await expect(page.getByTestId("search-group-barang")).toBeVisible();
    await expect(page.getByTestId("search-group-pengguna")).toHaveCount(0);
    await expect(page.getByTestId("search-group-peran")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Quick Create shows only Barang Masuk & Barang Keluar (no Tambah Barang)
    await page.getByTestId("quick-create-trigger").click();
    await expect(page.getByTestId("quick-create-action-barang-masuk")).toBeVisible();
    await expect(page.getByTestId("quick-create-action-barang-keluar")).toBeVisible();
    await expect(page.getByTestId("quick-create-action-tambah-barang")).toHaveCount(0);
    await expect(page.getByTestId("quick-create-action-tambah-pengguna")).toHaveCount(0);

    await page.getByTestId("quick-create-action-barang-masuk").click();
    await expect(page).toHaveURL(`${BASE_URL}/inventaris/mutasi?type=MASUK`);
  });

  test("Pemantau: Quick Create is completely hidden; Global Search & Help & Support respect RBAC", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, "viewer_topbar", "ViewerSandi123!");

    // Quick Create trigger must not be rendered at all
    await expect(page.getByTestId("quick-create-trigger")).toHaveCount(0);

    // Global Search works for Barang, hides Pengguna/Peran/Mutasi
    await page.keyboard.press("Control+k");
    await page.getByTestId("global-search-input").fill("Kopi");
    await expect(page.getByTestId("search-group-barang")).toBeVisible();
    await expect(page.getByTestId("search-group-pengguna")).toHaveCount(0);
    await expect(page.getByTestId("search-group-peran")).toHaveCount(0);
    await expect(page.getByTestId("search-group-mutasi_stok")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Help & Support still renders supportContact for Pemantau (no pengaturan:view needed)
    await page.getByTestId("help-support-trigger").click();
    await expect(page.getByTestId("help-support-contact")).toContainText(
      "Tim IT Internal: support@tokotopbar.id (Ext. 101)"
    );
  });
});
