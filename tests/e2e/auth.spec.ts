import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { runMigrations } from "../../src/db/migrate";
import { roles, storeSettings, users } from "../../src/db/schema";
import { hashPassword } from "../../src/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

const PORT = 3100;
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

test.describe("Authentication & Sign-In/Out E2E", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let serverProc: ChildProcess;

  test.beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-e2e-auth-uploads-"));

    const db = drizzle(testDb.pool);
    const allRoles = await db.select({ id: roles.id, slug: roles.slug }).from(roles);
    const roleMap = Object.fromEntries(allRoles.map((r) => [r.slug, r.id]));
    await db.insert(storeSettings).values({
      businessName: "Toko Auth E2E",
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
      {
        username: "staf_nonaktif",
        email: "nonaktif@e2e.id",
        passwordHash: hashPassword("Nonaktif123!"),
        roleId: roleMap.warehouse_staff,
        isActive: false,
      },
    ]);

    const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
    serverProc = spawn(process.execPath, [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: testDb.connectionString,
        UPLOADS_DIR: uploadsDir,
        AUTH_SECRET: "e2e-auth-secret-value",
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

  test("redirects unauthenticated users to /login, rejects invalid/inactive logins, signs in and signs out", async ({
    page,
  }) => {
    // 1. Unauthenticated visit to / redirects to /login
    await page.goto(`${BASE_URL}/`);
    await expect(page).toHaveURL(`${BASE_URL}/login`);
    await expect(page.getByRole("heading", { name: "Masuk ke Aplikasi Stok" })).toBeVisible();

    // 2. Invalid credentials show Indonesian error
    await page.getByLabel("Username atau Email").fill("admin_e2e");
    await page.getByLabel("Kata Sandi").fill("SalahSandi");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.locator("form [role='alert']")).toContainText("salah");

    // 3. Inactive account shows Indonesian error
    await page.getByLabel("Username atau Email").fill("staf_nonaktif");
    await page.getByLabel("Kata Sandi").fill("Nonaktif123!");
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.locator("form [role='alert']")).toContainText("tidak aktif");

    // 4. Sign in with email as Staf
    await page.getByLabel("Username atau Email").fill("staf@e2e.id");
    await page.getByLabel("Kata Sandi").fill("StafSandi123!");
    await page.getByRole("button", { name: "Masuk" }).click();

    await expect(page).toHaveURL(`${BASE_URL}/`);
    await expect(page.getByTestId("desktop-sidebar").getByText("staf_e2e")).toBeVisible();
    await expect(
      page.getByTestId("desktop-sidebar").getByText("Staf Gudang", { exact: true })
    ).toBeVisible();

    // 5. Sign out from UI
    await page.getByRole("button", { name: "Keluar", exact: true }).click();
    await expect(page).toHaveURL(`${BASE_URL}/login`);

    // 6. Revisiting / redirects back to /login
    await page.goto(`${BASE_URL}/`);
    await expect(page).toHaveURL(`${BASE_URL}/login`);
  });
});
