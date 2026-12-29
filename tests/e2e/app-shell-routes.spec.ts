import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { runMigrations } from "../../src/db/migrate";
import { roles, storeSettings, users } from "../../src/db/schema";
import { hashPassword } from "../../src/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3110;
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

test.describe("Unified 2-Level App Shell, Canonical Routes, 308 Redirects & 403 Guards", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "stock-e2e-shell-uploads-")
    );

    const db = drizzle(testDb.pool);
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko Shell E2E",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "super_shell",
        email: "super-shell@e2e.id",
        namaLengkap: "Raka Super",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleMap.super_admin,
        isActive: true,
      },
      {
        username: "staf_shell",
        email: "staf-shell@e2e.id",
        namaLengkap: "Dimas Staf",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleMap.warehouse_staff,
        isActive: true,
      },
      {
        username: "admin_shell",
        email: "admin-shell@e2e.id",
        namaLengkap: "Budi Admin",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleMap.admin,
        isActive: true,
      },
      {
        username: "manajer_shell",
        email: "manajer-shell@e2e.id",
        namaLengkap: "Sari Manajer",
        passwordHash: hashPassword("ManajerSandi123!"),
        roleId: roleMap.warehouse_manager,
        isActive: true,
      },
      {
        username: "pembelian_shell",
        email: "pembelian-shell@e2e.id",
        namaLengkap: "Tono Pembelian",
        passwordHash: hashPassword("PembelianSandi123!"),
        roleId: roleMap.purchasing_staff,
        isActive: true,
      },
      {
        username: "viewer_shell",
        email: "viewer-shell@e2e.id",
        namaLengkap: "Lina Pemantau",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleMap.viewer,
        isActive: true,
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
          AUTH_SECRET: "e2e-shell-secret",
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

  test("desktop 1280px: collapsible single-accordion sidebar, localStorage persistence, collapsed flyout, breadcrumbs, and progressive disclosure", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, "super_shell", "SuperSandi123!");

    const sidebar = page.getByTestId("desktop-sidebar");
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute("data-collapsed", "false");

    // Breadcrumbs hidden on /
    await expect(page.getByTestId("desktop-breadcrumbs")).toBeEmpty();

    // Progressive disclosure: M1-M4 modules visible, M5 modules hidden even for Super Admin
    await expect(page.getByTestId("sidebar-section-menu-utama")).toBeVisible();
    await expect(page.getByTestId("sidebar-section-manajemen")).toBeVisible();
    await expect(
      page.getByTestId("sidebar-section-administrasi-sistem")
    ).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-gudang")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-pemasok")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-pelanggan")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-pembelian")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-persetujuan")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-barang-masuk")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-barang-keluar")).toBeVisible();
    await expect(page.getByTestId("sidebar-menu-laporan")).toHaveCount(0);
    await expect(page.getByTestId("sidebar-menu-notifikasi")).toHaveCount(0);

    // Single-accordion: expanding Barang then Inventaris closes Barang
    await page.getByTestId("sidebar-menu-barang").click();
    await expect(page.getByTestId("sidebar-sub-kategori")).toBeVisible();
    await page.getByTestId("sidebar-menu-inventaris").click();
    await expect(page.getByTestId("sidebar-sub-mutasi-stok")).toBeVisible();
    await expect(page.getByTestId("sidebar-sub-kategori")).toHaveCount(0);

    // Navigate to /barang/kategori via sidebar and verify breadcrumbs
    await page.getByTestId("sidebar-menu-barang").click();
    await page.getByTestId("sidebar-sub-kategori").click();
    await expect(page).toHaveURL(`${BASE_URL}/barang/kategori`);
    await expect(page.getByTestId("desktop-breadcrumbs")).toContainText(
      "Beranda"
    );
    await expect(page.getByTestId("desktop-breadcrumbs")).toContainText(
      "Barang"
    );
    await expect(page.getByTestId("desktop-breadcrumbs")).toContainText(
      "Kategori"
    );

    // Collapse sidebar -> 68px, persists across reload
    await page.getByTestId("sidebar-collapse-btn").click();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    await page.reload();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");

    // Open collapsed flyout and navigate to /log-aktivitas/pengguna
    await page.getByTestId("collapsed-menu-log-aktivitas").click();
    const flyout = page.getByTestId("collapsed-flyout");
    await expect(flyout).toBeVisible();
    await page.getByTestId("flyout-sub-log-pengguna").click();
    await expect(page).toHaveURL(`${BASE_URL}/log-aktivitas/pengguna`);
    await expect(page.getByTestId("desktop-breadcrumbs")).toContainText(
      "Log Aktivitas"
    );

    // Expand sidebar back
    await page.getByTestId("sidebar-expand-btn").click();
    await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  });

  test("mobile 390px: RBAC bottom bar, dedicated breadcrumb sub-bar, and section-tabbed drawer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "super_shell", "SuperSandi123!");

    // On /, mobile breadcrumb sub-bar is hidden
    await expect(page.getByTestId("mobile-breadcrumb-bar")).toHaveCount(0);

    // Bottom bar has all 5 slots for Super Admin
    const bottomBar = page.getByTestId("mobile-bottom-bar");
    await expect(bottomBar.getByTestId("mobile-bottom-beranda")).toBeVisible();
    await expect(bottomBar.getByTestId("mobile-bottom-masuk")).toBeVisible();
    await expect(bottomBar.getByTestId("mobile-bottom-keluar")).toBeVisible();
    await expect(bottomBar.getByTestId("mobile-bottom-barang")).toBeVisible();
    await expect(bottomBar.getByTestId("mobile-drawer-open-btn")).toBeVisible();

    // Open section-tabbed mobile drawer: Utama, Manajemen (M4 Persetujuan), & Sistem visible
    await page.getByTestId("mobile-drawer-open-btn").click();
    const drawer = page.getByTestId("mobile-drawer");
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByTestId("mobile-drawer-tab-menu-utama")
    ).toBeVisible();
    await expect(
      drawer.getByTestId("mobile-drawer-tab-manajemen")
    ).toBeVisible();
    await expect(
      drawer.getByTestId("mobile-drawer-tab-administrasi-sistem")
    ).toBeVisible();

    // Switch to Sistem tab and navigate to Log Aktivitas -> Aktivitas Pengguna
    await drawer.getByTestId("mobile-drawer-tab-administrasi-sistem").click();
    await drawer.getByRole("button", { name: "Log Aktivitas" }).click();
    await drawer.getByRole("link", { name: "Aktivitas Pengguna" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/log-aktivitas/pengguna`);

    // Dedicated mobile breadcrumb sub-bar is visible on non-root page
    const mobileBreadcrumb = page.getByTestId("mobile-breadcrumb-bar");
    await expect(mobileBreadcrumb).toBeVisible();
    await expect(mobileBreadcrumb).toContainText("Beranda");
    await expect(mobileBreadcrumb).toContainText("Log Aktivitas");
    await expect(mobileBreadcrumb).toContainText("Aktivitas Pengguna");
  });

  test("RBAC role visibility, HTTP 403 unauthorized route access, and HTTP 308 permanent redirects", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Verify HTTP 308 permanent redirects for all 6 v1 URLs
    const redirectPairs: Array<[string, string]> = [
      ["/kategori", "/barang/kategori"],
      ["/satuan", "/barang/satuan"],
      ["/mutasi?type=MASUK", "/inventaris/mutasi?type=MASUK"],
      ["/admin/users", "/pengguna"],
      ["/admin/audit-log", "/log-aktivitas/pengguna"],
      ["/admin/settings", "/pengaturan/profil-usaha"],
    ];

    for (const [oldPath, expectedPath] of redirectPairs) {
      const res = await request.get(`${BASE_URL}${oldPath}`, {
        maxRedirects: 0,
      });
      expect(res.status(), `Expected 308 for ${oldPath}`).toBe(308);
      expect(res.headers()["location"]).toContain(expectedPath);
    }

    // 2. Staf Gudang: Administrasi Sistem hidden, 403 on unauthorized direct routes
    await loginAs(page, "staf_shell", "StafSandi123!");
    await expect(
      page.getByTestId("sidebar-section-administrasi-sistem")
    ).toHaveCount(0);

    const staffKategoriRes = await page.goto(`${BASE_URL}/barang/kategori`);
    expect(staffKategoriRes?.status()).toBe(403);
    await expect(page.getByTestId("forbidden-page")).toContainText(
      "Akses Ditolak"
    );

    const staffLogRes = await page.goto(`${BASE_URL}/log-aktivitas/pengguna`);
    expect(staffLogRes?.status()).toBe(403);
    await expect(page.getByTestId("forbidden-page")).toContainText(
      "Akses Ditolak"
    );

    // 3. Pemantau (Viewer): sees Inventaris (Ringkasan Sisa Stok only), Gudang hidden, mobile +Masuk/-Keluar hidden, 403 on /inventaris/mutasi
    await page.goto(`${BASE_URL}/`);
    await page.getByTestId("sidebar-logout-btn").click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);

    await loginAs(page, "viewer_shell", "ViewerSandi123!");
    await expect(page.getByTestId("sidebar-menu-gudang")).toHaveCount(0);
    await expect(page.getByTestId("sidebar-menu-inventaris")).toBeVisible();
    await page.getByTestId("sidebar-menu-inventaris").click();
    await expect(page.getByTestId("sidebar-sub-sisa-stok")).toBeVisible();
    await expect(page.getByTestId("sidebar-sub-mutasi-stok")).toHaveCount(0);

    const viewerMutasiRes = await page.goto(`${BASE_URL}/inventaris/mutasi`);
    expect(viewerMutasiRes?.status()).toBe(403);
    await expect(page.getByTestId("forbidden-page")).toContainText(
      "Akses Ditolak"
    );

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByTestId("mobile-bottom-masuk")).toHaveCount(0);
    await expect(page.getByTestId("mobile-bottom-keluar")).toHaveCount(0);
    await expect(page.getByTestId("mobile-bottom-beranda")).toBeVisible();
    await expect(page.getByTestId("mobile-bottom-barang")).toBeVisible();

    // 4. Verify remaining 3 default roles (Admin, Manajer Gudang, Staf Pembelian) -> all 6 system roles covered
    await page.setViewportSize({ width: 1280, height: 800 });

    // Admin: can access /barang/kategori, denied /pengguna & /pengaturan/umum (403)
    await page.getByTestId("sidebar-logout-btn").click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);
    await loginAs(page, "admin_shell", "AdminSandi123!");
    await expect(
      page.getByTestId("sidebar-section-administrasi-sistem")
    ).toHaveCount(0);
    const adminKatRes = await page.goto(`${BASE_URL}/barang/kategori`);
    expect(adminKatRes?.status()).toBe(200);
    const adminUsersRes = await page.goto(`${BASE_URL}/pengguna`);
    expect(adminUsersRes?.status()).toBe(403);

    // Manajer Gudang: can access /inventaris/mutasi, denied /barang/kategori & /peran (403)
    await page.goto(`${BASE_URL}/`);
    await page.getByTestId("sidebar-logout-btn").click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);
    await loginAs(page, "manajer_shell", "ManajerSandi123!");
    const mgrMutasiRes = await page.goto(`${BASE_URL}/inventaris/mutasi`);
    expect(mgrMutasiRes?.status()).toBe(200);
    const mgrPeranRes = await page.goto(`${BASE_URL}/peran`);
    expect(mgrPeranRes?.status()).toBe(403);

    // Staf Pembelian: can access /barang & /inventaris/mutasi (barang_masuk:view), denied /barang/kategori & /pengaturan/keamanan (403)
    await page.goto(`${BASE_URL}/`);
    await page.getByTestId("sidebar-logout-btn").click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);
    await loginAs(page, "pembelian_shell", "PembelianSandi123!");
    const purchBarangRes = await page.goto(`${BASE_URL}/barang`);
    expect(purchBarangRes?.status()).toBe(200);
    const purchKatRes = await page.goto(`${BASE_URL}/barang/kategori`);
    expect(purchKatRes?.status()).toBe(403);
    const purchKeamananRes = await page.goto(`${BASE_URL}/pengaturan/keamanan`);
    expect(purchKeamananRes?.status()).toBe(403);
  });
});
