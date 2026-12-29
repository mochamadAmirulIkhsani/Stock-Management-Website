import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { runMigrations } from "@/db/migrate";
import { closePool } from "@/db";
import { GET as getSetupStatus } from "@/app/api/setup/status/route";
import { POST as postSetup } from "@/app/api/setup/route";

describe("Setup API (/api/setup)", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE TABLE store_settings, users, satuan RESTART IDENTITY CASCADE");
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-uploads-test-"));
    process.env.UPLOADS_DIR = uploadsDir;
  });

  afterAll(async () => {
    if (uploadsDir && fs.existsSync(uploadsDir)) {
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
    await closePool();
    await testDb.cleanup();
  });

  it("reports setupCompleted: false when no Admin exists", async () => {
    const res = await getSetupStatus();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ setupCompleted: false });
  });

  it("creates Admin, saves store identity & logo, seeds 8 Indonesian Satuan, and completes setup", async () => {
    const formData = new FormData();
    formData.set("businessName", "Toko Berkah Jaya");
    formData.set("addressContact", "Jl. Merdeka No. 10, Bandung - 08123456789");
    formData.set("username", "admin");
    formData.set("email", "admin@berkahjaya.id");
    formData.set("password", "SandiRahasia123!");
    // 1x1 transparent PNG bytes
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64"
    );
    formData.set("logo", new File([pngBytes], "logo-toko.png", { type: "image/png" }));

    const req = new Request("http://localhost/api/setup", {
      method: "POST",
      body: formData,
    });
    const res = await postSetup(req);
    expect(res.status).toBe(201);

    const storeRows = await testDb.pool.query<{
      business_name: string;
      address_contact: string | null;
      logo_path: string | null;
      setup_completed_at: Date | null;
    }>("SELECT business_name, address_contact, logo_path, setup_completed_at FROM store_settings");
    expect(storeRows.rows).toHaveLength(1);
    expect(storeRows.rows[0].business_name).toBe("Toko Berkah Jaya");
    expect(storeRows.rows[0].address_contact).toBe("Jl. Merdeka No. 10, Bandung - 08123456789");
    expect(storeRows.rows[0].setup_completed_at).not.toBeNull();
    expect(storeRows.rows[0].logo_path).toBeTruthy();

    const savedLogoFile = path.join(uploadsDir, path.basename(storeRows.rows[0].logo_path!));
    expect(fs.existsSync(savedLogoFile)).toBe(true);

    const userRows = await testDb.pool.query<{
      username: string;
      email: string;
      password_hash: string;
      role_slug: string;
      is_active: boolean;
    }>(`
      SELECT u.username, u.email, u.password_hash, r.slug AS role_slug, u.is_active
      FROM users u
      INNER JOIN roles r ON r.id = u.role_id
    `);
    expect(userRows.rows).toHaveLength(1);
    expect(userRows.rows[0]).toMatchObject({
      username: "admin",
      email: "admin@berkahjaya.id",
      role_slug: "super_admin",
      is_active: true,
    });
    expect(userRows.rows[0].password_hash).not.toBe("SandiRahasia123!");
    expect(userRows.rows[0].password_hash.length).toBeGreaterThan(20);

    const satuanRows = await testDb.pool.query<{ name: string }>("SELECT name FROM satuan ORDER BY id");
    expect(satuanRows.rows.map((r) => r.name)).toEqual([
      "pcs",
      "dus",
      "pack",
      "lusin",
      "kg",
      "gram",
      "liter",
      "meter",
    ]);

    const statusRes = await getSetupStatus();
    expect(await statusRes.json()).toEqual({ setupCompleted: true });
  });

  it("rejects invalid setup payload with 400 and leaves database uninitialized", async () => {
    const formData = new FormData();
    formData.set("businessName", "");
    formData.set("username", "ad");
    formData.set("email", "bukan-email");
    formData.set("password", "123");

    const req = new Request("http://localhost/api/setup", {
      method: "POST",
      body: formData,
    });
    const res = await postSetup(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBeTruthy();

    const statusRes = await getSetupStatus();
    expect(await statusRes.json()).toEqual({ setupCompleted: false });
  });

  it("rejects initial Super Admin password that violates default alphanumeric policy with 400", async () => {
    const formData = new FormData();
    formData.set("businessName", "Toko Policy");
    formData.set("username", "admin_policy");
    formData.set("email", "admin@policy.id");
    formData.set("password", "sanditanpaangka");

    const res = await postSetup(
      new Request("http://localhost/api/setup", {
        method: "POST",
        body: formData,
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("huruf dan angka");
  });

  it("permanently locks POST /api/setup (returns 404) once setup is complete", async () => {
    const firstForm = new FormData();
    firstForm.set("businessName", "Toko Pertama");
    firstForm.set("username", "admin1");
    firstForm.set("email", "admin1@toko.id");
    firstForm.set("password", "SandiKuat123!");

    const firstRes = await postSetup(
      new Request("http://localhost/api/setup", { method: "POST", body: firstForm })
    );
    expect(firstRes.status).toBe(201);

    const secondForm = new FormData();
    secondForm.set("businessName", "Toko Penyusup");
    secondForm.set("username", "admin2");
    secondForm.set("email", "admin2@toko.id");
    secondForm.set("password", "SandiKuat456!");

    const secondRes = await postSetup(
      new Request("http://localhost/api/setup", { method: "POST", body: secondForm })
    );
    expect(secondRes.status).toBe(404);

    const userRows = await testDb.pool.query<{ username: string }>("SELECT username FROM users");
    expect(userRows.rows).toHaveLength(1);
    expect(userRows.rows[0].username).toBe("admin1");
  });

  it("allows only one Admin when two POST /api/setup requests race concurrently", async () => {
    const makeReq = (suffix: string) => {
      const fd = new FormData();
      fd.set("businessName", `Toko ${suffix}`);
      fd.set("username", `admin_${suffix}`);
      fd.set("email", `admin_${suffix}@toko.id`);
      fd.set("password", "SandiKuat123!");
      return postSetup(new Request("http://localhost/api/setup", { method: "POST", body: fd }));
    };

    const [resA, resB] = await Promise.all([makeReq("a"), makeReq("b")]);
    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 404]);

    const userCount = await testDb.pool.query<{ count: string }>("SELECT COUNT(*) FROM users");
    expect(Number(userCount.rows[0].count)).toBe(1);
  });
});
