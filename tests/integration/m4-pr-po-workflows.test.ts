import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  barangMasuk,
  gudang,
  pemasok,
  persetujuanRequests,
  pesananPembelian,
  satuan,
  storeSettings,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  GET as listPrRoute,
  POST as createPrRoute,
} from "@/app/api/permintaan-pembelian/route";
import {
  GET as getPrRoute,
  PATCH as patchPrRoute,
} from "@/app/api/permintaan-pembelian/[id]/route";
import { POST as submitPrRoute } from "@/app/api/permintaan-pembelian/[id]/submit/route";
import { POST as withdrawPrRoute } from "@/app/api/permintaan-pembelian/[id]/withdraw/route";
import { POST as cancelPrRoute } from "@/app/api/permintaan-pembelian/[id]/cancel/route";
import {
  GET as listPoRoute,
  POST as createPoRoute,
} from "@/app/api/pesanan-pembelian/route";
import {
  GET as getPoRoute,
  PATCH as patchPoRoute,
} from "@/app/api/pesanan-pembelian/[id]/route";
import { POST as submitPoRoute } from "@/app/api/pesanan-pembelian/[id]/submit/route";
import { POST as withdrawPoRoute } from "@/app/api/pesanan-pembelian/[id]/withdraw/route";
import { POST as cancelPoRoute } from "@/app/api/pesanan-pembelian/[id]/cancel/route";
import { POST as shortClosePoRoute } from "@/app/api/pesanan-pembelian/[id]/short-close/route";
import { GET as getPoPdfRoute } from "@/app/api/pesanan-pembelian/[id]/pdf/route";
import { GET as getPersetujuanDetailRoute } from "@/app/api/persetujuan/[id]/route";
import { POST as approvePersetujuanRoute } from "@/app/api/persetujuan/[id]/approve/route";
import { POST as rejectPersetujuanRoute } from "@/app/api/persetujuan/[id]/reject/route";
import { PUT as putPembelianSettingsRoute } from "@/app/api/pengaturan/pembelian/route";
import {
  startTestDatabase,
  type TestDatabase,
} from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function authedReq(url: string, token: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, { ...init, headers });
}

describe("M4.2 Permintaan Pembelian (PR) & Pesanan Pembelian (PO) Workflows (#60)", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;

  let superAdminToken: string;
  let adminToken: string;
  let managerToken: string;
  let staffToken: string;
  let purchasingToken: string;
  let viewerToken: string;
  let purchasingId: number;

  let gudangUtamaId: number;
  let gudangCabangId: number;
  let pemasokAId: number;
  let pemasokBId: number;
  let barangAId: number;
  let barangBId: number;

  beforeAll(async () => {
    prevDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-m4-pr-po";
    await runMigrations(testDb.connectionString);
    // Verify 0017 migration is idempotent when run a second time
    await runMigrations(testDb.connectionString);
    await closePool();
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
    if (prevDatabaseUrl !== undefined) {
      process.env.DATABASE_URL = prevDatabaseUrl;
    } else {
      delete process.env.DATABASE_URL;
    }
  });

  beforeEach(async () => {
    await testDb.pool.query(`
      TRUNCATE TABLE
        pr_po_conversions,
        pesanan_pembelian_items,
        pesanan_pembelian,
        permintaan_pembelian_items,
        permintaan_pembelian,
        persetujuan_history,
        persetujuan_requests,
        barang_masuk_items,
        barang_masuk,
        audit_log,
        gudang,
        pemasok,
        barang,
        satuan,
        document_numbering_counters,
        store_settings,
        users
      RESTART IDENTITY CASCADE
    `);

    await testDb.pool.query(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES
        ('pembelian', '{"defaultPpnPercent":11,"defaultPaymentTermsDays":30,"requirePrApproval":true,"requirePoApproval":true,"poApprovalThresholdIdr":0,"overduePoGraceDays":0}'::jsonb, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    `);

    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "PT Nusantara Logistik",
      addressContact: "Jl. Sudirman No. 10, Jakarta",
      npwp: "01.234.567.8-901.000",
      telepon: "021-5550199",
      emailUsaha: "purchasing@nusantara.id",
      website: "https://nusantara.id",
      setupCompletedAt: new Date(),
    });

    const [superAdmin, admin, manager, staff, purchasing, viewer] = await db
      .insert(users)
      .values([
        {
          username: "super_po",
          email: "super@po.id",
          namaLengkap: "Super PO",
          passwordHash: "hash",
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "admin_po",
          email: "admin@po.id",
          namaLengkap: "Admin PO",
          passwordHash: "hash",
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "mgr_po",
          email: "mgr@po.id",
          namaLengkap: "Manajer Gudang",
          passwordHash: "hash",
          roleId: roleIds.warehouse_manager,
          isActive: true,
        },
        {
          username: "staf_po",
          email: "staf@po.id",
          namaLengkap: "Staf Gudang",
          passwordHash: "hash",
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "buyer_po",
          email: "buyer@po.id",
          namaLengkap: "Staf Pembelian",
          passwordHash: "hash",
          roleId: roleIds.purchasing_staff,
          isActive: true,
        },
        {
          username: "viewer_po",
          email: "viewer@po.id",
          namaLengkap: "Pemantau",
          passwordHash: "hash",
          roleId: roleIds.viewer,
          isActive: true,
        },
      ])
      .returning();

    purchasingId = purchasing!.id;
    superAdminToken = createSessionToken(superAdmin!.id, 1);
    adminToken = createSessionToken(admin!.id, 1);
    managerToken = createSessionToken(manager!.id, 1);
    staffToken = createSessionToken(staff!.id, 1);
    purchasingToken = createSessionToken(purchasing!.id, 1);
    viewerToken = createSessionToken(viewer!.id, 1);

    const [gUtama, gCabang] = await db
      .insert(gudang)
      .values([
        { kodeGudang: "GDG-01", namaGudang: "Gudang Utama", isDefault: true },
        { kodeGudang: "GDG-02", namaGudang: "Gudang Cabang", isDefault: false },
      ])
      .returning();
    gudangUtamaId = gUtama!.id;
    gudangCabangId = gCabang!.id;

    const [supA, supB] = await db
      .insert(pemasok)
      .values([
        {
          kodePemasok: "SUP-01",
          namaPemasok: "PT Pemasok Alpha",
          contactPerson: "Budi",
          phone: "0812345678",
          email: "sales@alpha.id",
          address: "Jl. Industri 1",
          paymentTermsDays: 45,
        },
        {
          kodePemasok: "SUP-02",
          namaPemasok: "CV Pemasok Beta",
          paymentTermsDays: 14,
        },
      ])
      .returning();
    pemasokAId = supA!.id;
    pemasokBId = supB!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [bA, bB] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-PR-01",
          namaBarang: "Kabel NYA 2.5mm",
          satuanId: pcs!.id,
          hargaBeliDefault: "15000.00",
        },
        {
          kodeSku: "SKU-PR-02",
          namaBarang: "MCB 16A",
          satuanId: pcs!.id,
          hargaBeliDefault: "42000.00",
        },
      ])
      .returning();
    barangAId = bA!.id;
    barangBId = bB!.id;
  });

  async function findPendingApprovalId(docType: "PR" | "PO", docId: number) {
    const db = getDb();
    const [row] = await db
      .select({ id: persetujuanRequests.id })
      .from(persetujuanRequests)
      .where(eq(persetujuanRequests.documentId, docId))
      .orderBy(persetujuanRequests.id);
    const all = await db
      .select()
      .from(persetujuanRequests)
      .where(eq(persetujuanRequests.documentType, docType));
    const active = all.find(
      (r) => r.documentId === docId && r.status === "MENUNGGU"
    );
    return active?.id ?? row?.id ?? 0;
  }

  it("handles full PR lifecycle: draft -> submit -> withdraw -> reject -> revise same number -> approve, plus direct approve when toggle OFF", async () => {
    // Create PR with default hargaBeliDefault prefill
    const createRes = await createPrRoute(
      authedReq("http://localhost/api/permintaan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          neededByDate: "2026-06-15",
          suggestedPemasokId: pemasokAId,
          notes: "Kebutuhan proyek Q2",
          items: [{ barangId: barangAId, quantityRequested: "10" }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.documentNumber).toMatch(/^PR-/);
    expect(created.status).toBe("DRAFT");
    expect(created.items[0].estimatedUnitPrice).toBe("15000.0000");
    expect(created.totalEstimatedIdr).toBe("150000.00");

    // Submit PR -> MENUNGGU_PERSETUJUAN
    const submitRes = await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${created.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(submitRes.status).toBe(200);
    expect((await submitRes.json()).item.status).toBe("MENUNGGU_PERSETUJUAN");

    // Verify GET /api/persetujuan/[id] returns full PR preview
    const reqId1 = await findPendingApprovalId("PR", created.id);
    const previewRes = await getPersetujuanDetailRoute(
      authedReq(`http://localhost/api/persetujuan/${reqId1}`, adminToken),
      { params: Promise.resolve({ id: String(reqId1) }) }
    );
    expect(previewRes.status).toBe(200);
    const previewBody = await previewRes.json();
    expect(previewBody.preview.documentNumber).toBe(created.documentNumber);
    expect(previewBody.preview.lines).toHaveLength(1);

    // Warehouse manager lacks persetujuan_pembelian:approve -> 403
    const mgrApproveRes = await approvePersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan/${reqId1}/approve`,
        managerToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(reqId1) }) }
    );
    expect(mgrApproveRes.status).toBe(403);

    // Withdraw back to DRAFT
    const withdrawRes = await withdrawPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${created.id}/withdraw`,
        purchasingToken,
        { method: "POST", body: JSON.stringify({ note: "Ubah jumlah" }) }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(withdrawRes.status).toBe(200);
    expect((await withdrawRes.json()).item.status).toBe("DRAFT");

    // Resubmit then reject with reason
    await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${created.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    const reqId2 = await findPendingApprovalId("PR", created.id);
    const rejectRes = await rejectPersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan/${reqId2}/reject`,
        adminToken,
        {
          method: "POST",
          body: JSON.stringify({ note: "Kurangi menjadi 8 pcs" }),
        }
      ),
      { params: Promise.resolve({ id: String(reqId2) }) }
    );
    expect(rejectRes.status).toBe(200);

    // Revise on the exact same document number
    const patchRes = await patchPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${created.id}`,
        purchasingToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            gudangId: gudangUtamaId,
            notes: "Revisi jumlah ke 8",
            items: [
              {
                barangId: barangAId,
                quantityRequested: "8",
                estimatedUnitPrice: "15000",
              },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).item;
    expect(patched.documentNumber).toBe(created.documentNumber);
    expect(patched.rejectedReason).toBe("Kurangi menjadi 8 pcs");

    // Resubmit & approve -> DISETUJUI
    const resubmitRes = await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${created.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(resubmitRes.status).toBe(200);
    expect((await resubmitRes.json()).item.revisionCount).toBe(1);

    const reqId3 = await findPendingApprovalId("PR", created.id);
    const approveRes = await approvePersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan/${reqId3}/approve`,
        adminToken,
        { method: "POST", body: JSON.stringify({ note: "OK" }) }
      ),
      { params: Promise.resolve({ id: String(reqId3) }) }
    );
    expect(approveRes.status).toBe(200);

    const afterApprove = await getPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${created.id}`,
        purchasingToken
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect((await afterApprove.json()).item.status).toBe("DISETUJUI");

    // Direct DISETUJUI when requirePrApproval is OFF
    const toggleRes = await putPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          defaultPpnPercent: 11,
          defaultPaymentTermsDays: 30,
          requirePrApproval: false,
          requirePoApproval: true,
          poApprovalThresholdIdr: 0,
          overduePoGraceDays: 0,
        }),
      })
    );
    expect(toggleRes.status).toBe(200);

    const pr2Res = await createPrRoute(
      authedReq("http://localhost/api/permintaan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [{ barangId: barangBId, quantityRequested: "5" }],
        }),
      })
    );
    const pr2 = (await pr2Res.json()).item;
    const directSubmit = await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${pr2.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(pr2.id) }) }
    );
    expect(directSubmit.status).toBe(200);
    expect((await directSubmit.json()).item.status).toBe("DISETUJUI");

    // Cancel PR from DRAFT
    const pr3Res = await createPrRoute(
      authedReq("http://localhost/api/permintaan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [{ barangId: barangAId, quantityRequested: "2" }],
        }),
      })
    );
    const pr3 = (await pr3Res.json()).item;
    const cancelRes = await cancelPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${pr3.id}/cancel`,
        purchasingToken,
        { method: "POST", body: JSON.stringify({ note: "Batal" }) }
      ),
      { params: Promise.resolve({ id: String(pr3.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).item.status).toBe("DIBATALKAN");
  });

  it("computes exact BigInt PO line discounts (% and nominal) + header PPN, enforces approval threshold, and generates valid PDF", async () => {
    // Set PO threshold to Rp 500,000
    await putPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          defaultPpnPercent: 11,
          defaultPaymentTermsDays: 30,
          requirePrApproval: false,
          requirePoApproval: true,
          poApprovalThresholdIdr: 500000,
          overduePoGraceDays: 0,
        }),
      })
    );

    // Missing expectedDate -> 400
    const badPoRes = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          items: [
            { barangId: barangAId, quantityOrdered: "3", unitPrice: "10000" },
          ],
        }),
      })
    );
    expect(badPoRes.status).toBe(400);

    // Small PO below Rp 500,000:
    // Line 1: qty 3, unitPrice 10000, PERCENT 10% -> netUnitPrice 9000.0000, lineSubtotalNet 27000.00
    // Line 2: qty 3, unitPrice 20000, NOMINAL 10000 -> lineSubtotalNet 50000.00, netUnitPrice 16666.6667 (4dp half-up)
    // Subtotal net = 77000.00; PPN 11% = 8470.00; Grand total = 85470.00
    const smallPoRes = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-01",
          items: [
            {
              barangId: barangAId,
              quantityOrdered: "3",
              unitPrice: "10000",
              discountType: "PERCENT",
              discountValue: "10",
            },
            {
              barangId: barangBId,
              quantityOrdered: "3",
              unitPrice: "20000",
              discountType: "NOMINAL",
              discountValue: "10000",
            },
          ],
        }),
      })
    );
    expect(smallPoRes.status).toBe(201);
    const smallPo = (await smallPoRes.json()).item;
    expect(smallPo.documentNumber).toMatch(/^PO-/);
    expect(smallPo.paymentTermsDays).toBe(45); // prefilled from pemasokA
    expect(smallPo.ppnPercent).toBe("11.00"); // prefilled from settings
    expect(smallPo.items[0].netUnitPrice).toBe("9000.0000");
    expect(smallPo.items[0].lineSubtotalNet).toBe("27000.00");
    expect(smallPo.items[1].netUnitPrice).toBe("16666.6667");
    expect(smallPo.items[1].lineSubtotalNet).toBe("50000.00");
    expect(smallPo.subtotalNet).toBe("77000.00");
    expect(smallPo.ppnAmount).toBe("8470.00");
    expect(smallPo.grandTotal).toBe("85470.00");

    // Submit below threshold -> directly DITERBITKAN
    const submitSmall = await submitPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${smallPo.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(smallPo.id) }) }
    );
    expect(submitSmall.status).toBe(200);
    expect((await submitSmall.json()).item.status).toBe("DITERBITKAN");

    // Large PO >= Rp 500,000 -> goes to MENUNGGU_PERSETUJUAN
    const largePoRes = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokBId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-05",
          ppnPercent: "11",
          items: [
            {
              barangId: barangBId,
              quantityOrdered: "20",
              unitPrice: "30000",
            },
          ],
        }),
      })
    );
    const largePo = (await largePoRes.json()).item;
    expect(largePo.grandTotal).toBe("666000.00");

    const submitLarge = await submitPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${largePo.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(largePo.id) }) }
    );
    expect(submitLarge.status).toBe(200);
    expect((await submitLarge.json()).item.status).toBe("MENUNGGU_PERSETUJUAN");

    const poReqId = await findPendingApprovalId("PO", largePo.id);
    const poPreview = await getPersetujuanDetailRoute(
      authedReq(`http://localhost/api/persetujuan/${poReqId}`, adminToken),
      { params: Promise.resolve({ id: String(poReqId) }) }
    );
    expect(poPreview.status).toBe(200);
    expect((await poPreview.json()).preview.documentNumber).toBe(
      largePo.documentNumber
    );

    const approvePo = await approvePersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan/${poReqId}/approve`,
        adminToken,
        { method: "POST", body: JSON.stringify({ note: "Disetujui" }) }
      ),
      { params: Promise.resolve({ id: String(poReqId) }) }
    );
    expect(approvePo.status).toBe(200);

    const poAfter = await getPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${largePo.id}`,
        purchasingToken
      ),
      { params: Promise.resolve({ id: String(largePo.id) }) }
    );
    expect((await poAfter.json()).item.status).toBe("DITERBITKAN");

    // PDF generation check
    const pdfRes = await getPoPdfRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${smallPo.id}/pdf`,
        purchasingToken
      ),
      { params: Promise.resolve({ id: String(smallPo.id) }) }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfBytes.length).toBeGreaterThan(1000);
  });

  it("supports PR -> PO split & merge conversion, rejects cross-gudang merge and over-conversion, and restores PR quota on PO cancel", async () => {
    // Turn off PR approval for quick setup
    await putPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          defaultPpnPercent: 0,
          defaultPaymentTermsDays: 30,
          requirePrApproval: false,
          requirePoApproval: false,
          poApprovalThresholdIdr: 0,
          overduePoGraceDays: 0,
        }),
      })
    );

    // Create & approve PR-1 (Gudang Utama, barangA qty 10)
    const pr1 = (
      await (
        await createPrRoute(
          authedReq(
            "http://localhost/api/permintaan-pembelian",
            purchasingToken,
            {
              method: "POST",
              body: JSON.stringify({
                gudangId: gudangUtamaId,
                items: [{ barangId: barangAId, quantityRequested: "10" }],
              }),
            }
          )
        )
      ).json()
    ).item;
    await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${pr1.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(pr1.id) }) }
    );

    // Create & approve PR-2 (Gudang Utama, barangA qty 5)
    const pr2 = (
      await (
        await createPrRoute(
          authedReq(
            "http://localhost/api/permintaan-pembelian",
            purchasingToken,
            {
              method: "POST",
              body: JSON.stringify({
                gudangId: gudangUtamaId,
                items: [{ barangId: barangAId, quantityRequested: "5" }],
              }),
            }
          )
        )
      ).json()
    ).item;
    await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${pr2.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(pr2.id) }) }
    );

    // Create & approve PR-3 (Gudang Cabang, barangA qty 4)
    const pr3 = (
      await (
        await createPrRoute(
          authedReq(
            "http://localhost/api/permintaan-pembelian",
            purchasingToken,
            {
              method: "POST",
              body: JSON.stringify({
                gudangId: gudangCabangId,
                items: [{ barangId: barangAId, quantityRequested: "4" }],
              }),
            }
          )
        )
      ).json()
    ).item;
    await submitPrRoute(
      authedReq(
        `http://localhost/api/permintaan-pembelian/${pr3.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(pr3.id) }) }
    );

    // Reject cross-gudang merge (PR-3 is Gudang Cabang, PO is Gudang Utama) -> 400
    const crossGudangRes = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-10",
          items: [
            {
              barangId: barangAId,
              quantityOrdered: "4",
              unitPrice: "15000",
              prConversions: [{ prItemId: pr3.items[0].id, quantity: "4" }],
            },
          ],
        }),
      })
    );
    expect(crossGudangRes.status).toBe(400);

    // SPLIT + MERGE:
    // PO-1 takes 4 from PR-1 and 5 from PR-2 (merged into one PO line of qty 9!)
    const po1Res = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-10",
          items: [
            {
              barangId: barangAId,
              quantityOrdered: "9",
              unitPrice: "15000",
              prConversions: [
                { prItemId: pr1.items[0].id, quantity: "4" },
                { prItemId: pr2.items[0].id, quantity: "5" },
              ],
            },
          ],
        }),
      })
    );
    expect(po1Res.status).toBe(201);
    const po1 = (await po1Res.json()).item;

    // PR-1 should be DIKONVERSI_SEBAGIAN (4/10), PR-2 should be DIKONVERSI (5/5)
    const pr1Mid = (
      await (
        await getPrRoute(
          authedReq(
            `http://localhost/api/permintaan-pembelian/${pr1.id}`,
            purchasingToken
          ),
          { params: Promise.resolve({ id: String(pr1.id) }) }
        )
      ).json()
    ).item;
    expect(pr1Mid.status).toBe("DIKONVERSI_SEBAGIAN");
    expect(pr1Mid.items[0].quantityConverted).toBe("4.00");
    expect(pr1Mid.items[0].quantityRemaining).toBe("6.00");

    const pr2Mid = (
      await (
        await getPrRoute(
          authedReq(
            `http://localhost/api/permintaan-pembelian/${pr2.id}`,
            purchasingToken
          ),
          { params: Promise.resolve({ id: String(pr2.id) }) }
        )
      ).json()
    ).item;
    expect(pr2Mid.status).toBe("DIKONVERSI");

    // PO-2 splits remaining 6 from PR-1 to Pemasok B -> PR-1 becomes DIKONVERSI
    const po2Res = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokBId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-12",
          items: [
            {
              barangId: barangAId,
              quantityOrdered: "6",
              unitPrice: "14500",
              prConversions: [{ prItemId: pr1.items[0].id, quantity: "6" }],
            },
          ],
        }),
      })
    );
    expect(po2Res.status).toBe(201);
    const po2 = (await po2Res.json()).item;

    const pr1Full = (
      await (
        await getPrRoute(
          authedReq(
            `http://localhost/api/permintaan-pembelian/${pr1.id}`,
            purchasingToken
          ),
          { params: Promise.resolve({ id: String(pr1.id) }) }
        )
      ).json()
    ).item;
    expect(pr1Full.status).toBe("DIKONVERSI");

    // Over-converting PR-1 now fails with 409
    const overRes = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-15",
          items: [
            {
              barangId: barangAId,
              quantityOrdered: "1",
              unitPrice: "15000",
              prConversions: [{ prItemId: pr1.items[0].id, quantity: "1" }],
            },
          ],
        }),
      })
    );
    expect(overRes.status).toBe(409);

    // Issue PO-1 then cancel PO-1 -> restores 4 to PR-1 (DIKONVERSI_SEBAGIAN) and 5 to PR-2 (DISETUJUI)
    await submitPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po1.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(po1.id) }) }
    );

    const cancelPo1 = await cancelPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po1.id}/cancel`,
        purchasingToken,
        { method: "POST", body: JSON.stringify({ note: "Pemasok kehabisan stok" }) }
      ),
      { params: Promise.resolve({ id: String(po1.id) }) }
    );
    expect(cancelPo1.status).toBe(200);
    expect((await cancelPo1.json()).item.status).toBe("DIBATALKAN");

    const pr1Restored = (
      await (
        await getPrRoute(
          authedReq(
            `http://localhost/api/permintaan-pembelian/${pr1.id}`,
            purchasingToken
          ),
          { params: Promise.resolve({ id: String(pr1.id) }) }
        )
      ).json()
    ).item;
    expect(pr1Restored.status).toBe("DIKONVERSI_SEBAGIAN");
    expect(pr1Restored.items[0].quantityConverted).toBe("6.00");

    const pr2Restored = (
      await (
        await getPrRoute(
          authedReq(
            `http://localhost/api/permintaan-pembelian/${pr2.id}`,
            purchasingToken
          ),
          { params: Promise.resolve({ id: String(pr2.id) }) }
        )
      ).json()
    ).item;
    expect(pr2Restored.status).toBe("DISETUJUI");
    expect(pr2Restored.items[0].quantityConverted).toBe("0.00");

    // Verify PO-2 cannot be cancelled once a posted barang_masuk exists against it
    await submitPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po2.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(po2.id) }) }
    );
    const db = getDb();
    await db.insert(barangMasuk).values({
      documentNumber: "INB-TEST-PO2-001",
      gudangId: gudangUtamaId,
      sourceType: "PESANAN_PEMBELIAN",
      pesananPembelianId: po2.id,
      pemasokId: pemasokBId,
      status: "TERPOSTING",
      createdBy: purchasingId,
      postedBy: purchasingId,
      postedAt: new Date(),
    });
    const blockedCancel = await cancelPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po2.id}/cancel`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(po2.id) }) }
    );
    expect(blockedCancel.status).toBe(409);
  });

  it("enforces Tutup PO (Short-Close) only on DITERIMA_SEBAGIAN with mandatory note, and enforces RBAC", async () => {
    const poRes = await createPoRoute(
      authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
        method: "POST",
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-07-20",
          items: [
            { barangId: barangAId, quantityOrdered: "10", unitPrice: "15000" },
          ],
        }),
      })
    );
    const po = (await poRes.json()).item;

    // Short-close from DRAFT -> 409
    const scDraft = await shortClosePoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po.id}/short-close`,
        purchasingToken,
        { method: "POST", body: JSON.stringify({ note: "Tutup" }) }
      ),
      { params: Promise.resolve({ id: String(po.id) }) }
    );
    expect(scDraft.status).toBe(409);

    // Move PO to DITERIMA_SEBAGIAN (simulating partial receipt)
    const db = getDb();
    await db
      .update(pesananPembelian)
      .set({ status: "DITERIMA_SEBAGIAN" })
      .where(eq(pesananPembelian.id, po.id));

    // Empty note -> 400
    const scEmpty = await shortClosePoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po.id}/short-close`,
        purchasingToken,
        { method: "POST", body: JSON.stringify({ note: "   " }) }
      ),
      { params: Promise.resolve({ id: String(po.id) }) }
    );
    expect(scEmpty.status).toBe(400);

    // Valid short-close -> SELESAI & isShortClosed = true
    const scOk = await shortClosePoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${po.id}/short-close`,
        purchasingToken,
        {
          method: "POST",
          body: JSON.stringify({ note: "Sisa 4 pcs discontinue dari pemasok" }),
        }
      ),
      { params: Promise.resolve({ id: String(po.id) }) }
    );
    expect(scOk.status).toBe(200);
    const closed = (await scOk.json()).item;
    expect(closed.status).toBe("SELESAI");
    expect(closed.isShortClosed).toBe(true);
    expect(closed.shortCloseNote).toBe("Sisa 4 pcs discontinue dari pemasok");

    // RBAC checks: Staf Gudang & Pemantau denied PR & PO routes
    expect(
      (
        await listPrRoute(
          authedReq("http://localhost/api/permintaan-pembelian", staffToken)
        )
      ).status
    ).toBe(403);
    expect(
      (
        await listPoRoute(
          authedReq("http://localhost/api/pesanan-pembelian", viewerToken)
        )
      ).status
    ).toBe(403);
    expect(
      (
        await createPoRoute(
          authedReq("http://localhost/api/pesanan-pembelian", managerToken, {
            method: "POST",
            body: JSON.stringify({}),
          })
        )
      ).status
    ).toBe(403);

    // Withdraw & patch on PO works for purchasing staff
    const poDraft = (
      await (
        await createPoRoute(
          authedReq("http://localhost/api/pesanan-pembelian", purchasingToken, {
            method: "POST",
            body: JSON.stringify({
              pemasokId: pemasokAId,
              gudangId: gudangUtamaId,
              expectedDate: "2026-07-25",
              items: [
                {
                  barangId: barangAId,
                  quantityOrdered: "2",
                  unitPrice: "15000",
                },
              ],
            }),
          })
        )
      ).json()
    ).item;
    const patchedPo = await patchPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${poDraft.id}`,
        purchasingToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            pemasokId: pemasokAId,
            gudangId: gudangUtamaId,
            expectedDate: "2026-07-26",
            items: [
              { barangId: barangAId, quantityOrdered: "3", unitPrice: "15000" },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(poDraft.id) }) }
    );
    expect(patchedPo.status).toBe(200);

    await submitPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${poDraft.id}/submit`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(poDraft.id) }) }
    );
    const withdrawnPo = await withdrawPoRoute(
      authedReq(
        `http://localhost/api/pesanan-pembelian/${poDraft.id}/withdraw`,
        purchasingToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(poDraft.id) }) }
    );
    expect(withdrawnPo.status).toBe(200);
    expect((await withdrawnPo.json()).item.status).toBe("DRAFT");
  });
});
