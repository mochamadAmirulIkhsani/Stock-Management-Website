import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { runMigrations } from "../../src/db/migrate";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3099;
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

test.describe("First-Run /setup Wizard & Permanent Lock E2E", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-e2e-uploads-"));

    const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: testDb.connectionString,
        UPLOADS_DIR: uploadsDir,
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

  test("redirects all routes to /setup before initialization, completes setup, and locks /setup permanently", async ({
    page,
  }) => {
    // 1. Visiting / redirects to /setup
    await page.goto("/");
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole("heading", { name: "Pengaturan Awal Aplikasi Stok" })).toBeVisible();

    // 2. Visiting any other route also redirects to /setup
    await page.goto("/barang");
    await expect(page).toHaveURL(/\/setup$/);

    // 3. Fill out the Indonesian /setup wizard with logo upload
    await page.getByLabel(/Nama Usaha \/ Toko/).fill("Toko Sejahtera E2E");
    await page.getByLabel(/Alamat & Kontak/).fill("Jl. Asia Afrika No. 88, Bandung");

    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64"
    );
    await page.getByLabel(/Logo Toko/).setInputFiles({
      name: "logo-sejahtera.png",
      mimeType: "image/png",
      buffer: pngBytes,
    });

    await page.getByLabel(/^Username/).fill("admin_e2e");
    await page.getByLabel(/^Email/).fill("admin@sejahtera.id");
    await page.getByLabel(/^Kata Sandi/).fill("SandiAman123!");
    await page.getByLabel(/^Konfirmasi Kata Sandi/).fill("SandiAman123!");

    await page.getByRole("button", { name: "Simpan & Mulai Aplikasi" }).click();

    // 4. Redirects to / and displays store identity + Super Admin role
    await expect(page).toHaveURL(`${BASE_URL}/`);
    await expect(page.getByRole("heading", { name: "Toko Sejahtera E2E" })).toBeVisible();
    await expect(page.getByText("Pengaturan awal selesai, sistem siap digunakan")).toBeVisible();
    await expect(page.locator("img[alt='Toko Sejahtera E2E']")).toBeVisible();
    await expect(
      page.getByTestId("desktop-sidebar").getByText("Super Admin", { exact: true })
    ).toBeVisible();

    // 4b. Verify all 6 default system roles and base settings are active after fresh /setup
    await page.goto(`${BASE_URL}/peran`);
    await expect(page.getByRole("heading", { name: "Peran & Hak Akses" })).toBeVisible();
    for (const roleName of [
      "Super Admin",
      "Admin",
      "Manajer Gudang",
      "Staf Gudang",
      "Staf Pembelian",
      "Pemantau",
    ]) {
      await expect(page.getByText(roleName, { exact: true }).first()).toBeVisible();
    }

    await page.goto(`${BASE_URL}/pengaturan/umum`);
    await expect(page.locator("select").first()).toHaveValue("IDR");

    // 5. Revisiting /setup is permanently locked (404)
    const setupRes = await page.goto("/setup");
    expect(setupRes?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Pengaturan Awal Aplikasi Stok" })).toHaveCount(0);
  });
});
