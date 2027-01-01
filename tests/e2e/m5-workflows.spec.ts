import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  kategori,
  mutasiStok,
  notifications,
  roles,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import {
  startTestDatabase,
  type TestDatabase,
} from "../helpers/pg-test-harness";

const PORT = 3123;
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

test.describe("Milestone 5 E2E Workflows (16 Modules, Multi-Gudang Beranda, Laporan, Notifikasi, Log 4 Aliran, Cadangan)", () => {
  let testDb: TestDatabase;
  let serverProc: ChildProcess;
  let uploadsDir: string;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);

    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stok-e2e-m5-"));

    const db = getDb();
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko M5 Release Gate",
      setupCompletedAt: new Date(),
    });

    const [superUser] = await db
      .insert(users)
      .values([
        {
          username: "super_m5",
          email: "super-m5@e2e.id",
          namaLengkap: "Super Admin M5",
          passwordHash: hashPassword("SuperSandi123!"),
          roleId: roleMap.super_admin,
          isActive: true,
        },
        {
          username: "staf_m5",
          email: "staf-m5@e2e.id",
          namaLengkap: "Staf Gudang M5",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleMap.warehouse_staff,
          isActive: true,
        },
      ])
      .returning();

    const [gudangUtama] = await db.select().from(gudang).limit(1);
    const [gudangCabang] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-TIMUR",
        namaGudang: "Gudang Timur",
        isDefault: false,
        isArchived: false,
      })
      .returning();

    const [satPcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [katMinuman] = await db
      .insert(kategori)
      .values({ name: "Minuman" })
      .returning();

    const [kopi] = await db
      .insert(barang)
      .values({
        kodeSku: "M5-KOPI-01",
        namaBarang: "Kopi Arabika M5 500g",
        kategoriId: katMinuman.id,
        satuanId: satPcs.id,
        hargaBeliDefault: "25000.0000",
        sisaStok: "18.00",
        stokMinimum: "5.00",
        isArchived: false,
      })
      .returning();

    await db.insert(stokGudang).values([
      {
        gudangId: gudangUtama.id,
        barangId: kopi.id,
        sisaStok: "15.00",
        stokMinimum: "5.00",
        biayaRataRata: "25000.0000",
        nilaiPersediaan: "375000.00",
      },
      {
        gudangId: gudangCabang.id,
        barangId: kopi.id,
        sisaStok: "3.00",
        stokMinimum: "5.00",
        biayaRataRata: "25000.0000",
        nilaiPersediaan: "75000.00",
      },
    ]);

    await db.insert(mutasiStok).values([
      {
        gudangId: gudangUtama.id,
        barangId: kopi.id,
        type: "MASUK",
        quantityDelta: "15.00",
        resultingBalance: "15.00",
        unitCost: "25000.0000",
        totalCostDelta: "375000.00",
        resultingUnitCost: "25000.0000",
        resultingTotalValue: "375000.00",
        note: "Stok awal M5 E2E",
        dibuatOleh: superUser.id,
      },
      {
        gudangId: gudangCabang.id,
        barangId: kopi.id,
        type: "MASUK",
        quantityDelta: "3.00",
        resultingBalance: "3.00",
        unitCost: "25000.0000",
        totalCostDelta: "75000.00",
        resultingUnitCost: "25000.0000",
        resultingTotalValue: "75000.00",
        note: "Stok awal Gudang Timur",
        dibuatOleh: superUser.id,
      },
    ]);

    await db.insert(notifications).values({
      recipientUserId: superUser.id,
      groupCode: "LOW_STOCK",
      eventType: "STOK_MENIPIS",
      title: "Stok Menipis: Kopi Arabika M5 500g",
      message: "Sisa Stok di Gudang Timur tinggal 3 pcs (minimum 5 pcs).",
      href: "/inventaris/sisa-stok",
      dedupKey: `low-stock:${gudangCabang.id}:${kopi.id}`,
      isRead: false,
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
          AUTH_SECRET: "e2e-m5-secret-key",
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

  test("Desktop (1280px): 16 active modules, Multi-Gudang Beranda + 2 SVG charts, Laporan + CSV export, Notifikasi + Settings, 4-stream Log Aktivitas, & Cadangan", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 800 });

    await loginAs(page, "super_m5", "SuperSandi123!");

    // 1. Progressive Disclosure finalized: verify M5 menus & submenus in sidebar
    const sidebar = page.getByTestId("desktop-sidebar");
    await expect(sidebar).toContainText("Laporan & Analitik");
    await expect(sidebar).toContainText("Notifikasi");
    await expect(sidebar).toContainText("Log Aktivitas");
    await expect(sidebar).toContainText("Pengaturan");

    await sidebar.getByRole("button", { name: "Laporan & Analitik" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Laporan Sisa Stok" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Laporan Valuasi Stok" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Laporan Gudang" })
    ).toBeVisible();

    await sidebar.getByRole("button", { name: "Log Aktivitas" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Aktivitas Pengguna" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Log Perubahan Inventaris" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Log Dokumen Operasional" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Log Sistem" })
    ).toBeVisible();

    await sidebar.getByRole("button", { name: "Pengaturan" }).click();
    await expect(
      sidebar.getByRole("link", { name: "Notifikasi" })
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Cadangan & Pemulihan" })
    ).toBeVisible();

    // 2. Multi-Gudang Beranda + 2 SVG charts
    await expect(page.getByTestId("chart-stock-trend").locator("svg").first()).toBeVisible();
    await expect(page.getByTestId("chart-secondary").locator("svg").first()).toBeVisible();
    const gudangSelect = page.getByTestId("beranda-gudang-select");
    await expect(gudangSelect).toBeVisible();
    const timurOption = await gudangSelect
      .locator("option", { hasText: "Gudang Timur" })
      .getAttribute("value");
    expect(timurOption).toBeTruthy();
    await gudangSelect.selectOption(timurOption!);
    await expect(page.getByTestId("metric-stok-menipis")).toContainText("1");

    // 3. Laporan & Analitik navigation + CSV export
    await page.goto(`${BASE_URL}/laporan/sisa-stok`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: /Laporan Sisa Stok/i })
    ).toBeVisible();
    await expect(page.getByText("M5-KOPI-01").first()).toBeVisible();

    const csvResPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/laporan/sisa-stok") &&
        res.url().includes("format=csv") &&
        res.status() === 200
    );
    await page.getByRole("button", { name: /CSV/i }).click();
    const csvRes = await csvResPromise;
    expect(csvRes.headers()["content-type"]).toContain("text/csv");

    await page.goto(`${BASE_URL}/laporan/valuasi-stok`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: /Laporan Valuasi Stok/i })
    ).toBeVisible();
    await expect(page.getByText("M5-KOPI-01").first()).toBeVisible();

    // 4. Notification bell + /notifikasi + /pengaturan/notifikasi vs /akun/pengaturan
    await page.getByTestId("notification-bell-trigger").click();
    const bellPopover = page.getByTestId("notification-bell-popover");
    await expect(bellPopover).toBeVisible();
    await expect(bellPopover).toContainText("Kopi Arabika M5 500g");

    await page.goto(`${BASE_URL}/notifikasi`, { waitUntil: "networkidle" });
    await expect(page.getByText("Kopi Arabika M5 500g").first()).toBeVisible();
    await page.getByTestId("mark-all-read-btn").click();
    await expect(page.getByTestId("inbox-unread-badge")).toHaveCount(0);

    await page.goto(`${BASE_URL}/pengaturan/notifikasi`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByTestId("global-notif-toggle-lowStock")
    ).toBeVisible();

    await page.goto(`${BASE_URL}/akun/pengaturan`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("personal-notif-low-stock")).toBeVisible();
    const approvalToggle = page.getByTestId("personal-notif-approval");
    await expect(approvalToggle).toBeVisible();
    await expect(approvalToggle).toBeDisabled();

    // 5. Log Aktivitas 4 streams
    for (const [slug, heading] of [
      ["pengguna", /Aktivitas Pengguna/i],
      ["inventaris", /Log Perubahan Inventaris/i],
      ["dokumen", /Log Dokumen Operasional/i],
      ["sistem", /Log Sistem/i],
    ] as const) {
      await page.goto(`${BASE_URL}/log-aktivitas/${slug}`, {
        waitUntil: "networkidle",
      });
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    }

    // 6. Cadangan & Pemulihan UI
    await page.goto(`${BASE_URL}/pengaturan/cadangan`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: "Cadangan & Pemulihan", exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Unduh Cadangan Database \(\.sql\.gz\)/i })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Unduh Arsip Lengkap \(\.tar\.gz\)/i })
    ).toBeVisible();

    // 7. RBAC check for Staf Gudang (403 on /pengaturan/cadangan and /laporan/sisa-stok; allowed on /notifikasi)
    await logout(page);
    await loginAs(page, "staf_m5", "StafSandi123!");
    const cadanganRes = await page.goto(`${BASE_URL}/pengaturan/cadangan`);
    expect(cadanganRes?.status()).toBe(403);
    const laporanRes = await page.goto(`${BASE_URL}/laporan/sisa-stok`);
    expect(laporanRes?.status()).toBe(403);
    const notifPageRes = await page.goto(`${BASE_URL}/notifikasi`);
    expect(notifPageRes?.status()).toBe(200);
  });

  test("Mobile (390px): 16-module drawer navigation & zero horizontal overflow across M5 routes", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, "super_m5", "SuperSandi123!");

    await page.getByTestId("mobile-drawer-open-btn").click();
    const drawer = page.getByTestId("mobile-drawer");
    await expect(drawer).toBeVisible();
    await drawer.getByTestId("mobile-drawer-tab-manajemen").click();
    await expect(drawer).toContainText("Laporan & Analitik");
    await expect(drawer).toContainText("Notifikasi");
    await drawer.getByTestId("mobile-drawer-tab-administrasi-sistem").click();
    await expect(drawer).toContainText("Log Aktivitas");
    await expect(drawer).toContainText("Pengaturan");

    for (const route of [
      "/",
      "/laporan/sisa-stok",
      "/notifikasi",
      "/log-aktivitas/pengguna",
      "/pengaturan/notifikasi",
      "/pengaturan/cadangan",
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
