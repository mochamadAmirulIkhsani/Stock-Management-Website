import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { runMigrations } from "@/db/migrate";
import { closePool } from "@/db";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { GET as getSisaStokReport } from "@/app/api/laporan/sisa-stok/route";
import { GET as getMutasiStokReport } from "@/app/api/laporan/mutasi-stok/route";
import { GET as getGudangReport } from "@/app/api/laporan/gudang/route";
import { GET as getStokOpnameReport } from "@/app/api/laporan/stok-opname/route";
import { GET as getStokOpnameDetailReport } from "@/app/api/laporan/stok-opname/[id]/route";

describe("M5.2 — Uniform Export Guardrails & 4 Inventory Reports (#68)", () => {
  let testDb: TestDatabase;
  let adminId: number;
  let managerId: number;
  let staffId: number;
  let viewOnlyUserId: number;
  let adminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let viewOnlyCookie: string;

  let gudangUtamaId: number;
  let gudangCabangId: number;
  let zonaAId: number;
  let lokasiA1Id: number;
  let lokasiA2Id: number;
  let kategoriAtkId: number;
  let merekPilotId: number;
  let satuanPcsId: number;
  let barangAmanId: number;
  let barangTipisId: number;
  let barangHabisId: number;
  let barangArsipId: number;
  let opnameSelesaiId: number;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-m5-2-reports";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE
        stok_opname_items, stok_opname,
        transfer_stok_items, transfer_stok,
        mutasi_stok, stok_gudang,
        lokasi_gudang, zona_gudang,
        barang, kategori, merek, satuan,
        store_settings, audit_log, users
       RESTART IDENTITY CASCADE`
    );
    await testDb.pool.query(`DELETE FROM gudang WHERE is_default = false`);
    await testDb.pool.query(`DELETE FROM roles WHERE is_system = false`);

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");

    // Custom role: laporan_inventaris:view ONLY (no laporan:export, no valuasi_stok:view)
    const customRoleRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO roles (slug, name, description, is_system)
       VALUES ('laporan_view_only', 'Peninjau Laporan', 'Hanya lihat laporan inventaris', false)
       RETURNING id`
    );
    await testDb.pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions WHERE code = 'laporan_inventaris:view'`,
      [customRoleRes.rows[0].id]
    );

    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('admin_m5', 'admin_m5@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    adminId = adminRes.rows[0].id;

    const mgrRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('mgr_m5', 'mgr_m5@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_manager]
    );
    managerId = mgrRes.rows[0].id;

    const staffRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('staf_m5', 'staf_m5@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    staffId = staffRes.rows[0].id;

    const voRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('viewonly_m5', 'viewonly_m5@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, customRoleRes.rows[0].id]
    );
    viewOnlyUserId = voRes.rows[0].id;

    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(adminId, 1)}`;
    managerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(managerId, 1)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staffId, 1)}`;
    viewOnlyCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(viewOnlyUserId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('PT Gudang Nusantara', 'Jl. Merdeka 10, Jakarta', NULL, NOW())`
    );

    // Warehouses, Zones, Locations
    const defG = await testDb.pool.query<{ id: number }>(
      `SELECT id FROM gudang WHERE is_default = true LIMIT 1`
    );
    gudangUtamaId = defG.rows[0].id;
    await testDb.pool.query(
      `UPDATE gudang SET kapasitas_maks_unit = 100.00 WHERE id = $1`,
      [gudangUtamaId]
    );

    const cabG = await testDb.pool.query<{ id: number }>(
      `INSERT INTO gudang (kode_gudang, nama_gudang, kapasitas_maks_unit, is_default, is_archived)
       VALUES ('GDG-02', 'Gudang Cabang Timur', 200.00, false, false)
       RETURNING id`
    );
    gudangCabangId = cabG.rows[0].id;

    const zRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO zona_gudang (gudang_id, kode_zona, nama_zona, kapasitas_maks_unit)
       VALUES ($1, 'ZN-A', 'Zona Depan', 80.00)
       RETURNING id`,
      [gudangUtamaId]
    );
    zonaAId = zRes.rows[0].id;

    const loc1Res = await testDb.pool.query<{ id: number }>(
      `INSERT INTO lokasi_gudang (gudang_id, zona_id, kode_lokasi, nama_lokasi)
       VALUES ($1, $2, 'RAK-A1', 'Rak A Baris 1')
       RETURNING id`,
      [gudangUtamaId, zonaAId]
    );
    lokasiA1Id = loc1Res.rows[0].id;

    const loc2Res = await testDb.pool.query<{ id: number }>(
      `INSERT INTO lokasi_gudang (gudang_id, zona_id, kode_lokasi, nama_lokasi)
       VALUES ($1, $2, 'RAK-A2', 'Rak A Baris 2')
       RETURNING id`,
      [gudangUtamaId, zonaAId]
    );
    lokasiA2Id = loc2Res.rows[0].id;

    // Master data
    const satRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    satuanPcsId = satRes.rows[0].id;

    const katRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('ATK') RETURNING id`
    );
    kategoriAtkId = katRes.rows[0].id;

    const mrkRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO merek (name) VALUES ('Pilot') RETURNING id`
    );
    merekPilotId = mrkRes.rows[0].id;

    const bRes = await testDb.pool.query<{ id: number; kode_sku: string }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, merek_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES
         ('SKU-AMAN', 'Kertas A4', $1, $2, $3, 50.00, 10.00, false),
         ('SKU-TIPIS', 'Pulpen Gel', $1, $2, $3, 4.00, 5.00, false),
         ('SKU-HABIS', 'Spidol Papan', $1, NULL, $3, 0.00, 3.00, false),
         ('SKU-ARSIP', 'Map Lama', $1, NULL, $3, 10.00, 2.00, true)
       RETURNING id, kode_sku`,
      [kategoriAtkId, merekPilotId, satuanPcsId]
    );
    barangAmanId = bRes.rows.find((r) => r.kode_sku === "SKU-AMAN")!.id;
    barangTipisId = bRes.rows.find((r) => r.kode_sku === "SKU-TIPIS")!.id;
    barangHabisId = bRes.rows.find((r) => r.kode_sku === "SKU-HABIS")!.id;
    barangArsipId = bRes.rows.find((r) => r.kode_sku === "SKU-ARSIP")!.id;

    // stok_gudang rows
    await testDb.pool.query(
      `INSERT INTO stok_gudang (gudang_id, barang_id, sisa_stok, biaya_rata_rata, nilai_persediaan, stok_minimum, lokasi_id)
       VALUES
         ($1, $3, 30.00, 10000.0000, 300000.00, 10.00, $7),
         ($2, $3, 20.00, 12000.0000, 240000.00, 25.00, NULL),
         ($1, $4, 4.00, 5000.0000, 20000.00, 5.00, $7),
         ($1, $5, 0.00, 0.0000, 0.00, 3.00, NULL),
         ($1, $6, 10.00, 2000.0000, 20000.00, 2.00, NULL)`,
      [
        gudangUtamaId,
        gudangCabangId,
        barangAmanId,
        barangTipisId,
        barangHabisId,
        barangArsipId,
        lokasiA1Id,
      ]
    );

    // Transfer in transit (GDG Utama -> GDG Cabang)
    await testDb.pool.query(
      `INSERT INTO transfer_stok (document_number, source_gudang_id, dest_gudang_id, mode, status, created_by)
       VALUES ('TRF-202604-0001', $1, $2, 'DUA_TAHAP', 'DALAM_PERJALANAN', $3)`,
      [gudangUtamaId, gudangCabangId, adminId]
    );

    // Mutasi Stok rows (modern + Legacy v1)
    const mOpnRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO mutasi_stok (
         gudang_id, barang_id, type, quantity_delta, resulting_balance,
         unit_cost, total_cost_delta, resulting_unit_cost, resulting_total_value,
         note, document_number, document_type, dibuat_oleh, created_at
       )
       VALUES
         ($1, $2, 'MASUK', 30.00, 30.00, 10000.0000, 300000.00, 10000.0000, 300000.00, 'Penerimaan awal', 'INB-202604-0001', 'BARANG_MASUK', $4, NOW() - INTERVAL '2 days'),
         ($1, $3, 'KELUAR', -1.00, 4.00, 5000.0000, -5000.00, 5000.0000, 20000.00, 'Pengeluaran lama v1', NULL, NULL, $5, NOW() - INTERVAL '1 day'),
         ($1, $3, 'OPNAME', -2.00, 4.00, 5000.0000, -10000.00, 5000.0000, 20000.00, 'Selisih opname', 'OPN-202604-0001', 'STOK_OPNAME', $4, NOW() - INTERVAL '12 hours')
       RETURNING id`,
      [gudangUtamaId, barangAmanId, barangTipisId, adminId, managerId]
    );
    const opnameMutasiId = mOpnRes.rows[2].id;

    // Stok Opname session + items
    const opnRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO stok_opname (
         document_number, gudang_id, status, notes, dibuat_oleh, difinalisasi_oleh, snapshot_at, finalized_at
       )
       VALUES ('OPN-202604-0001', $1, 'SELESAI', 'Opname bulanan', $2, $3, NOW() - INTERVAL '1 day', NOW() - INTERVAL '12 hours')
       RETURNING id`,
      [gudangUtamaId, adminId, managerId]
    );
    opnameSelesaiId = opnRes.rows[0].id;

    await testDb.pool.query(
      `INSERT INTO stok_opname_items (
         stok_opname_id, barang_id, lokasi_id, system_stok_snapshot, counted_stok, variance, unit_cost, notes, mutasi_stok_id
       )
       VALUES
         ($1, $2, $4, 30.00, 30.00, 0.00, 10000.0000, 'Sesuai', NULL),
         ($1, $3, $4, 6.00, 4.00, -2.00, 5000.0000, 'Kurang 2 pcs', $5)`,
      [opnameSelesaiId, barangAmanId, barangTipisId, lokasiA1Id, opnameMutasiId]
    );
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  describe("1. Laporan Sisa Stok (/api/laporan/sisa-stok) & Export Guardrails", () => {
    it("enforces 401 unauthenticated, 403 without laporan_inventaris:view, 403 on export without laporan:export, and 400 on invalid format", async () => {
      const unauth = await getSisaStokReport(
        new Request("http://localhost/api/laporan/sisa-stok")
      );
      expect(unauth.status).toBe(401);

      const staffRes = await getSisaStokReport(
        new Request("http://localhost/api/laporan/sisa-stok", {
          headers: { cookie: staffCookie },
        })
      );
      expect(staffRes.status).toBe(403);

      // View-only user can preview JSON (canExport=false) but gets 403 on export
      const voJson = await getSisaStokReport(
        new Request("http://localhost/api/laporan/sisa-stok", {
          headers: { cookie: viewOnlyCookie },
        })
      );
      expect(voJson.status).toBe(200);
      const voBody = await voJson.json();
      expect(voBody.meta.canExport).toBe(false);

      const voExport = await getSisaStokReport(
        new Request("http://localhost/api/laporan/sisa-stok?format=csv", {
          headers: { cookie: viewOnlyCookie },
        })
      );
      expect(voExport.status).toBe(403);

      const badFmt = await getSisaStokReport(
        new Request("http://localhost/api/laporan/sisa-stok?format=docx", {
          headers: { cookie: adminCookie },
        })
      );
      expect(badFmt.status).toBe(400);
    });

    it("supports Per Gudang vs Ringkasan Global toggle, filters, pagination, and KPI summary", async () => {
      // Per Gudang: SKU-AMAN is Aman in GDG Utama (30 > 10) and Menipis in GDG Cabang (20 <= 25)
      const perGRes = await getSisaStokReport(
        new Request(
          `http://localhost/api/laporan/sisa-stok?mode=per_gudang&gudangId=${gudangCabangId}&status=menipis`,
          { headers: { cookie: managerCookie } }
        )
      );
      expect(perGRes.status).toBe(200);
      const perG = await perGRes.json();
      expect(perG.mode).toBe("per_gudang");
      expect(perG.items).toHaveLength(1);
      expect(perG.items[0].kodeSku).toBe("SKU-AMAN");
      expect(perG.items[0].status).toBe("Menipis");
      expect(perG.items[0].gudangLabel).toContain("GDG-02");

      // Ringkasan Global with pagination
      const globalRes = await getSisaStokReport(
        new Request(
          `http://localhost/api/laporan/sisa-stok?mode=global&kategoriId=${kategoriAtkId}&page=1&pageSize=2`,
          { headers: { cookie: managerCookie } }
        )
      );
      expect(globalRes.status).toBe(200);
      const globalBody = await globalRes.json();
      expect(globalBody.mode).toBe("global");
      expect(globalBody.items).toHaveLength(2);
      expect(globalBody.pagination.total).toBe(3); // 3 active items (archived excluded by default)
      expect(globalBody.pagination.totalPages).toBe(2);
      expect(globalBody.summary.jumlahMenipis).toBe(1);
      expect(globalBody.summary.jumlahHabis).toBe(1);

      // Archived filter
      const arsipRes = await getSisaStokReport(
        new Request(
          "http://localhost/api/laporan/sisa-stok?mode=global&arsip=diarsipkan",
          { headers: { cookie: managerCookie } }
        )
      );
      expect(arsipRes.status).toBe(200);
      const arsipBody = await arsipRes.json();
      expect(arsipBody.items).toHaveLength(1);
      expect(arsipBody.items[0].kodeSku).toBe("SKU-ARSIP");
      expect(arsipBody.items[0].status).toBe("Diarsipkan");
    });

    it("exports CSV (UTF-8 BOM, raw numbers), XLSX (raw numbers), and white-label PDF, and returns 422 when PDF exceeds 2,000 rows", async () => {
      // CSV
      const csvRes = await getSisaStokReport(
        new Request(
          "http://localhost/api/laporan/sisa-stok?mode=per_gudang&format=csv",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(csvRes.status).toBe(200);
      const csvBuf = Buffer.from(await csvRes.arrayBuffer());
      expect(csvBuf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
      const csvText = csvBuf.toString("utf8");
      expect(csvText).toContain(
        "Kode SKU,Nama Barang,Kategori,Merek,Satuan,Gudang,Sisa Stok,Stok Minimum,Status"
      );
      expect(csvText).not.toContain("Rp ");

      // XLSX
      const xlsxRes = await getSisaStokReport(
        new Request(
          "http://localhost/api/laporan/sisa-stok?mode=global&format=xlsx",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(xlsxRes.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsxRes.arrayBuffer());
      const sheet = wb.getWorksheet("Sisa Stok Global");
      expect(sheet).toBeDefined();
      // Header is row 5, data starts row 6; Sisa Stok is col 6 (raw numeric)
      const dataRow = sheet!.getRow(6);
      expect(typeof dataRow.getCell(6).value).toBe("number");

      // PDF (small dataset succeeds)
      const pdfRes = await getSisaStokReport(
        new Request(
          "http://localhost/api/laporan/sisa-stok?mode=global&format=pdf",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

      // Insert 2,001 barang rows to verify PDF 2,000-row hard cap returns HTTP 422
      await testDb.pool.query(
        `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum, is_archived)
         SELECT 'BULK-' || g, 'Barang Massal ' || g, $1, 1.00, 0.00, false
         FROM generate_series(1, 2001) AS g`,
        [satuanPcsId]
      );

      const cappedPdfRes = await getSisaStokReport(
        new Request(
          "http://localhost/api/laporan/sisa-stok?mode=global&format=pdf",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(cappedPdfRes.status).toBe(422);
      const cappedBody = await cappedPdfRes.json();
      expect(cappedBody.error).toContain("2.000");
      expect(cappedBody.error).toContain("CSV/XLSX");

      // CSV still works with batched reads (> 2,000 rows)
      const bulkCsvRes = await getSisaStokReport(
        new Request(
          "http://localhost/api/laporan/sisa-stok?mode=global&format=csv",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(bulkCsvRes.status).toBe(200);
      const bulkCsvText = await bulkCsvRes.text();
      expect(bulkCsvText).toContain("BULK-2001");
    });
  });

  describe("2. Laporan Mutasi Stok (/api/laporan/mutasi-stok)", () => {
    it("filters Legacy v1 rows & types and strictly omits valuation columns without valuasi_stok:view", async () => {
      // Legacy v1 filter
      const legacyRes = await getMutasiStokReport(
        new Request("http://localhost/api/laporan/mutasi-stok?type=LEGACY_V1", {
          headers: { cookie: adminCookie },
        })
      );
      expect(legacyRes.status).toBe(200);
      const legacyBody = await legacyRes.json();
      expect(legacyBody.items).toHaveLength(1);
      expect(legacyBody.items[0].nomorDokumenDisplay).toBe("Legacy v1");
      expect(legacyBody.items[0].isLegacyV1).toBe(true);
      expect(legacyBody.items[0].unitCost).toBe("5000.0000");
      expect(legacyBody.summary.totalPerubahanNilai).toBe("-5000.00");

      // Warehouse manager (no valuasi_stok:view) NEVER receives valuation fields
      const mgrJsonRes = await getMutasiStokReport(
        new Request("http://localhost/api/laporan/mutasi-stok", {
          headers: { cookie: managerCookie },
        })
      );
      expect(mgrJsonRes.status).toBe(200);
      const mgrBody = await mgrJsonRes.json();
      expect(mgrBody.meta.includeValuation).toBe(false);
      expect(mgrBody.items.length).toBeGreaterThanOrEqual(3);
      expect("unitCost" in mgrBody.items[0]).toBe(false);
      expect("totalCostDelta" in mgrBody.items[0]).toBe(false);
      expect("totalPerubahanNilai" in mgrBody.summary).toBe(false);

      // Manager CSV omits Biaya Satuan & Perubahan Nilai
      const mgrCsvRes = await getMutasiStokReport(
        new Request("http://localhost/api/laporan/mutasi-stok?format=csv", {
          headers: { cookie: managerCookie },
        })
      );
      expect(mgrCsvRes.status).toBe(200);
      const mgrCsvText = await mgrCsvRes.text();
      expect(mgrCsvText).not.toContain("Biaya Satuan");
      expect(mgrCsvText).not.toContain("Perubahan Nilai");

      // Admin CSV includes Biaya Satuan & Perubahan Nilai as raw numbers (no "Rp ")
      const adminCsvRes = await getMutasiStokReport(
        new Request("http://localhost/api/laporan/mutasi-stok?format=csv", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminCsvRes.status).toBe(200);
      const adminCsvText = await adminCsvRes.text();
      expect(adminCsvText).toContain("Biaya Satuan");
      expect(adminCsvText).toContain("Perubahan Nilai");
      expect(adminCsvText).toContain("300000");
      expect(adminCsvText).not.toContain("Rp ");

      // Admin XLSX & PDF
      const adminXlsxRes = await getMutasiStokReport(
        new Request("http://localhost/api/laporan/mutasi-stok?format=xlsx", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminXlsxRes.status).toBe(200);

      const adminPdfRes = await getMutasiStokReport(
        new Request("http://localhost/api/laporan/mutasi-stok?format=pdf", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminPdfRes.status).toBe(200);
      expect(
        Buffer.from(await adminPdfRes.arrayBuffer()).subarray(0, 5).toString("ascii")
      ).toBe("%PDF-");
    });
  });

  describe("3. Laporan Gudang (/api/laporan/gudang)", () => {
    it("aggregates warehouse stock, locations, zones, in-transit transfers, and redacts valuation without valuasi_stok:view", async () => {
      const adminRes = await getGudangReport(
        new Request("http://localhost/api/laporan/gudang", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminRes.status).toBe(200);
      const adminBody = await adminRes.json();
      expect(adminBody.items).toHaveLength(2);

      const utama = adminBody.items.find(
        (g: { gudangId: number }) => g.gudangId === gudangUtamaId
      );
      expect(utama).toBeDefined();
      expect(utama.jumlahBarangBerstok).toBe(3); // AMAN(30), TIPIS(4), ARSIP(10)
      expect(utama.totalKuantitasUnit).toBe("44.00");
      expect(utama.lokasiTerisi).toBe(1);
      expect(utama.totalLokasi).toBe(2);
      expect(utama.utilisasiKapasitasPct).toBe(44);
      expect(utama.transferKeluarDalamPerjalanan).toBe(1);
      expect(utama.transferMasukDalamPerjalanan).toBe(0);
      expect(utama.totalValuasiStok).toBe("340000.00");
      expect(utama.zones).toHaveLength(1);
      expect(utama.locations).toHaveLength(2);
      expect(adminBody.summary.totalValuasiStok).toBe("580000.00");

      const cabang = adminBody.items.find(
        (g: { gudangId: number }) => g.gudangId === gudangCabangId
      );
      expect(cabang.transferMasukDalamPerjalanan).toBe(1);

      // Warehouse manager: no Total Valuasi Stok in JSON or CSV
      const mgrRes = await getGudangReport(
        new Request("http://localhost/api/laporan/gudang", {
          headers: { cookie: managerCookie },
        })
      );
      expect(mgrRes.status).toBe(200);
      const mgrBody = await mgrRes.json();
      expect("totalValuasiStok" in mgrBody.items[0]).toBe(false);
      expect("totalValuasiStok" in mgrBody.summary).toBe(false);

      const mgrCsvRes = await getGudangReport(
        new Request("http://localhost/api/laporan/gudang?format=csv", {
          headers: { cookie: managerCookie },
        })
      );
      expect(mgrCsvRes.status).toBe(200);
      const mgrCsvText = await mgrCsvRes.text();
      expect(mgrCsvText).not.toContain("Total Valuasi Stok");

      // Admin CSV & PDF
      const adminCsvRes = await getGudangReport(
        new Request("http://localhost/api/laporan/gudang?format=csv", {
          headers: { cookie: adminCookie },
        })
      );
      const adminCsvText = await adminCsvRes.text();
      expect(adminCsvText).toContain("Total Valuasi Stok (IDR)");
      expect(adminCsvText).toContain("340000");
      expect(adminCsvText).not.toContain("Rp ");

      const adminPdfRes = await getGudangReport(
        new Request("http://localhost/api/laporan/gudang?format=pdf", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminPdfRes.status).toBe(200);
      expect(
        Buffer.from(await adminPdfRes.arrayBuffer()).subarray(0, 5).toString("ascii")
      ).toBe("%PDF-");
    });
  });

  describe("4. Laporan Stok Opname (/api/laporan/stok-opname & /[id])", () => {
    it("returns session summaries, line-level drill-down, exports, and redacts valuation without valuasi_stok:view", async () => {
      // Admin summary
      const adminRes = await getStokOpnameReport(
        new Request("http://localhost/api/laporan/stok-opname?status=SELESAI", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminRes.status).toBe(200);
      const adminBody = await adminRes.json();
      expect(adminBody.items).toHaveLength(1);
      const sess = adminBody.items[0];
      expect(sess.documentNumber).toBe("OPN-202604-0001");
      expect(sess.jumlahBarangDihitung).toBe(2);
      expect(sess.jumlahBarangBerselisih).toBe(1);
      expect(sess.totalSelisih).toBe("-2.00");
      expect(sess.dampakNilaiIdr).toBe("-10000.00");
      expect(sess.pembuatDanFinalisator).toBe("admin_m5 / mgr_m5");
      expect(adminBody.summary.totalDampakNilai).toBe("-10000.00");

      // Manager summary redacts dampakNilaiIdr
      const mgrRes = await getStokOpnameReport(
        new Request("http://localhost/api/laporan/stok-opname", {
          headers: { cookie: managerCookie },
        })
      );
      const mgrBody = await mgrRes.json();
      expect("dampakNilaiIdr" in mgrBody.items[0]).toBe(false);
      expect("totalDampakNilai" in mgrBody.summary).toBe(false);

      // Line-level drill-down (admin vs manager)
      const detailAdminRes = await getStokOpnameDetailReport(
        new Request(`http://localhost/api/laporan/stok-opname/${opnameSelesaiId}`, {
          headers: { cookie: adminCookie },
        }),
        { params: Promise.resolve({ id: String(opnameSelesaiId) }) }
      );
      expect(detailAdminRes.status).toBe(200);
      const detailAdmin = await detailAdminRes.json();
      expect(detailAdmin.items).toHaveLength(2);
      const diffLine = detailAdmin.items.find(
        (l: { kodeSku: string }) => l.kodeSku === "SKU-TIPIS"
      );
      expect(diffLine.variance).toBe("-2.00");
      expect(diffLine.dampakNilaiIdr).toBe("-10000.00");

      const detailMgrRes = await getStokOpnameDetailReport(
        new Request(`http://localhost/api/laporan/stok-opname/${opnameSelesaiId}`, {
          headers: { cookie: managerCookie },
        }),
        { params: Promise.resolve({ id: String(opnameSelesaiId) }) }
      );
      const detailMgr = await detailMgrRes.json();
      expect("dampakNilaiIdr" in detailMgr.items[0]).toBe(false);
      expect("unitCost" in detailMgr.items[0]).toBe(false);

      // Line-level CSV export (manager omits valuation, admin includes raw numbers)
      const detailMgrCsv = await getStokOpnameDetailReport(
        new Request(
          `http://localhost/api/laporan/stok-opname/${opnameSelesaiId}?format=csv`,
          { headers: { cookie: managerCookie } }
        ),
        { params: Promise.resolve({ id: String(opnameSelesaiId) }) }
      );
      expect(detailMgrCsv.status).toBe(200);
      const mgrLineCsvText = await detailMgrCsv.text();
      expect(mgrLineCsvText).not.toContain("Dampak Nilai IDR");

      const detailAdminXlsx = await getStokOpnameDetailReport(
        new Request(
          `http://localhost/api/laporan/stok-opname/${opnameSelesaiId}?format=xlsx`,
          { headers: { cookie: adminCookie } }
        ),
        { params: Promise.resolve({ id: String(opnameSelesaiId) }) }
      );
      expect(detailAdminXlsx.status).toBe(200);

      // Session summary PDF export
      const summaryPdf = await getStokOpnameReport(
        new Request("http://localhost/api/laporan/stok-opname?format=pdf", {
          headers: { cookie: adminCookie },
        })
      );
      expect(summaryPdf.status).toBe(200);
      expect(
        Buffer.from(await summaryPdf.arrayBuffer()).subarray(0, 5).toString("ascii")
      ).toBe("%PDF-");
    });
  });
});
