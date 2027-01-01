import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { runMigrations } from "../../src/db/migrate";
import { barang, roles, satuan, storeSettings, users } from "../../src/db/schema";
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

test.describe("Stok Opname, VOID Reversal & Mutasi History E2E", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-e2e-mutasi-uploads-"));

    const db = drizzle(testDb.pool);
    const allRoles = await db.select({ id: roles.id, slug: roles.slug }).from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));
    await db.insert(storeSettings).values({
      businessName: "Toko Opname E2E",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "admin_e2e",
        email: "admin@e2e.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleMap.super_admin,
        isActive: true,
      },
      {
        username: "staf_e2e",
        email: "staf@e2e.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleMap.warehouse_staff,
        isActive: true,
      },
    ]);

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    await db.insert(barang).values({
      kodeSku: "SKU-E2E-01",
      namaBarang: "Spidol Hitam",
      satuanId: sat.id,
      sisaStok: "0.00",
      stokMinimum: "2.00",
    });

    const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: testDb.connectionString,
        UPLOADS_DIR: uploadsDir,
        AUTH_SECRET: "e2e-mutasi-secret-value",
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

  test("Admin performs Stok Opname & VOID, filters history, and Staf sees read-only history without Opname/VOID", async ({
    page,
  }) => {
    // 1. Admin signs in
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel("Username atau Email").fill("admin_e2e");
    await page.getByLabel("Kata Sandi").fill("AdminSandi123!");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/`);

    // 2. Go to /mutasi and record MASUK 10.00
    await page.goto(`${BASE_URL}/mutasi`);
    await page.getByLabel(/Jumlah/).fill("10");
    await page.getByLabel(/Catatan/).fill("Stok awal E2E");
    await page.getByRole("button", { name: "Simpan Barang Masuk" }).click();
    await expect(page.getByRole("status")).toContainText("10.00 pcs");

    // 3. Switch to Stok Opname tab and record physical count 8.00
    await page.getByRole("tab", { name: "Stok Opname" }).click();
    await page.getByLabel(/Stok Fisik Aktual/).fill("8");
    await page.getByLabel(/Catatan Stok Opname/).fill("Opname rak depan E2E");
    await page.getByRole("button", { name: "Simpan Stok Opname" }).click();
    await expect(page.getByRole("status")).toContainText("8.00 pcs");

    // 4. Filter by Jenis = OPNAME
    await page.getByLabel("Filter Jenis").selectOption("OPNAME");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody")).toContainText("Opname rak depan E2E");

    // 5. VOID the OPNAME row -> sisa stok returns to 10.00
    await page.getByRole("button", { name: "VOID" }).first().click();
    await page.getByLabel(/Catatan VOID/).fill("Salah hitung opname");
    await page.getByRole("button", { name: "Konfirmasi VOID" }).click();
    await expect(page.getByRole("status")).toContainText("10.00 pcs");

    // Reset filter and verify VOID row appears
    await page.getByRole("button", { name: "Reset Filter" }).click();
    await expect(page.locator("tbody")).toContainText("Sudah di-VOID");
    await expect(page.locator("tbody")).toContainText("Salah hitung opname");

    // 6. Verify /admin/audit-log redirects to /log-aktivitas/pengguna, and Log Perubahan Inventaris has STOK_OPNAME & MUTASI_VOID
    await page.goto(`${BASE_URL}/admin/audit-log`);
    await expect(page).toHaveURL(`${BASE_URL}/log-aktivitas/pengguna`);
    await page.getByRole("link", { name: "Log Perubahan Inventaris" }).first().click();
    await expect(page).toHaveURL(`${BASE_URL}/log-aktivitas/inventaris`);
    await expect(page.locator("tbody")).toContainText("Stok Opname");
    await expect(page.locator("tbody")).toContainText("Void Mutasi");

    // 7. Sign out and sign in as Staf
    await page.getByRole("button", { name: "Keluar", exact: true }).click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);
    await page.getByLabel("Username atau Email").fill("staf_e2e");
    await page.getByLabel("Kata Sandi").fill("StafSandi123!");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/`);

    // 8. Staf visits /mutasi: no Stok Opname tab, no VOID button, can filter history
    await page.goto(`${BASE_URL}/mutasi`);
    await expect(page.getByRole("tab", { name: "Stok Opname" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "VOID" })).toHaveCount(0);
    await page.getByLabel("Filter Jenis").selectOption("VOID");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody")).toContainText("Salah hitung opname");
  });
});
