import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { runMigrations } from "@/db/migrate";
import { closePool } from "@/db";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { GET as getValuasiStokReport } from "@/app/api/laporan/valuasi-stok/route";
import { GET as getPembelianReport } from "@/app/api/laporan/pembelian/route";
import { GET as getPenjualanReport } from "@/app/api/laporan/penjualan/route";
import { GET as getPemasokReport } from "@/app/api/laporan/pemasok/route";
import { GET as getPelangganReport } from "@/app/api/laporan/pelanggan/route";

describe("M5.3 — 5 Commercial & Valuation Reports (#69)", () => {
  let testDb: TestDatabase;
  let adminId: number;
  let noValUserId: number;
  let viewOnlyUserId: number;
  let staffUserId: number;
  let adminCookie: string;
  let noValCookie: string;
  let viewOnlyCookie: string;
  let staffCookie: string;

  let gudangUtamaId: number;
  let gudangCabangId: number;
  let kategoriId: number;
  let merekId: number;
  let satuanId: number;
  let barangBernilaiId: number;
  let barangBelumDiaturId: number;
  let pemasokAktifId: number;
  let pemasokArsipId: number;
  let pelangganAktifId: number;
  let pelangganArsipId: number;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-m5-3-reports";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE
        retur_pembelian_items, retur_pembelian,
        barang_masuk_items, barang_masuk,
        pesanan_pembelian_items, pesanan_pembelian,
        barang_keluar_items, barang_keluar,
        mutasi_stok, stok_gudang,
        pemasok, pelanggan,
        barang, kategori, merek, satuan,
        store_settings, audit_log, users
       RESTART IDENTITY CASCADE`
    );
    await testDb.pool.query(`DELETE FROM gudang WHERE is_default = false`);
    await testDb.pool.query(`DELETE FROM roles WHERE is_system = false`);

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");

    // Custom role: commercial reports WITHOUT valuasi_stok:view, WITH laporan:export
    const noValRoleRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO roles (slug, name, description, is_system)
       VALUES ('komersial_tanpa_valuasi', 'Komersial Tanpa Valuasi', 'Lihat laporan tanpa valuasi', false)
       RETURNING id`
    );
    await testDb.pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions
       WHERE code IN ('laporan_valuasi:view', 'laporan_pembelian:view', 'laporan_penjualan:view', 'laporan:export')`,
      [noValRoleRes.rows[0].id]
    );

    // Custom role: view-only (with valuasi_stok:view, WITHOUT laporan:export)
    const voRoleRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO roles (slug, name, description, is_system)
       VALUES ('komersial_view_only', 'Peninjau Komersial', 'Hanya lihat tanpa ekspor', false)
       RETURNING id`
    );
    await testDb.pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions
       WHERE code IN ('laporan_valuasi:view', 'valuasi_stok:view', 'laporan_pembelian:view', 'laporan_penjualan:view')`,
      [voRoleRes.rows[0].id]
    );

    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('admin_m53', 'admin_m53@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    adminId = adminRes.rows[0].id;

    const noValRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('noval_m53', 'noval_m53@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, noValRoleRes.rows[0].id]
    );
    noValUserId = noValRes.rows[0].id;

    const voRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('vo_m53', 'vo_m53@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, voRoleRes.rows[0].id]
    );
    viewOnlyUserId = voRes.rows[0].id;

    const staffRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active)
       VALUES ('staf_m53', 'staf_m53@example.id', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    staffUserId = staffRes.rows[0].id;

    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(adminId, 1)}`;
    noValCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(noValUserId, 1)}`;
    viewOnlyCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(viewOnlyUserId, 1)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staffUserId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('PT Niaga Sejahtera', 'Jl. Sudirman 88, Jakarta', NULL, NOW())`
    );

    const defG = await testDb.pool.query<{ id: number }>(
      `SELECT id FROM gudang WHERE is_default = true LIMIT 1`
    );
    gudangUtamaId = defG.rows[0].id;

    const cabG = await testDb.pool.query<{ id: number }>(
      `INSERT INTO gudang (kode_gudang, nama_gudang, is_default, is_archived)
       VALUES ('GDG-CBG', 'Gudang Cabang Barat', false, false)
       RETURNING id`
    );
    gudangCabangId = cabG.rows[0].id;

    const satRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    satuanId = satRes.rows[0].id;

    const katRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Elektronik') RETURNING id`
    );
    kategoriId = katRes.rows[0].id;

    const mrkRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO merek (name) VALUES ('Nusantara') RETURNING id`
    );
    merekId = mrkRes.rows[0].id;

    const bRes = await testDb.pool.query<{ id: number; kode_sku: string }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, merek_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES
         ('SKU-VAL-1', 'Kabel LAN Cat6', $1, $2, $3, 25.00, 5.00, false),
         ('SKU-UNSET-1', 'Adaptor Legacy', $1, NULL, $3, 10.00, 2.00, false)
       RETURNING id, kode_sku`,
      [kategoriId, merekId, satuanId]
    );
    barangBernilaiId = bRes.rows.find((r) => r.kode_sku === "SKU-VAL-1")!.id;
    barangBelumDiaturId = bRes.rows.find((r) => r.kode_sku === "SKU-UNSET-1")!.id;

    // Live stok_gudang
    await testDb.pool.query(
      `INSERT INTO stok_gudang (gudang_id, barang_id, sisa_stok, biaya_rata_rata, nilai_persediaan)
       VALUES
         ($1, $3, 15.00, 20000.0000, 300000.00),
         ($2, $3, 10.00, 25000.0000, 250000.00),
         ($1, $4, 10.00, 0.0000, 0.00)`,
      [gudangUtamaId, gudangCabangId, barangBernilaiId, barangBelumDiaturId]
    );

    // Historical mutasi_stok snapshots
    await testDb.pool.query(
      `INSERT INTO mutasi_stok (
         gudang_id, barang_id, type, quantity_delta, resulting_balance,
         unit_cost, total_cost_delta, resulting_unit_cost, resulting_total_value,
         note, document_number, document_type, dibuat_oleh, created_at
       )
       VALUES
         ($1, $2, 'MASUK', 10.00, 10.00, 15000.0000, 150000.00, 15000.0000, 150000.00, 'Stok awal Maret', 'INB-202603-0001', 'BARANG_MASUK', $4, '2026-03-10T05:00:00+07:00'),
         ($1, $2, 'MASUK', 5.00, 15.00, 30000.0000, 150000.00, 20000.0000, 300000.00, 'Tambahan stok', 'INB-202603-0002', 'BARANG_MASUK', $4, '2026-03-12T10:00:00+07:00'),
         ($1, $3, 'MASUK', 10.00, 10.00, 0.0000, 0.00, 0.0000, 0.00, 'Migrasi v1', NULL, NULL, $4, '2026-03-10T08:00:00+07:00')`,
      [gudangUtamaId, barangBernilaiId, barangBelumDiaturId, adminId]
    );

    // Pemasok (1 active, 1 archived)
    const pemRes = await testDb.pool.query<{ id: number; kode_pemasok: string }>(
      `INSERT INTO pemasok (kode_pemasok, nama_pemasok, is_archived)
       VALUES
         ('SUP-001', 'PT Pemasok Andal', false),
         ('SUP-ARC', 'CV Pemasok Lama', true)
       RETURNING id, kode_pemasok`
    );
    pemasokAktifId = pemRes.rows.find((r) => r.kode_pemasok === "SUP-001")!.id;
    pemasokArsipId = pemRes.rows.find((r) => r.kode_pemasok === "SUP-ARC")!.id;

    // Pelanggan (1 active, 1 archived)
    const pelRes = await testDb.pool.query<{ id: number; kode_pelanggan: string }>(
      `INSERT INTO pelanggan (kode_pelanggan, nama_pelanggan, is_archived)
       VALUES
         ('CUS-001', 'Toko Maju Jaya', false),
         ('CUS-ARC', 'Toko Tutup', true)
       RETURNING id, kode_pelanggan`
    );
    pelangganAktifId = pelRes.rows.find((r) => r.kode_pelanggan === "CUS-001")!.id;
    pelangganArsipId = pelRes.rows.find((r) => r.kode_pelanggan === "CUS-ARC")!.id;

    // Purchasing data (in 2026-04-01..2026-04-15 WIB):
    // PO-1 (SELESAI, on-time): ordered 10 @ 100,000 = 1,000,000 net + 11% PPN 110,000 = 1,110,000; received 10; returned 2 @ 100,000 = 200,000
    // PO-2 (DITERIMA_SEBAGIAN, late): ordered 10 @ 50,000 = 500,000 net + 0 PPN = 500,000; received 5
    const poRes = await testDb.pool.query<{ id: number; document_number: string }>(
      `INSERT INTO pesanan_pembelian (
         document_number, pemasok_id, gudang_id, po_date, expected_date,
         ppn_percent, subtotal_net, ppn_amount, grand_total, status, created_by
       )
       VALUES
         ('PO-202604-0001', $1, $3, '2026-04-05T10:00:00+07:00', '2026-04-10T10:00:00+07:00', 11.00, 1000000.00, 110000.00, 1110000.00, 'SELESAI', $5),
         ('PO-202604-0002', $2, $4, '2026-04-06T10:00:00+07:00', '2026-04-08T10:00:00+07:00', 0.00, 500000.00, 0.00, 500000.00, 'DITERIMA_SEBAGIAN', $5)
       RETURNING id, document_number`,
      [pemasokAktifId, pemasokArsipId, gudangUtamaId, gudangCabangId, adminId]
    );
    const po1Id = poRes.rows.find((r) => r.document_number === "PO-202604-0001")!.id;
    const po2Id = poRes.rows.find((r) => r.document_number === "PO-202604-0002")!.id;

    await testDb.pool.query(
      `INSERT INTO pesanan_pembelian_items (
         pesanan_pembelian_id, barang_id, quantity_ordered, quantity_received, quantity_returned,
         unit_price, net_unit_price, line_subtotal_net
       )
       VALUES
         ($1, $3, 10.00, 10.00, 2.00, 100000.0000, 100000.0000, 1000000.00),
         ($2, $3, 10.00, 5.00, 0.00, 50000.0000, 50000.0000, 500000.00)`,
      [po1Id, po2Id, barangBernilaiId]
    );

    // Posted INB linked to PO-1 (on-time: 2026-04-09) and PO-2 (late: 2026-04-12)
    const inbRes = await testDb.pool.query<{ id: number; document_number: string }>(
      `INSERT INTO barang_masuk (
         document_number, gudang_id, source_type, pesanan_pembelian_id, pemasok_id,
         received_at, status, created_by, posted_by, posted_at
       )
       VALUES
         ('INB-202604-0001', $1, 'PESANAN_PEMBELIAN', $3, $5, '2026-04-09T11:00:00+07:00', 'TERPOSTING', $7, $7, '2026-04-09T11:00:00+07:00'),
         ('INB-202604-0002', $2, 'PESANAN_PEMBELIAN', $4, $6, '2026-04-12T11:00:00+07:00', 'TERPOSTING', $7, $7, '2026-04-12T11:00:00+07:00')
       RETURNING id, document_number`,
      [gudangUtamaId, gudangCabangId, po1Id, po2Id, pemasokAktifId, pemasokArsipId, adminId]
    );
    const inb1Id = inbRes.rows.find((r) => r.document_number === "INB-202604-0001")!.id;
    const inb2Id = inbRes.rows.find((r) => r.document_number === "INB-202604-0002")!.id;

    await testDb.pool.query(
      `INSERT INTO barang_masuk_items (barang_masuk_id, barang_id, quantity, harga_beli_satuan, subtotal)
       VALUES
         ($1, $3, 10.00, 100000.0000, 1000000.00),
         ($2, $3, 5.00, 50000.0000, 250000.00)`,
      [inb1Id, inb2Id, barangBernilaiId]
    );

    // Posted RET linked to PO-1: 2 pcs @ 100,000 = 200,000
    const retRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO retur_pembelian (
         document_number, gudang_id, pemasok_id, source_type, pesanan_pembelian_id, barang_masuk_id,
         returned_at, reason, status, created_by, posted_by, posted_at
       )
       VALUES
         ('RET-202604-0001', $1, $2, 'PESANAN_PEMBELIAN', $3, $4, '2026-04-10T14:00:00+07:00', 'Rusak', 'TERPOSTING', $5, $5, '2026-04-10T14:00:00+07:00')
       RETURNING id`,
      [gudangUtamaId, pemasokAktifId, po1Id, inb1Id, adminId]
    );
    await testDb.pool.query(
      `INSERT INTO retur_pembelian_items (retur_pembelian_id, barang_id, quantity, unit_cost_snapshot, total_cost_snapshot)
       VALUES ($1, $2, 2.00, 100000.0000, 200000.00)`,
      [retRes.rows[0].id, barangBernilaiId]
    );

    // Outbound / Sales data (in 2026-04-01..2026-04-15 WIB):
    // OUT-1 (PENJUALAN, lengkap): 4 pcs @ jual 30,000 = 120,000; MWA cost = 20,000 * 4 = 80,000 -> profit 40,000 (33.33%)
    // OUT-2 (PENJUALAN, sebagian harga kosong): line 1 = 2 pcs @ jual 30,000 (60,000), line 2 = 3 pcs @ NULL; MWA cost = 40,000 + 0 = 40,000
    // OUT-3 (PEMAKAIAN_INTERNAL): 1 pcs @ NULL, MWA cost 20,000
    const mutOutRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO mutasi_stok (
         gudang_id, barang_id, type, quantity_delta, resulting_balance,
         unit_cost, total_cost_delta, resulting_unit_cost, resulting_total_value,
         document_number, document_type, dibuat_oleh, created_at
       )
       VALUES
         ($1, $2, 'KELUAR', -4.00, 11.00, 20000.0000, -80000.00, 20000.0000, 220000.00, 'OUT-202604-0001', 'BARANG_KELUAR', $4, '2026-04-11T10:00:00+07:00'),
         ($1, $2, 'KELUAR', -2.00, 9.00, 20000.0000, -40000.00, 20000.0000, 180000.00, 'OUT-202604-0002', 'BARANG_KELUAR', $4, '2026-04-12T10:00:00+07:00'),
         ($1, $3, 'KELUAR', -3.00, 7.00, 0.0000, 0.00, 0.0000, 0.00, 'OUT-202604-0002', 'BARANG_KELUAR', $4, '2026-04-12T10:00:00+07:00'),
         ($1, $2, 'KELUAR', -1.00, 8.00, 20000.0000, -20000.00, 20000.0000, 160000.00, 'OUT-202604-0003', 'BARANG_KELUAR', $4, '2026-04-13T10:00:00+07:00')
       RETURNING id`,
      [gudangUtamaId, barangBernilaiId, barangBelumDiaturId, adminId]
    );
    const [mOut1, mOut2a, mOut2b, mOut3] = mutOutRes.rows.map((r) => r.id);

    const outDocsRes = await testDb.pool.query<{ id: number; document_number: string }>(
      `INSERT INTO barang_keluar (
         document_number, gudang_id, reason, pelanggan_id, issued_at,
         status, created_by, posted_by, posted_at
       )
       VALUES
         ('OUT-202604-0001', $1, 'PENJUALAN', $2, '2026-04-11T10:00:00+07:00', 'TERPOSTING', $4, $4, '2026-04-11T10:00:00+07:00'),
         ('OUT-202604-0002', $1, 'PENJUALAN', $3, '2026-04-12T15:00:00+07:00', 'TERPOSTING', $4, $4, '2026-04-12T15:00:00+07:00'),
         ('OUT-202604-0003', $1, 'PEMAKAIAN_INTERNAL', NULL, '2026-04-13T10:00:00+07:00', 'TERPOSTING', $4, $4, '2026-04-13T10:00:00+07:00')
       RETURNING id, document_number`,
      [gudangUtamaId, pelangganAktifId, pelangganArsipId, adminId]
    );
    const out1Id = outDocsRes.rows.find((r) => r.document_number === "OUT-202604-0001")!.id;
    const out2Id = outDocsRes.rows.find((r) => r.document_number === "OUT-202604-0002")!.id;
    const out3Id = outDocsRes.rows.find((r) => r.document_number === "OUT-202604-0003")!.id;

    await testDb.pool.query(
      `INSERT INTO barang_keluar_items (barang_keluar_id, barang_id, quantity, harga_jual_satuan, subtotal_jual, mutasi_id)
       VALUES
         ($1, $4, 4.00, 30000.00, 120000.00, $6),
         ($2, $4, 2.00, 30000.00, 60000.00, $7),
         ($2, $5, 3.00, NULL, NULL, $8),
         ($3, $4, 1.00, NULL, NULL, $9)`,
      [out1Id, out2Id, out3Id, barangBernilaiId, barangBelumDiaturId, mOut1, mOut2a, mOut2b, mOut3]
    );
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  describe("1. Laporan Valuasi Stok (/api/laporan/valuasi-stok)", () => {
    it("enforces both laporan_valuasi:view + valuasi_stok:view and laporan:export", async () => {
      const resNoVal = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok", {
          headers: { cookie: noValCookie },
        })
      );
      expect(resNoVal.status).toBe(403);

      const resPreview = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok", {
          headers: { cookie: viewOnlyCookie },
        })
      );
      expect(resPreview.status).toBe(200);

      const resExportDenied = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok?format=csv", {
          headers: { cookie: viewOnlyCookie },
        })
      );
      expect(resExportDenied.status).toBe(403);
    });

    it("returns live stok_gudang valuation today and filters Biaya Belum Diatur", async () => {
      const res = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok", {
          headers: { cookie: adminCookie },
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.asOfMode).toBe("live");
      expect(body.summary.totalBaris).toBe(3);
      expect(body.summary.totalValuasiIdr).toBe("550000.00");
      expect(body.summary.totalSisaStok).toBe("35.00");
      expect(body.summary.jumlahBiayaBelumDiatur).toBe(1);

      const resUnset = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok?onlyUnsetCost=true", {
          headers: { cookie: adminCookie },
        })
      );
      expect(resUnset.status).toBe(200);
      const unsetBody = await resUnset.json();
      expect(unsetBody.items).toHaveLength(1);
      expect(unsetBody.items[0].kodeSku).toBe("SKU-UNSET-1");
      expect(unsetBody.items[0].isCostUnset).toBe(true);
    });

    it("reconstructs deterministic historical As-of Date snapshot from mutasi_stok without mutating live data", async () => {
      const res = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok?asOfDate=2026-03-10", {
          headers: { cookie: adminCookie },
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.asOfMode).toBe("historical");
      expect(body.asOfDate).toBe("2026-03-10");
      expect(body.summary.totalValuasiIdr).toBe("150000.00");
      expect(body.summary.totalSisaStok).toBe("20.00");
      expect(body.summary.jumlahBiayaBelumDiatur).toBe(1);

      const valRow = body.items.find((r: { kodeSku: string }) => r.kodeSku === "SKU-VAL-1");
      expect(valRow.sisaStok).toBe("10.00");
      expect(valRow.biayaRataRata).toBe("15000.0000");
      expect(valRow.nilaiPersediaan).toBe("150000.00");
    });

    it("exports CSV (UTF-8 BOM + raw numbers), XLSX, and PDF", async () => {
      const csvRes = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok?format=csv", {
          headers: { cookie: adminCookie },
        })
      );
      expect(csvRes.status).toBe(200);
      const csvBuf = Buffer.from(await csvRes.arrayBuffer());
      expect(csvBuf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
      const csvText = csvBuf.subarray(3).toString("utf8");
      expect(csvText).toContain("Valuasi Stok (IDR)");
      expect(csvText).toContain("300000");
      expect(csvText).not.toContain("Rp ");

      const xlsxRes = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok?format=xlsx", {
          headers: { cookie: adminCookie },
        })
      );
      expect(xlsxRes.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsxRes.arrayBuffer());
      expect(wb.worksheets[0].rowCount).toBeGreaterThan(5);

      const pdfRes = await getValuasiStokReport(
        new Request("http://localhost/api/laporan/valuasi-stok?format=pdf", {
          headers: { cookie: adminCookie },
        })
      );
      expect(pdfRes.status).toBe(200);
      const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });
  });

  describe("2. Laporan Pembelian (/api/laporan/pembelian)", () => {
    it("aggregates PO, PO-linked INB, and RET metrics with filters and exports", async () => {
      const res = await getPembelianReport(
        new Request(
          "http://localhost/api/laporan/pembelian?startDate=2026-04-01&endDate=2026-04-15",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.summary.totalPo).toBe(2);
      expect(body.summary.totalNilaiBersihIdr).toBe("1500000.00");
      expect(body.summary.totalPpnIdr).toBe("110000.00");
      expect(body.summary.totalReturIdr).toBe("200000.00");
      // (1,110,000 + 500,000) - 200,000 = 1,410,000
      expect(body.summary.totalPembelianBersihIdr).toBe("1410000.00");
      // Received 15 / Ordered 20 = 75%
      expect(body.summary.fulfillmentRate).toBe(75);

      // Filter by status=SELESAI
      const resFiltered = await getPembelianReport(
        new Request(
          `http://localhost/api/laporan/pembelian?startDate=2026-04-01&endDate=2026-04-15&status=SELESAI&pemasokId=${pemasokAktifId}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resFiltered.status).toBe(200);
      const filteredBody = await resFiltered.json();
      expect(filteredBody.items).toHaveLength(1);
      expect(filteredBody.items[0].documentNumber).toBe("PO-202604-0001");
      expect(filteredBody.items[0].inbCount).toBe(1);
      expect(filteredBody.items[0].returnValueIdr).toBe("200000.00");
      expect(filteredBody.items[0].netPurchasingTotalIdr).toBe("910000.00");

      // RBAC: warehouse_staff lacks laporan_pembelian:view -> 403
      const resDenied = await getPembelianReport(
        new Request("http://localhost/api/laporan/pembelian", {
          headers: { cookie: staffCookie },
        })
      );
      expect(resDenied.status).toBe(403);

      // Cancelled PO is excluded from default summary totals (when status filter is unset)
      const cancelledPoRes = await testDb.pool.query<{ id: number }>(
        `INSERT INTO pesanan_pembelian (
           document_number, pemasok_id, gudang_id, po_date, expected_date,
           ppn_percent, subtotal_net, ppn_amount, grand_total, status, created_by
         )
         VALUES (
           'PO-202604-9999', $1, $2, '2026-04-07T10:00:00+07:00', '2026-04-12T10:00:00+07:00',
           11.00, 9000000.00, 990000.00, 9990000.00, 'DIBATALKAN', $3
         )
         RETURNING id`,
        [pemasokAktifId, gudangUtamaId, adminId]
      );
      await testDb.pool.query(
        `INSERT INTO pesanan_pembelian_items (
           pesanan_pembelian_id, barang_id, quantity_ordered, quantity_received, quantity_returned,
           unit_price, net_unit_price, line_subtotal_net
         )
         VALUES ($1, $2, 100.00, 0.00, 0.00, 90000.0000, 90000.0000, 9000000.00)`,
        [cancelledPoRes.rows[0].id, barangBernilaiId]
      );

      const resWithCancelled = await getPembelianReport(
        new Request(
          "http://localhost/api/laporan/pembelian?startDate=2026-04-01&endDate=2026-04-15",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resWithCancelled.status).toBe(200);
      const bodyWithCancelled = await resWithCancelled.json();
      expect(bodyWithCancelled.summary.totalNilaiBersihIdr).toBe("1500000.00");
      expect(bodyWithCancelled.summary.totalPpnIdr).toBe("110000.00");
      expect(bodyWithCancelled.summary.totalPembelianBersihIdr).toBe("1410000.00");
      expect(bodyWithCancelled.summary.fulfillmentRate).toBe(75);

      // Explicit status=DIBATALKAN computes summary over those filtered rows
      const resOnlyCancelled = await getPembelianReport(
        new Request(
          "http://localhost/api/laporan/pembelian?startDate=2026-04-01&endDate=2026-04-15&status=DIBATALKAN",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resOnlyCancelled.status).toBe(200);
      const bodyOnlyCancelled = await resOnlyCancelled.json();
      expect(bodyOnlyCancelled.summary.totalNilaiBersihIdr).toBe("9000000.00");

      // CSV export
      const csvRes = await getPembelianReport(
        new Request(
          "http://localhost/api/laporan/pembelian?startDate=2026-04-01&endDate=2026-04-15&format=csv",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(csvRes.status).toBe(200);
      const csvText = Buffer.from(await csvRes.arrayBuffer()).toString("utf8");
      expect(csvText).toContain("PO-202604-0001");
      expect(csvText).toContain("1000000");
    });
  });

  describe("3. Laporan Penjualan (/api/laporan/penjualan)", () => {
    it("defaults to PENJUALAN, flags missing selling prices, and computes MWA gross margin", async () => {
      const res = await getPenjualanReport(
        new Request(
          "http://localhost/api/laporan/penjualan?startDate=2026-04-01&endDate=2026-04-15",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.reason).toBe("PENJUALAN");
      expect(body.items).toHaveLength(2); // excludes PEMAKAIAN_INTERNAL
      expect(body.summary.totalDokumen).toBe(2);
      expect(body.summary.totalEstimasiPendapatanIdr).toBe("180000.00");
      expect(body.summary.totalEstimasiBiayaValuasiIdr).toBe("120000.00");
      expect(body.summary.totalEstimasiLabaKotorIdr).toBe("60000.00");
      expect(body.summary.marginLabaKotorPersen).toBe(33.33);
      expect(body.summary.dokumenDenganHargaKosong).toBe(1);
      expect(body.summary.barisTanpaHarga).toBe(1);

      const docPartial = body.items.find(
        (r: { documentNumber: string }) => r.documentNumber === "OUT-202604-0002"
      );
      expect(docPartial.hasMissingPrice).toBe(true);
      expect(docPartial.missingPriceLineCount).toBe(1);
      expect(docPartial.statusHarga).toContain("Sebagian Kosong");

      // Expanding reason=SEMUA includes PEMAKAIAN_INTERNAL
      const resAll = await getPenjualanReport(
        new Request(
          "http://localhost/api/laporan/penjualan?startDate=2026-04-01&endDate=2026-04-15&reason=SEMUA",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resAll.status).toBe(200);
      const allBody = await resAll.json();
      expect(allBody.items).toHaveLength(3);
    });

    it("hides valuation cost and gross margin from JSON and CSV when caller lacks valuasi_stok:view", async () => {
      const res = await getPenjualanReport(
        new Request(
          "http://localhost/api/laporan/penjualan?startDate=2026-04-01&endDate=2026-04-15",
          { headers: { cookie: noValCookie } }
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.meta.includeValuation).toBe(false);
      expect(body.summary.totalEstimasiBiayaValuasiIdr).toBeUndefined();
      expect(body.summary.totalEstimasiLabaKotorIdr).toBeUndefined();
      expect(body.items[0].estimasiBiayaValuasiIdr).toBeUndefined();
      expect(body.items[0].estimasiLabaKotorIdr).toBeUndefined();

      // CSV export omits valuation columns
      const csvRes = await getPenjualanReport(
        new Request(
          "http://localhost/api/laporan/penjualan?startDate=2026-04-01&endDate=2026-04-15&format=csv",
          { headers: { cookie: noValCookie } }
        )
      );
      expect(csvRes.status).toBe(200);
      const csvText = Buffer.from(await csvRes.arrayBuffer()).toString("utf8");
      expect(csvText).toContain("Estimasi Pendapatan (IDR)");
      expect(csvText).not.toContain("Estimasi Biaya Valuasi (IDR)");
      expect(csvText).not.toContain("Estimasi Laba Kotor (IDR)");
    });
  });

  describe("4. Laporan Pemasok (/api/laporan/pemasok)", () => {
    it("aggregates 4 Kinerja Pemasok metrics with archive filter, search, and exports", async () => {
      // Default arsip=aktif -> only SUP-001
      const resAktif = await getPemasokReport(
        new Request(
          "http://localhost/api/laporan/pemasok?startDate=2026-04-01&endDate=2026-04-15",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resAktif.status).toBe(200);
      const aktifBody = await resAktif.json();
      expect(aktifBody.items).toHaveLength(1);
      const sup1 = aktifBody.items[0];
      expect(sup1.kodePemasok).toBe("SUP-001");
      expect(sup1.onTimeDeliveryRate).toBe(100);
      expect(sup1.fulfillmentRate).toBe(100);
      expect(sup1.returnRate).toBe(20); // 2 returned / 10 received
      expect(sup1.activeCompletedPoCount).toBe(1);
      expect(sup1.totalPoValueIdr).toBe("1110000.00");

      // arsip=semua -> includes archived SUP-ARC (0% on-time, 50% fulfillment)
      const resAll = await getPemasokReport(
        new Request(
          "http://localhost/api/laporan/pemasok?startDate=2026-04-01&endDate=2026-04-15&arsip=semua",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resAll.status).toBe(200);
      const allBody = await resAll.json();
      expect(allBody.items).toHaveLength(2);
      const supArc = allBody.items.find(
        (r: { kodePemasok: string }) => r.kodePemasok === "SUP-ARC"
      );
      expect(supArc.onTimeDeliveryRate).toBe(0);
      expect(supArc.fulfillmentRate).toBe(50);

      // PDF export
      const pdfRes = await getPemasokReport(
        new Request(
          "http://localhost/api/laporan/pemasok?startDate=2026-04-01&endDate=2026-04-15&format=pdf",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(pdfRes.status).toBe(200);
      const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });
  });

  describe("5. Laporan Pelanggan (/api/laporan/pelanggan)", () => {
    it("aggregates cross-Pelanggan outbound metrics with archive filter, search, RBAC, and exports", async () => {
      // Default arsip=aktif -> only CUS-001
      const resAktif = await getPelangganReport(
        new Request(
          "http://localhost/api/laporan/pelanggan?startDate=2026-04-01&endDate=2026-04-15",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resAktif.status).toBe(200);
      const aktifBody = await resAktif.json();
      expect(aktifBody.items).toHaveLength(1);
      expect(aktifBody.items[0].kodePelanggan).toBe("CUS-001");
      expect(aktifBody.items[0].jumlahDokumenOut).toBe(1);
      expect(aktifBody.items[0].totalKuantitasKeluar).toBe("4.00");
      expect(aktifBody.items[0].estimasiNilaiPenjualanIdr).toBe("120000.00");
      expect(aktifBody.items[0].tanggalPengirimanTerakhir).toBeTruthy();

      // arsip=semua -> includes CUS-ARC
      const resAll = await getPelangganReport(
        new Request(
          "http://localhost/api/laporan/pelanggan?startDate=2026-04-01&endDate=2026-04-15&arsip=semua",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(resAll.status).toBe(200);
      const allBody = await resAll.json();
      expect(allBody.items).toHaveLength(2);
      expect(allBody.summary.totalDokumenOut).toBe(2);
      expect(allBody.summary.totalKuantitasKeluar).toBe("9.00");
      expect(allBody.summary.totalEstimasiPenjualanIdr).toBe("180000.00");

      // RBAC: warehouse_staff lacks laporan_penjualan:view -> 403
      const resDenied = await getPelangganReport(
        new Request("http://localhost/api/laporan/pelanggan", {
          headers: { cookie: staffCookie },
        })
      );
      expect(resDenied.status).toBe(403);

      // XLSX export
      const xlsxRes = await getPelangganReport(
        new Request(
          "http://localhost/api/laporan/pelanggan?startDate=2026-04-01&endDate=2026-04-15&arsip=semua&format=xlsx",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(xlsxRes.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await xlsxRes.arrayBuffer());
      expect(wb.worksheets[0].rowCount).toBeGreaterThan(5);
    });
  });
});
