import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  barangMasuk,
  barangMasukItems,
  gudang,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  returPembelian,
  returPembelianItems,
  satuan,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getKinerjaPemasok } from "@/app/api/pemasok/kinerja/route";
import { GET as getRiwayatPembelian } from "@/app/api/pembelian/riwayat/route";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

async function signInAs(identifier: string, password: string): Promise<string> {
  const res = await postLogin(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    })
  );
  if (res.status !== 200) {
    throw new Error(`Failed to sign in as ${identifier}: ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing set-cookie header");
  return extractCookiePair(setCookie);
}

describe("M4.5: Kinerja Pemasok & Riwayat Pembelian (#63)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let purchasingCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let adminUserId: number;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let pemasokAId: number;
  let pemasokBId: number;
  let pemasokZeroId: number;
  let barangAId: number;
  let barangBId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-m4-kinerja-riwayat";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, persetujuan_history, persetujuan_requests, pr_po_conversions, retur_pembelian_items, retur_pembelian, barang_masuk_items, barang_masuk, pesanan_pembelian_items, pesanan_pembelian, permintaan_pembelian_items, permintaan_pembelian, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, pemasok, barang, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko M4.5 Kinerja",
      addressContact: "Jl. Pengadaan No. 45, Jakarta",
      setupCompletedAt: new Date(),
    });

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_m45",
          email: "admin@m45.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "beli_m45",
          email: "beli@m45.id",
          passwordHash: hashPassword("BeliSandi123!"),
          roleId: roleIds.purchasing_staff,
          isActive: true,
        },
        {
          username: "staf_m45",
          email: "staf@m45.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "pantau_m45",
          email: "pantau@m45.id",
          passwordHash: hashPassword("PantauSandi123!"),
          roleId: roleIds.viewer,
          isActive: true,
        },
      ])
      .returning({ id: users.id, username: users.username });

    adminUserId = insertedUsers.find((u) => u.username === "admin_m45")!.id;

    const [satPcs] = await db
      .insert(satuan)
      .values({ name: "pcs" })
      .returning({ id: satuan.id });

    const [gUtama, gCabang] = await db
      .insert(gudang)
      .values([
        {
          kodeGudang: "GDG-UTAMA",
          namaGudang: "Gudang Utama",
          isDefault: true,
        },
        {
          kodeGudang: "GDG-CABANG",
          namaGudang: "Gudang Cabang",
          isDefault: false,
        },
      ])
      .returning({ id: gudang.id });
    gudangUtamaId = gUtama.id;
    gudangCabangId = gCabang.id;

    const [pA, pB, pZero] = await db
      .insert(pemasok)
      .values([
        { kodePemasok: "SUP-A", namaPemasok: "PT Pemasok Andal" },
        { kodePemasok: "SUP-B", namaPemasok: "CV Pemasok Kedua" },
        { kodePemasok: "SUP-Z", namaPemasok: "PT Tanpa Transaksi" },
      ])
      .returning({ id: pemasok.id });
    pemasokAId = pA.id;
    pemasokBId = pB.id;
    pemasokZeroId = pZero.id;

    const [bA, bB] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-A01",
          namaBarang: "Baut Baja M8",
          satuanId: satPcs.id,
        },
        {
          kodeSku: "SKU-B02",
          namaBarang: "Mur Baja M8",
          satuanId: satPcs.id,
        },
      ])
      .returning({ id: barang.id });
    barangAId = bA.id;
    barangBId = bB.id;

    adminCookie = await signInAs("admin_m45", "AdminSandi123!");
    purchasingCookie = await signInAs("beli_m45", "BeliSandi123!");
    staffCookie = await signInAs("staf_m45", "StafSandi123!");
    viewerCookie = await signInAs("pantau_m45", "PantauSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  describe("GET /api/pemasok/kinerja", () => {
    it("enforces kinerja_pemasok:view RBAC (401 unauthenticated, 403 unauthorized, 200 authorized)", async () => {
      const unauth = await getKinerjaPemasok(
        new Request("http://localhost/api/pemasok/kinerja")
      );
      expect(unauth.status).toBe(401);

      const staffRes = await getKinerjaPemasok(
        new Request("http://localhost/api/pemasok/kinerja", {
          headers: { cookie: staffCookie },
        })
      );
      expect(staffRes.status).toBe(403);

      const viewerRes = await getKinerjaPemasok(
        new Request("http://localhost/api/pemasok/kinerja", {
          headers: { cookie: viewerCookie },
        })
      );
      expect(viewerRes.status).toBe(403);

      const purchasingRes = await getKinerjaPemasok(
        new Request("http://localhost/api/pemasok/kinerja", {
          headers: { cookie: purchasingCookie },
        })
      );
      expect(purchasingRes.status).toBe(200);

      const adminRes = await getKinerjaPemasok(
        new Request("http://localhost/api/pemasok/kinerja", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminRes.status).toBe(200);
    });

    it("computes all 4 metrics accurately, strictly excludes non-qualifying statuses, respects date range, and returns null on zero denominators", async () => {
      const db = getDb();

      // Supplier A:
      // 1) PO-A1 (SELESAI, poDate 2026-05-01, expectedDate 2026-05-10, grandTotal 1000000.00)
      //    ordered 100, received 100 -> latest posted INB on 2026-05-10T14:00:00Z (ON-TIME, same calendar day <= 2026-05-10)
      const [poA1] = await db
        .insert(pesananPembelian)
        .values({
          documentNumber: "PO-202605-0001",
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          poDate: new Date("2026-05-01T08:00:00.000Z"),
          expectedDate: new Date("2026-05-10T00:00:00.000Z"),
          subtotalNet: "1000000.00",
          ppnAmount: "0.00",
          grandTotal: "1000000.00",
          status: "SELESAI",
          createdBy: adminUserId,
        })
        .returning({ id: pesananPembelian.id });

      const [poA1Item] = await db
        .insert(pesananPembelianItems)
        .values({
          pesananPembelianId: poA1.id,
          barangId: barangAId,
          quantityOrdered: "100.00",
          quantityReceived: "100.00",
          unitPrice: "10000.0000",
          netUnitPrice: "10000.0000",
          lineSubtotalNet: "1000000.00",
        })
        .returning({ id: pesananPembelianItems.id });

      // Two INBs for PO-A1: one posted on 2026-05-10 (on-time) and one VOIDED on 2026-05-20 (must be ignored!)
      const [inbA1] = await db
        .insert(barangMasuk)
        .values({
          documentNumber: "INB-202605-0001",
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: poA1.id,
          pemasokId: pemasokAId,
          receivedAt: new Date("2026-05-10T14:00:00.000Z"),
          status: "TERPOSTING",
          createdBy: adminUserId,
          postedBy: adminUserId,
          postedAt: new Date("2026-05-10T14:00:00.000Z"),
        })
        .returning({ id: barangMasuk.id });

      await db.insert(barangMasukItems).values({
        barangMasukId: inbA1.id,
        barangId: barangAId,
        pesananPembelianItemId: poA1Item.id,
        quantity: "100.00",
        hargaBeliSatuan: "10000.0000",
        subtotal: "1000000.00",
      });

      const [inbA1Void] = await db
        .insert(barangMasuk)
        .values({
          documentNumber: "INB-202605-0002",
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: poA1.id,
          pemasokId: pemasokAId,
          receivedAt: new Date("2026-05-20T14:00:00.000Z"),
          status: "DI_VOID",
          createdBy: adminUserId,
          voidedBy: adminUserId,
          voidedAt: new Date("2026-05-21T00:00:00.000Z"),
        })
        .returning({ id: barangMasuk.id });

      await db.insert(barangMasukItems).values({
        barangMasukId: inbA1Void.id,
        barangId: barangAId,
        pesananPembelianItemId: poA1Item.id,
        quantity: "50.00",
        hargaBeliSatuan: "10000.0000",
        subtotal: "500000.00",
      });

      // 2) PO-A2 (DITERIMA_SEBAGIAN, poDate 2026-05-05, expectedDate 2026-05-12, grandTotal 2000000.00)
      //    ordered 100, received 60 -> latest posted INB on 2026-05-15 (LATE > 2026-05-12)
      const [poA2] = await db
        .insert(pesananPembelian)
        .values({
          documentNumber: "PO-202605-0002",
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          poDate: new Date("2026-05-05T08:00:00.000Z"),
          expectedDate: new Date("2026-05-12T00:00:00.000Z"),
          subtotalNet: "2000000.00",
          ppnAmount: "0.00",
          grandTotal: "2000000.00",
          status: "DITERIMA_SEBAGIAN",
          createdBy: adminUserId,
        })
        .returning({ id: pesananPembelian.id });

      const [poA2Item] = await db
        .insert(pesananPembelianItems)
        .values({
          pesananPembelianId: poA2.id,
          barangId: barangBId,
          quantityOrdered: "100.00",
          quantityReceived: "60.00",
          unitPrice: "20000.0000",
          netUnitPrice: "20000.0000",
          lineSubtotalNet: "2000000.00",
        })
        .returning({ id: pesananPembelianItems.id });

      const [inbA2] = await db
        .insert(barangMasuk)
        .values({
          documentNumber: "INB-202605-0003",
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: poA2.id,
          pemasokId: pemasokAId,
          receivedAt: new Date("2026-05-15T09:00:00.000Z"),
          status: "TERPOSTING",
          createdBy: adminUserId,
          postedBy: adminUserId,
          postedAt: new Date("2026-05-15T09:00:00.000Z"),
        })
        .returning({ id: barangMasuk.id });

      await db.insert(barangMasukItems).values({
        barangMasukId: inbA2.id,
        barangId: barangBId,
        pesananPembelianItemId: poA2Item.id,
        quantity: "60.00",
        hargaBeliSatuan: "20000.0000",
        subtotal: "1200000.00",
      });

      // 3) PO-A3 (DITERBITKAN, poDate 2026-05-08, grandTotal 500000.00)
      //    Counts in Volume Summary ONLY (not OTD, not Fulfillment)
      const [poA3] = await db
        .insert(pesananPembelian)
        .values({
          documentNumber: "PO-202605-0003",
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          poDate: new Date("2026-05-08T08:00:00.000Z"),
          expectedDate: new Date("2026-05-20T00:00:00.000Z"),
          subtotalNet: "500000.00",
          ppnAmount: "0.00",
          grandTotal: "500000.00",
          status: "DITERBITKAN",
          createdBy: adminUserId,
        })
        .returning({ id: pesananPembelian.id });

      await db.insert(pesananPembelianItems).values({
        pesananPembelianId: poA3.id,
        barangId: barangAId,
        quantityOrdered: "50.00",
        quantityReceived: "0.00",
        unitPrice: "10000.0000",
        netUnitPrice: "10000.0000",
        lineSubtotalNet: "500000.00",
      });

      // 4) Non-qualifying POs for Supplier A (DRAFT, MENUNGGU_PERSETUJUAN, DITOLAK, DIBATALKAN)
      //    Must be strictly excluded from ALL 4 metrics!
      for (const [idx, st] of [
        "DRAFT",
        "MENUNGGU_PERSETUJUAN",
        "DITOLAK",
        "DIBATALKAN",
      ].entries()) {
        const [poExcl] = await db
          .insert(pesananPembelian)
          .values({
            documentNumber: `PO-202605-900${idx}`,
            pemasokId: pemasokAId,
            gudangId: gudangUtamaId,
            poDate: new Date("2026-05-06T08:00:00.000Z"),
            expectedDate: new Date("2026-05-12T00:00:00.000Z"),
            subtotalNet: "9999999.00",
            ppnAmount: "0.00",
            grandTotal: "9999999.00",
            status: st,
            createdBy: adminUserId,
          })
          .returning({ id: pesananPembelian.id });

        await db.insert(pesananPembelianItems).values({
          pesananPembelianId: poExcl.id,
          barangId: barangAId,
          quantityOrdered: "500.00",
          quantityReceived: "0.00",
          unitPrice: "10000.0000",
          netUnitPrice: "10000.0000",
          lineSubtotalNet: "5000000.00",
        });
      }

      // 5) Retur Pembelian for Supplier A:
      //    - RET-A1 TERPOSTING qty 16 on 2026-05-16 (counts! 16 / (100+60) = 10.00%)
      //    - RET-A2 DRAFT qty 40 on 2026-05-16 (excluded!)
      //    - RET-A3 DIBATALKAN qty 40 on 2026-05-16 (excluded!)
      //    - RET-A4 DI_VOID qty 40 on 2026-05-16 (excluded!)
      const retFixtures: Array<{
        num: string;
        status: string;
        qty: string;
      }> = [
        { num: "RET-202605-0001", status: "TERPOSTING", qty: "16.00" },
        { num: "RET-202605-0002", status: "DRAFT", qty: "40.00" },
        { num: "RET-202605-0003", status: "DIBATALKAN", qty: "40.00" },
        { num: "RET-202605-0004", status: "DI_VOID", qty: "40.00" },
      ];
      for (const rf of retFixtures) {
        const [ret] = await db
          .insert(returPembelian)
          .values({
            documentNumber: rf.num,
            gudangId: gudangUtamaId,
            pemasokId: pemasokAId,
            sourceType: "LANGSUNG",
            returnedAt: new Date("2026-05-16T10:00:00.000Z"),
            reason: "Barang Rusak",
            status: rf.status,
            createdBy: adminUserId,
          })
          .returning({ id: returPembelian.id });

        await db.insert(returPembelianItems).values({
          returPembelianId: ret.id,
          barangId: barangAId,
          quantity: rf.qty,
          unitCostSnapshot: "10000.0000",
          totalCostSnapshot: "160000.00",
        });
      }

      // 6) Supplier A out-of-range PO in April 2026 (should be excluded when filtering May 2026)
      await db.insert(pesananPembelian).values({
        documentNumber: "PO-202604-0001",
        pemasokId: pemasokAId,
        gudangId: gudangUtamaId,
        poDate: new Date("2026-04-10T08:00:00.000Z"),
        expectedDate: new Date("2026-04-15T00:00:00.000Z"),
        subtotalNet: "750000.00",
        ppnAmount: "0.00",
        grandTotal: "750000.00",
        status: "DITERBITKAN",
        createdBy: adminUserId,
      });

      // Query May 2026 range
      const res = await getKinerjaPemasok(
        new Request(
          "http://localhost/api/pemasok/kinerja?from=2026-05-01&to=2026-05-31",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();

      const rowA = body.items.find(
        (r: { pemasokId: number }) => r.pemasokId === pemasokAId
      );
      expect(rowA).toBeDefined();
      // OTD: 1 on-time (PO-A1) out of 2 delivered (PO-A1, PO-A2) = 50%
      expect(rowA.onTimePoCount).toBe(1);
      expect(rowA.deliveredPoCount).toBe(2);
      expect(rowA.onTimeDeliveryRate).toBe(50);
      // Fulfillment: (100 + 60) / (100 + 100) * 100 = 80%
      expect(rowA.totalOrderedQty).toBe("200.00");
      expect(rowA.totalReceivedQtyPo).toBe("160.00");
      expect(rowA.fulfillmentRate).toBe(80);
      // Return Rate: 16 / (100 + 60) * 100 = 10%
      expect(rowA.totalReturnedQty).toBe("16.00");
      expect(rowA.totalReceivedQtyInb).toBe("160.00");
      expect(rowA.returnRate).toBe(10);
      // Volume: PO-A1 + PO-A2 + PO-A3 = 3 POs, 1,000,000 + 2,000,000 + 500,000 = 3,500,000.00
      expect(rowA.activeCompletedPoCount).toBe(3);
      expect(rowA.totalPoValueIdr).toBe("3500000.00");

      // Zero-denominator supplier (pemasokZeroId) must return null cleanly for all 3 rates
      const rowZero = body.items.find(
        (r: { pemasokId: number }) => r.pemasokId === pemasokZeroId
      );
      expect(rowZero).toBeDefined();
      expect(rowZero.onTimeDeliveryRate).toBeNull();
      expect(rowZero.fulfillmentRate).toBeNull();
      expect(rowZero.returnRate).toBeNull();
      expect(rowZero.activeCompletedPoCount).toBe(0);
      expect(rowZero.totalPoValueIdr).toBe("0.00");

      // Without date filter, April PO is also included for Supplier A
      const allTimeRes = await getKinerjaPemasok(
        new Request(
          `http://localhost/api/pemasok/kinerja?pemasokId=${pemasokAId}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(allTimeRes.status).toBe(200);
      const allTimeBody = await allTimeRes.json();
      expect(allTimeBody.items).toHaveLength(1);
      expect(allTimeBody.items[0].activeCompletedPoCount).toBe(4);
      expect(allTimeBody.items[0].totalPoValueIdr).toBe("4250000.00");
    });

    it("classifies a receipt at 00:30 WIB (17:30 UTC previous day) after expectedDate as late using configured timezone", async () => {
      const db = getDb();
      const [poTz] = await db
        .insert(pesananPembelian)
        .values({
          documentNumber: "PO-202606-0001",
          pemasokId: pemasokBId,
          gudangId: gudangUtamaId,
          poDate: new Date("2026-06-01T08:00:00.000Z"),
          expectedDate: new Date("2026-06-10T00:00:00.000Z"),
          subtotalNet: "500000.00",
          ppnAmount: "0.00",
          grandTotal: "500000.00",
          status: "SELESAI",
          createdBy: adminUserId,
        })
        .returning({ id: pesananPembelian.id });

      await db.insert(pesananPembelianItems).values({
        pesananPembelianId: poTz.id,
        barangId: barangAId,
        quantityOrdered: "10.00",
        quantityReceived: "10.00",
        unitPrice: "50000.0000",
        netUnitPrice: "50000.0000",
        lineSubtotalNet: "500000.00",
      });

      // 2026-06-11 00:30 WIB (Asia/Jakarta = UTC+7) == 2026-06-10T17:30:00.000Z
      await db.insert(barangMasuk).values({
        documentNumber: "INB-202606-0001",
        gudangId: gudangUtamaId,
        sourceType: "PESANAN_PEMBELIAN",
        pesananPembelianId: poTz.id,
        pemasokId: pemasokBId,
        receivedAt: new Date("2026-06-10T17:30:00.000Z"),
        status: "TERPOSTING",
        createdBy: adminUserId,
      });

      const res = await getKinerjaPemasok(
        new Request(
          `http://localhost/api/pemasok/kinerja?pemasokId=${pemasokBId}&from=2026-06-01&to=2026-06-30`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.items).toHaveLength(1);
      expect(body.items[0].deliveredPoCount).toBe(1);
      expect(body.items[0].onTimePoCount).toBe(0);
      expect(body.items[0].onTimeDeliveryRate).toBe(0);
    });
  });

  describe("GET /api/pembelian/riwayat", () => {
    it("enforces purchasing view RBAC (401 unauthenticated, 403 staff/viewer, 200 admin/purchasing)", async () => {
      const unauth = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat")
      );
      expect(unauth.status).toBe(401);

      const staffRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat", {
          headers: { cookie: staffCookie },
        })
      );
      expect(staffRes.status).toBe(403);

      const viewerRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat", {
          headers: { cookie: viewerCookie },
        })
      );
      expect(viewerRes.status).toBe(403);

      const purchasingRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat", {
          headers: { cookie: purchasingCookie },
        })
      );
      expect(purchasingRes.status).toBe(200);

      const adminRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat", {
          headers: { cookie: adminCookie },
        })
      );
      expect(adminRes.status).toBe(200);
    });

    it("combines PO and RET with filtering (date, pemasok, gudang, barang, documentType, status, q), pagination, and CSV/XLSX/PDF exports", async () => {
      const db = getDb();

      // PO-1: Supplier A, Gudang Utama, Barang A, 2026-05-05, SELESAI
      const [po1] = await db
        .insert(pesananPembelian)
        .values({
          documentNumber: "PO-202605-0101",
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          poDate: new Date("2026-05-05T08:00:00.000Z"),
          expectedDate: new Date("2026-05-10T00:00:00.000Z"),
          subtotalNet: "1500000.00",
          ppnAmount: "165000.00",
          grandTotal: "1665000.00",
          notes: "Pembelian baut proyek alpha",
          status: "SELESAI",
          createdBy: adminUserId,
        })
        .returning({ id: pesananPembelian.id });

      await db.insert(pesananPembelianItems).values({
        pesananPembelianId: po1.id,
        barangId: barangAId,
        quantityOrdered: "150.00",
        quantityReceived: "150.00",
        unitPrice: "10000.0000",
        netUnitPrice: "10000.0000",
        lineSubtotalNet: "1500000.00",
      });

      // PO-2: Supplier B, Gudang Cabang, Barang B, 2026-05-12, DITERBITKAN
      const [po2] = await db
        .insert(pesananPembelian)
        .values({
          documentNumber: "PO-202605-0102",
          pemasokId: pemasokBId,
          gudangId: gudangCabangId,
          poDate: new Date("2026-05-12T08:00:00.000Z"),
          expectedDate: new Date("2026-05-18T00:00:00.000Z"),
          subtotalNet: "800000.00",
          ppnAmount: "0.00",
          grandTotal: "800000.00",
          notes: "Pembelian mur cabang",
          status: "DITERBITKAN",
          createdBy: adminUserId,
        })
        .returning({ id: pesananPembelian.id });

      await db.insert(pesananPembelianItems).values({
        pesananPembelianId: po2.id,
        barangId: barangBId,
        quantityOrdered: "40.00",
        quantityReceived: "0.00",
        unitPrice: "20000.0000",
        netUnitPrice: "20000.0000",
        lineSubtotalNet: "800000.00",
      });

      // RET-1: Supplier A, Gudang Utama, Barang A, 2026-05-15, TERPOSTING, linked to PO-1
      const [ret1] = await db
        .insert(returPembelian)
        .values({
          documentNumber: "RET-202605-0201",
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po1.id,
          returnedAt: new Date("2026-05-15T10:00:00.000Z"),
          reason: "Barang Rusak",
          notes: "Baut berkarat 10 pcs",
          status: "TERPOSTING",
          createdBy: adminUserId,
        })
        .returning({ id: returPembelian.id });

      await db.insert(returPembelianItems).values({
        returPembelianId: ret1.id,
        barangId: barangAId,
        quantity: "10.00",
        unitCostSnapshot: "10000.0000",
        totalCostSnapshot: "100000.00",
      });

      // 1) Unified list sorted newest-first + pagination (pageSize=2)
      const page1Res = await getRiwayatPembelian(
        new Request(
          "http://localhost/api/pembelian/riwayat?page=1&pageSize=2",
          { headers: { cookie: purchasingCookie } }
        )
      );
      expect(page1Res.status).toBe(200);
      const page1 = await page1Res.json();
      expect(page1.total).toBe(3);
      expect(page1.totalPages).toBe(2);
      expect(page1.items.map((r: { documentNumber: string }) => r.documentNumber)).toEqual([
        "RET-202605-0201",
        "PO-202605-0102",
      ]);
      expect(page1.items[0].documentType).toBe("RET");
      expect(page1.items[0].referenceNumber).toBe("PO-202605-0101");
      expect(page1.items[0].totalValueIdr).toBe("100000.00");

      const page2Res = await getRiwayatPembelian(
        new Request(
          "http://localhost/api/pembelian/riwayat?page=2&pageSize=2",
          { headers: { cookie: purchasingCookie } }
        )
      );
      const page2 = await page2Res.json();
      expect(page2.items.map((r: { documentNumber: string }) => r.documentNumber)).toEqual([
        "PO-202605-0101",
      ]);

      // 2) Filter by documentType=RET
      const retOnlyRes = await getRiwayatPembelian(
        new Request(
          "http://localhost/api/pembelian/riwayat?documentType=RET",
          { headers: { cookie: adminCookie } }
        )
      );
      const retOnly = await retOnlyRes.json();
      expect(retOnly.total).toBe(1);
      expect(retOnly.items[0].documentNumber).toBe("RET-202605-0201");

      // 3) Filter by pemasokId + gudangId + barangId + date range + status + search q
      const filteredRes = await getRiwayatPembelian(
        new Request(
          `http://localhost/api/pembelian/riwayat?pemasokId=${pemasokBId}&gudangId=${gudangCabangId}&barangId=${barangBId}&from=2026-05-10&to=2026-05-13&status=DITERBITKAN&q=SKU-B02`,
          { headers: { cookie: adminCookie } }
        )
      );
      const filtered = await filteredRes.json();
      expect(filtered.total).toBe(1);
      expect(filtered.items[0].documentNumber).toBe("PO-202605-0102");

      // 4) CSV export
      const csvRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat?format=csv", {
          headers: { cookie: adminCookie },
        })
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get("content-type")).toContain("text/csv");
      const csvRaw = Buffer.from(await csvRes.arrayBuffer());
      expect(csvRaw[0]).toBe(0xef);
      expect(csvRaw[1]).toBe(0xbb);
      expect(csvRaw[2]).toBe(0xbf);
      const csvText = csvRaw.toString("utf8");
      expect(csvText).toContain("PO-202605-0101");
      expect(csvText).toContain("PO-202605-0102");
      expect(csvText).toContain("RET-202605-0201");

      // 5) XLSX export (parseable by ExcelJS)
      const xlsxRes = await getRiwayatPembelian(
        new Request(
          "http://localhost/api/pembelian/riwayat?format=xlsx&documentType=PO",
          { headers: { cookie: adminCookie } }
        )
      );
      expect(xlsxRes.status).toBe(200);
      expect(xlsxRes.headers.get("content-type")).toContain(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
      const sheet = wb.worksheets[0];
      expect(sheet).toBeDefined();
      const allCellText = sheet
        .getSheetValues()
        .flat()
        .map((v) => String(v ?? ""))
        .join(" ");
      expect(allCellText).toContain("PO-202605-0101");
      expect(allCellText).toContain("PO-202605-0102");
      expect(allCellText).not.toContain("RET-202605-0201");

      // 6) PDF export (valid %PDF- header)
      const pdfRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat?format=pdf", {
          headers: { cookie: adminCookie },
        })
      );
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get("content-type")).toContain("application/pdf");
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
      expect(pdfBuf.length).toBeGreaterThan(500);

      // 7) Invalid format -> 400
      const badFmtRes = await getRiwayatPembelian(
        new Request("http://localhost/api/pembelian/riwayat?format=xml", {
          headers: { cookie: adminCookie },
        })
      );
      expect(badFmtRes.status).toBe(400);
    });
  });
});
