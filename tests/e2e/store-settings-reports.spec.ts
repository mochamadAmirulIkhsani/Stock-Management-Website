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

const PORT = 3105;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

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

test.describe("Store Settings & Multi-Format Report Exports E2E", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-e2e-t18-uploads-"));

    const db = drizzle(testDb.pool);
    const allRoles = await db.select({ id: roles.id, slug: roles.slug }).from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));
    await db.insert(storeSettings).values({
      businessName: "Toko E2E Awal",
      addressContact: "Jl. Awal E2E",
      setupCompletedAt: new Date(),
    });
    const [adminRow] = await db
      .insert(users)
      .values([
        {
          username: "admin_t18",
          email: "admin18@e2e.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleMap.super_admin,
          isActive: true,
        },
        {
          username: "staf_t18",
          email: "staf18@e2e.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleMap.warehouse_staff,
          isActive: true,
        },
      ])
      .returning();

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [item] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-RPT-01",
        namaBarang: "Buku Kas",
        satuanId: sat.id,
        sisaStok: "15.00",
        stokMinimum: "5.00",
      })
      .returning();

    const [defaultGudang] = await db.select({ id: gudang.id }).from(gudang).limit(1);
    await db.insert(mutasiStok).values({
      gudangId: defaultGudang.id,
      barangId: item.id,
      type: "MASUK",
      quantityDelta: "15.00",
      resultingBalance: "15.00",
      note: "Stok awal E2E",
      dibuatOleh: adminRow.id,
    });

    const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    serverProc = spawn(
      process.execPath,
      [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: testDb.connectionString,
          UPLOADS_DIR: uploadsDir,
          AUTH_SECRET: "e2e-t18-secret-value",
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

  test("Admin updates Store Settings & downloads XLSX/CSV/PDF reports; Staf gets 403", async ({
    page,
  }) => {
    // 1. Login as Admin
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel("Username atau Email").fill("admin_t18");
    await page.getByLabel("Kata Sandi").fill("AdminSandi123!");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/`);

    // 2. Update Store Settings with logo (legacy /admin/settings 308-redirects to /pengaturan/profil-usaha)
    await page.goto(`${BASE_URL}/admin/settings`);
    await expect(page).toHaveURL(`${BASE_URL}/pengaturan/profil-usaha`);
    await page.getByLabel("Nama Usaha").fill("Toko Nusantara Baru");
    await page.getByLabel("Alamat & Catatan Kontak").fill("Jl. Nusantara 99, Jakarta");

    const logoPath = path.join(uploadsDir, "tmp-e2e-logo.png");
    fs.writeFileSync(logoPath, Buffer.from(PNG_1X1_BASE64, "base64"));
    await page.getByLabel(/Logo Usaha/).setInputFiles(logoPath);
    await page.getByRole("button", { name: "Simpan Profil Usaha" }).click();
    await expect(page.getByText("Profil usaha berhasil disimpan.")).toBeVisible();

    // Verify branding updated on Home
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByRole("heading", { name: "Toko Nusantara Baru" })).toBeVisible();

    // 2b. Download compressed DB backup snapshot from Admin Settings UI
    await page.goto(`${BASE_URL}/admin/settings`);
    const backupDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Unduh Backup Database (.sql.gz)" }).click();
    const backupDownload = await backupDownloadPromise;
    expect(backupDownload.suggestedFilename()).toMatch(/^backup-stok-.*\.sql\.gz$/);
    const backupPath = await backupDownload.path();
    expect(backupPath).toBeTruthy();
    expect(fs.statSync(backupPath!).size).toBeGreaterThan(100);

    // 3. Download Sisa Stok reports (.xlsx, .csv, .pdf)
    await page.goto(`${BASE_URL}/barang`);
    await expect(page.getByText("Buku Kas")).toBeVisible();

    for (const [label, ext] of [
      ["Ekspor XLSX", ".xlsx"],
      ["Ekspor CSV", ".csv"],
      ["Ekspor PDF", ".pdf"],
    ] as const) {
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("link", { name: label }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toContain(ext);
      const filePath = await download.path();
      expect(filePath).toBeTruthy();
      expect(fs.statSync(filePath!).size).toBeGreaterThan(20);
    }

    // 4. Download Mutasi Stok PDF report
    await page.goto(`${BASE_URL}/mutasi`);
    const mutasiPdfPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Ekspor PDF" }).click();
    const mutasiPdf = await mutasiPdfPromise;
    expect(mutasiPdf.suggestedFilename()).toContain("laporan-mutasi-stok-");
    expect(mutasiPdf.suggestedFilename()).toContain(".pdf");

    // 5. Logout & login as Staf -> verify 403 / Akses Ditolak
    await page.getByRole("button", { name: "Keluar", exact: true }).click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);

    await page.getByLabel("Username atau Email").fill("staf_t18");
    await page.getByLabel("Kata Sandi").fill("StafSandi123!");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page).toHaveURL(`${BASE_URL}/`);

    await page.goto(`${BASE_URL}/admin/settings`);
    await expect(page.getByRole("heading", { name: "Akses Ditolak" })).toBeVisible();

    const stafSettingsStatus = await page.evaluate(async () => {
      const r = await fetch("/api/admin/store-settings");
      return r.status;
    });
    expect(stafSettingsStatus).toBe(403);

    const stafReportStatus = await page.evaluate(async () => {
      const r = await fetch("/api/reports/sisa-stok?format=csv");
      return r.status;
    });
    expect(stafReportStatus).toBe(403);

    const stafBackupStatus = await page.evaluate(async () => {
      const r = await fetch("/api/admin/backup");
      return r.status;
    });
    expect(stafBackupStatus).toBe(403);
  });
});
