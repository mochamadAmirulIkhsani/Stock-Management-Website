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

const PORT = 3112;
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

test.describe("Milestone 1 Admin & Self-Service Workflows (Seam 2)", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "stock-e2e-m1-admin-uploads-")
    );

    const db = drizzle(testDb.pool);
    const allRoles = await db
      .select({ id: roles.id, slug: roles.slug })
      .from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));

    await db.insert(storeSettings).values({
      businessName: "Toko Admin M1 E2E",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "super_m1",
        email: "super-m1@e2e.id",
        namaLengkap: "Budi Super M1",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: roleMap.super_admin,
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
          AUTH_SECRET: "e2e-m1-admin-secret",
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

  test("covers roles/matrix, users/activity, account profile/password, and umum/keamanan settings", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, "super_m1", "SuperSandi123!");

    // 1. Roles & Permissions: /peran -> /peran/buat -> /peran/hak-akses -> reset built-in role
    await page.goto(`${BASE_URL}/peran`);
    await expect(
      page.getByRole("heading", { name: "Peran & Hak Akses" })
    ).toBeVisible();

    await page.getByRole("link", { name: "Buat Peran Baru" }).first().click();
    await expect(page).toHaveURL(`${BASE_URL}/peran/buat`);

    await page.locator("#role-name").fill("Auditor Stok");
    await page
      .locator("#role-description")
      .fill("Peran khusus audit inventaris");
    await page.getByRole("button", { name: "Simpan Peran" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/peran`);
    await expect(
      page.locator('tr[data-role-slug="auditor_stok"]')
    ).toContainText("Auditor Stok");

    // Verify Super Admin is locked in matrix and built-in role can be reset
    await page.goto(`${BASE_URL}/peran/hak-akses`);
    await expect(
      page.locator('th[data-role-column="super_admin"]')
    ).toBeVisible();
    const superAdminCells = page.locator(
      'td[data-role-slug="super_admin"] input[type="checkbox"]'
    );
    if ((await superAdminCells.count()) > 0) {
      await expect(superAdminCells.first()).toBeDisabled();
      await expect(superAdminCells.first()).toBeChecked();
    }

    // Reset built-in role (Pemantau / viewer) from /peran
    await page.goto(`${BASE_URL}/peran`);
    page.once("dialog", (dialog) => dialog.accept());
    const viewerRow = page.locator('tr[data-role-slug="viewer"]');
    await viewerRow.getByRole("button", { name: /Reset/i }).click();
    await expect(page.getByRole("status")).toContainText(
      "dikembalikan ke pengaturan bawaan"
    );

    // 2. Users & Activity: /pengguna -> /pengguna/tambah -> /pengguna/aktivitas
    await page.goto(`${BASE_URL}/pengguna`);
    await expect(
      page.getByRole("heading", { name: "Manajemen Pengguna" })
    ).toBeVisible();

    await page
      .getByRole("link", { name: "Tambah Pengguna" })
      .last()
      .click();
    await expect(page).toHaveURL(`${BASE_URL}/pengguna/tambah`);

    await page.locator("#create-nama-lengkap").fill("Andi Wijaya");
    await page.locator("#create-username").fill("andi_staf");
    await page.locator("#create-email").fill("andi@e2e.id");
    await page.locator("#create-password").fill("AndiSandi123!");
    await page.locator("#create-confirm-password").fill("AndiSandi123!");
    await page.getByRole("button", { name: "Simpan Pengguna" }).click();

    await expect(page).toHaveURL(`${BASE_URL}/pengguna`);
    await expect(page.getByText("Andi Wijaya")).toBeVisible();

    await page.goto(`${BASE_URL}/pengguna/aktivitas`);
    await expect(
      page.getByRole("heading", { name: /Aktivitas Pengguna/i })
    ).toBeVisible();
    await expect(page.getByText("Andi Wijaya").first()).toBeVisible();

    // 3. Pengaturan Umum & Help Modal + Pengaturan Keamanan
    await page.goto(`${BASE_URL}/pengaturan/umum`);
    await expect(page.locator("#umum-currency")).toHaveValue("IDR");
    await page
      .locator("#umum-support-contact")
      .fill("WA Helpdesk E2E: 0812-9988-7766");
    await page.getByRole("button", { name: "Simpan Pengaturan Umum" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Pengaturan umum berhasil disimpan"
    );

    // Verify updated support contact appears in Help & Support modal
    await page.getByTestId("help-support-trigger").click();
    await expect(page.getByTestId("help-support-contact")).toContainText(
      "WA Helpdesk E2E: 0812-9988-7766"
    );
    await page.keyboard.press("Escape");

    // Update security policy on /pengaturan/keamanan
    await page.goto(`${BASE_URL}/pengaturan/keamanan`);
    await page.locator("#password-min-length").fill("10");
    await page
      .getByRole("button", { name: "Simpan Pengaturan Keamanan" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Pengaturan keamanan berhasil disimpan"
    );

    // 4. Self-service Account: /akun/profil & /akun/pengaturan (change own password)
    await page.goto(`${BASE_URL}/akun/profil`);
    await expect(page.getByText("Budi Super M1").first()).toBeVisible();
    await expect(page.getByText("@super_m1").first()).toBeVisible();

    await page.goto(`${BASE_URL}/akun/pengaturan`);
    await page.locator("#current-password").fill("SuperSandi123!");
    await page.locator("#new-password").fill("SuperSandiBaru123!");
    await page.locator("#confirm-new-password").fill("SuperSandiBaru123!");
    await page.getByRole("button", { name: "Simpan Kata Sandi" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Kata sandi berhasil diperbarui"
    );
  });
});
