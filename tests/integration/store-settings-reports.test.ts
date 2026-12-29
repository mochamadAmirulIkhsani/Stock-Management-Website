import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { runMigrations } from "@/db/migrate";
import { closePool } from "@/db";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import {
  GET as getStoreSettings,
  PATCH as patchStoreSettings,
} from "@/app/api/admin/store-settings/route";
import { GET as getUploadedFile } from "@/app/api/uploads/[filename]/route";
import { GET as getSisaStokReport } from "@/app/api/reports/sisa-stok/route";
import { GET as getMutasiStokReport } from "@/app/api/reports/mutasi-stok/route";

const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

describe("Store Settings & Multi-Format Reports (#18)", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let adminId: number;
  let stafId: number;
  let adminCookie: string;
  let stafCookie: string;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-ticket-18";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    if (uploadsDir && fs.existsSync(uploadsDir)) {
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-t18-uploads-"));
    process.env.UPLOADS_DIR = uploadsDir;

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");
    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('admin18', 'admin18@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    adminId = adminRes.rows[0].id;

    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('staf18', 'staf18@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    stafId = stafRes.rows[0].id;

    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(adminId, 1)}`;
    stafCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(stafId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('Toko Awal', 'Jl. Awal No. 1', NULL, NOW())`
    );
  });

  afterAll(async () => {
    if (uploadsDir && fs.existsSync(uploadsDir)) {
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    }
    await closePool();
    await testDb.cleanup();
  });

  describe("Store Settings (/api/admin/store-settings & /api/uploads/[filename])", () => {
    it("rejects unauthenticated (401) and Staf (403) requests", async () => {
      const unauthRes = await getStoreSettings(
        new Request("http://localhost/api/admin/store-settings")
      );
      expect(unauthRes.status).toBe(401);

      const stafGetRes = await getStoreSettings(
        new Request("http://localhost/api/admin/store-settings", {
          headers: { cookie: stafCookie },
        })
      );
      expect(stafGetRes.status).toBe(403);

      const formData = new FormData();
      formData.set("businessName", "Toko Bajakan");
      const stafPatchRes = await patchStoreSettings(
        new Request("http://localhost/api/admin/store-settings", {
          method: "PATCH",
          headers: { cookie: stafCookie },
          body: formData,
        })
      );
      expect(stafPatchRes.status).toBe(403);
    });

    it("allows Admin to get and update businessName, addressContact, and logo on uploads volume, logging SETTINGS_UPDATE", async () => {
      const getRes = await getStoreSettings(
        new Request("http://localhost/api/admin/store-settings", {
          headers: { cookie: adminCookie },
        })
      );
      expect(getRes.status).toBe(200);
      const initial = await getRes.json();
      expect(initial.businessName).toBe("Toko Awal");

      const pngBytes = Buffer.from(PNG_1X1_BASE64, "base64");
      const formData = new FormData();
      formData.set("businessName", "UD Maju Sentosa");
      formData.set("addressContact", "Jl. Sudirman No. 88, Surabaya | 0812-9999-0000");
      formData.set("logo", new File([pngBytes], "logo-baru.png", { type: "image/png" }));

      const patchRes = await patchStoreSettings(
        new Request("http://localhost/api/admin/store-settings", {
          method: "PATCH",
          headers: { cookie: adminCookie },
          body: formData,
        })
      );
      expect(patchRes.status).toBe(200);
      const updated = await patchRes.json();
      expect(updated.businessName).toBe("UD Maju Sentosa");
      expect(updated.addressContact).toBe("Jl. Sudirman No. 88, Surabaya | 0812-9999-0000");
      expect(updated.logoPath).toMatch(/^\/api\/uploads\/store-logo-\d+\.png$/);

      const filename = path.basename(updated.logoPath);
      expect(fs.existsSync(path.join(uploadsDir, filename))).toBe(true);

      // Verify /api/uploads/[filename] serves the uploaded image
      const uploadRes = await getUploadedFile(
        new Request(`http://localhost/api/uploads/${filename}`),
        { params: Promise.resolve({ filename }) }
      );
      expect(uploadRes.status).toBe(200);
      expect(uploadRes.headers.get("content-type")).toBe("image/png");
      const servedBuf = Buffer.from(await uploadRes.arrayBuffer());
      expect(servedBuf.equals(pngBytes)).toBe(true);

      // Verify SETTINGS_UPDATE in audit_log
      const auditRows = await testDb.pool.query<{
        action: string;
        actor_username: string;
        details: string | null;
      }>("SELECT action, actor_username, details FROM audit_log ORDER BY id DESC");
      expect(auditRows.rows).toHaveLength(1);
      expect(auditRows.rows[0].action).toBe("SETTINGS_UPDATE");
      expect(auditRows.rows[0].actor_username).toBe("admin18");
      expect(auditRows.rows[0].details).toContain("UD Maju Sentosa");
    });
  });

  describe("Sisa Stok Report Exports (/api/reports/sisa-stok)", () => {
    beforeEach(async () => {
      const satRes = await testDb.pool.query<{ id: number }>(
        "INSERT INTO satuan (name) VALUES ('pcs') RETURNING id"
      );
      const katRes = await testDb.pool.query<{ id: number }>(
        "INSERT INTO kategori (name) VALUES ('ATK') RETURNING id"
      );
      const satId = satRes.rows[0].id;
      const katId = katRes.rows[0].id;

      await testDb.pool.query(
        `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
         VALUES
           ('SKU-AMAN', 'Kertas A4', $1, $2, 50.00, 10.00, false),
           ('SKU-TIPIS', 'Pulpen Hitam', $1, $2, 3.00, 5.00, false),
           ('SKU-ARSIP', 'Map Lama', $1, $2, 10.00, 2.00, true)`,
        [katId, satId]
      );
    });

    it("rejects unauthenticated (401), Staf (403), and invalid format (400)", async () => {
      const unauth = await getSisaStokReport(
        new Request("http://localhost/api/reports/sisa-stok?format=csv")
      );
      expect(unauth.status).toBe(401);

      const stafRes = await getSisaStokReport(
        new Request("http://localhost/api/reports/sisa-stok?format=csv", {
          headers: { cookie: stafCookie },
        })
      );
      expect(stafRes.status).toBe(403);

      const badFmt = await getSisaStokReport(
        new Request("http://localhost/api/reports/sisa-stok?format=docx", {
          headers: { cookie: adminCookie },
        })
      );
      expect(badFmt.status).toBe(400);
    });

    it("exports filtered Sisa Stok in CSV, XLSX, and white-label PDF with logo", async () => {
      // Upload a logo & set store identity first
      const pngBytes = Buffer.from(PNG_1X1_BASE64, "base64");
      const formData = new FormData();
      formData.set("businessName", "Toko Putih Bersih");
      formData.set("addressContact", "Jl. Asia Afrika 12, Bandung | 022-5551234");
      formData.set("logo", new File([pngBytes], "logo.png", { type: "image/png" }));
      await patchStoreSettings(
        new Request("http://localhost/api/admin/store-settings", {
          method: "PATCH",
          headers: { cookie: adminCookie },
          body: formData,
        })
      );

      // 1. CSV with status=menipis filter
      const csvRes = await getSisaStokReport(
        new Request("http://localhost/api/reports/sisa-stok?format=csv&status=menipis", {
          headers: { cookie: adminCookie },
        })
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get("content-type")).toContain("text/csv");
      expect(csvRes.headers.get("content-disposition")).toMatch(/laporan-sisa-stok-.*\.csv/);
      const csvBuf = Buffer.from(await csvRes.arrayBuffer());
      expect(csvBuf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
      const csvText = csvBuf.toString("utf8");
      expect(csvText).toContain("Kode SKU,Nama Barang,Kategori,Satuan,Sisa Stok,Stok Minimum,Status");
      expect(csvText).toContain("SKU-TIPIS");
      expect(csvText).toContain("Pulpen Hitam");
      expect(csvText).not.toContain("SKU-AMAN");
      expect(csvText).not.toContain("SKU-ARSIP");

      // 2. XLSX (unfiltered active items)
      const xlsxRes = await getSisaStokReport(
        new Request("http://localhost/api/reports/sisa-stok?format=xlsx", {
          headers: { cookie: adminCookie },
        })
      );
      expect(xlsxRes.status).toBe(200);
      expect(xlsxRes.headers.get("content-type")).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      expect(xlsxRes.headers.get("content-disposition")).toMatch(/laporan-sisa-stok-.*\.xlsx/);

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsxRes.arrayBuffer());
      const sheet = wb.getWorksheet("Sisa Stok");
      expect(sheet).toBeDefined();
      const allCellTexts: string[] = [];
      sheet!.eachRow((row) => {
        row.eachCell((cell) => {
          allCellTexts.push(String(cell.value ?? ""));
        });
      });
      const joined = allCellTexts.join(" | ");
      expect(joined).toContain("Toko Putih Bersih");
      expect(joined).toContain("SKU-AMAN");
      expect(joined).toContain("SKU-TIPIS");
      expect(joined).not.toContain("SKU-ARSIP");

      // 3. White-label PDF
      const pdfRes = await getSisaStokReport(
        new Request("http://localhost/api/reports/sisa-stok?format=pdf", {
          headers: { cookie: adminCookie },
        })
      );
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
      expect(pdfRes.headers.get("content-disposition")).toMatch(/laporan-sisa-stok-.*\.pdf/);
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
      expect(pdfBuf.length).toBeGreaterThan(1000);
    });
  });

  describe("Mutasi Stok Report Exports (/api/reports/mutasi-stok)", () => {
    let barangIdA: number;
    let barangIdB: number;

    beforeEach(async () => {
      const satRes = await testDb.pool.query<{ id: number }>(
        "INSERT INTO satuan (name) VALUES ('pcs') RETURNING id"
      );
      const satId = satRes.rows[0].id;
      const bRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum)
         VALUES
           ('SKU-M1', 'Buku Tulis', $1, 20.00, 5.00),
           ('SKU-M2', 'Penghapus', $1, 10.00, 2.00)
         RETURNING id`,
        [satId]
      );
      barangIdA = bRes.rows[0].id;
      barangIdB = bRes.rows[1].id;

      await testDb.pool.query(
        `INSERT INTO mutasi_stok (gudang_id, barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh, created_at)
         VALUES
           ((SELECT id FROM gudang WHERE is_default = true LIMIT 1), $1, 'MASUK', 25.00, 25.00, 'Stok awal buku', $3, '2026-01-10T08:00:00Z'),
           ((SELECT id FROM gudang WHERE is_default = true LIMIT 1), $1, 'KELUAR', -5.00, 20.00, 'Penjualan buku', $4, '2026-01-12T08:00:00Z'),
           ((SELECT id FROM gudang WHERE is_default = true LIMIT 1), $2, 'MASUK', 10.00, 10.00, 'Stok awal penghapus', $3, '2026-01-15T08:00:00Z')`,
        [barangIdA, barangIdB, adminId, stafId]
      );
    });

    it("rejects Staf (403) and exports filtered Mutasi Stok in CSV, XLSX, and white-label PDF", async () => {
      const stafRes = await getMutasiStokReport(
        new Request("http://localhost/api/reports/mutasi-stok?format=csv", {
          headers: { cookie: stafCookie },
        })
      );
      expect(stafRes.status).toBe(403);

      // Filtered CSV: type=KELUAR & dibuatOleh=stafId
      const csvRes = await getMutasiStokReport(
        new Request(
          `http://localhost/api/reports/mutasi-stok?format=csv&type=KELUAR&dibuatOleh=${stafId}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get("content-disposition")).toMatch(/laporan-mutasi-stok-.*\.csv/);
      const csvText = await csvRes.text();
      expect(csvText).toContain("Penjualan buku");
      expect(csvText).toContain("SKU-M1");
      expect(csvText).not.toContain("Stok awal buku");
      expect(csvText).not.toContain("Stok awal penghapus");

      // Filtered XLSX: startDate=2026-01-11&endDate=2026-01-13
      const xlsxRes = await getMutasiStokReport(
        new Request(
          "http://localhost/api/reports/mutasi-stok?format=xlsx&startDate=2026-01-11&endDate=2026-01-13",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(xlsxRes.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsxRes.arrayBuffer());
      const sheet = wb.getWorksheet("Mutasi Stok");
      expect(sheet).toBeDefined();
      const texts: string[] = [];
      sheet!.eachRow((r) => r.eachCell((c) => texts.push(String(c.value ?? ""))));
      const joined = texts.join(" | ");
      expect(joined).toContain("Penjualan buku");
      expect(joined).not.toContain("Stok awal buku");

      // White-label PDF with logo
      const pngBytes = Buffer.from(PNG_1X1_BASE64, "base64");
      const formData = new FormData();
      formData.set("businessName", "Toko Mutasi Jaya");
      formData.set("addressContact", "Jl. Diponegoro 5, Semarang");
      formData.set("logo", new File([pngBytes], "logo.png", { type: "image/png" }));
      await patchStoreSettings(
        new Request("http://localhost/api/admin/store-settings", {
          method: "PATCH",
          headers: { cookie: adminCookie },
          body: formData,
        })
      );

      const pdfRes = await getMutasiStokReport(
        new Request(
          `http://localhost/api/reports/mutasi-stok?format=pdf&barangId=${barangIdA}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
      expect(pdfBuf.length).toBeGreaterThan(1000);
    });
  });
});
