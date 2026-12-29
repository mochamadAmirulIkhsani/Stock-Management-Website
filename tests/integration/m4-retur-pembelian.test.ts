import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  barangMasuk,
  gudang,
  lokasiGudang,
  mutasiStok,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  satuan,
  stokGudang,
  storeSettings,
  systemSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { POST as postLogin } from "@/app/api/auth/login/route";
import {
  GET as getReturList,
  POST as postReturCreate,
} from "@/app/api/retur-pembelian/route";
import {
  GET as getReturDetail,
  PATCH as patchReturDraft,
} from "@/app/api/retur-pembelian/[id]/route";
import { POST as postReturPost } from "@/app/api/retur-pembelian/[id]/post/route";
import { POST as postReturCancel } from "@/app/api/retur-pembelian/[id]/cancel/route";
import { POST as postReturVoid } from "@/app/api/retur-pembelian/[id]/void/route";
import { POST as postBarangMasukCreate } from "@/app/api/barang-masuk/route";
import { POST as postBarangMasukVoid } from "@/app/api/barang-masuk/[id]/void/route";
import { POST as postPoCreate } from "@/app/api/pesanan-pembelian/route";
import { POST as postPoSubmit } from "@/app/api/pesanan-pembelian/[id]/submit/route";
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

describe("M4.4: Retur Pembelian (RET) & Ledger RETUR_PEMBELIAN (#62)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let purchasingCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let lokasiUtamaAId: number;
  let pemasokAId: number;
  let pemasokBId: number;
  let barangAId: number;
  let barangBId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-m4-retur-pembelian";
    await runMigrations(testDb.connectionString);
    // Verify 0019_m4_retur_pembelian is idempotent
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, persetujuan_history, persetujuan_requests, pr_po_conversions, retur_pembelian_items, retur_pembelian, barang_masuk_items, barang_masuk, pesanan_pembelian_items, pesanan_pembelian, permintaan_pembelian_items, permintaan_pembelian, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, pemasok, barang, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko M4.4 Retur",
      setupCompletedAt: new Date(),
    });

    await db
      .insert(systemSettings)
      .values({ key: "pembelian", value: { requirePoApproval: false } })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: { requirePoApproval: false } },
      });

    await db.insert(users).values([
      {
        username: "admin_m44",
        email: "admin@m44.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleIds.admin,
        isActive: true,
      },
      {
        username: "beli_m44",
        email: "beli@m44.id",
        passwordHash: hashPassword("BeliSandi123!"),
        roleId: roleIds.purchasing_staff,
        isActive: true,
      },
      {
        username: "staf_m44",
        email: "staf@m44.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
      {
        username: "viewer_m44",
        email: "viewer@m44.id",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleIds.viewer,
        isActive: true,
      },
    ]);

    const insertedGudang = await db
      .insert(gudang)
      .values([
        {
          kodeGudang: "GDG-UTAMA",
          namaGudang: "Gudang Utama",
          isDefault: true,
          isArchived: false,
        },
        {
          kodeGudang: "GDG-CABANG",
          namaGudang: "Gudang Cabang",
          isDefault: false,
          isArchived: false,
        },
      ])
      .returning();
    gudangUtamaId = insertedGudang[0]!.id;
    gudangCabangId = insertedGudang[1]!.id;

    const [lok] = await db
      .insert(lokasiGudang)
      .values({
        gudangId: gudangUtamaId,
        kodeLokasi: "RAK-A1",
        namaLokasi: "Rak A1",
      })
      .returning();
    lokasiUtamaAId = lok!.id;

    const insertedPemasok = await db
      .insert(pemasok)
      .values([
        {
          kodePemasok: "SUP-001",
          namaPemasok: "PT Pemasok Utama",
          isArchived: false,
        },
        {
          kodePemasok: "SUP-002",
          namaPemasok: "CV Pemasok Kedua",
          isArchived: false,
        },
      ])
      .returning();
    pemasokAId = insertedPemasok[0]!.id;
    pemasokBId = insertedPemasok[1]!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();

    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-RET-A",
          namaBarang: "Kabel NYM 3x2.5",
          satuanId: pcs!.id,
          sisaStok: "0.00",
          stokMinimum: "0.00",
          hargaBeliDefault: "10000.0000",
          isArchived: false,
        },
        {
          kodeSku: "SKU-RET-B",
          namaBarang: "Stop Kontak 4 Lubang",
          satuanId: pcs!.id,
          sisaStok: "0.00",
          stokMinimum: "0.00",
          hargaBeliDefault: "25000.0000",
          isArchived: false,
        },
      ])
      .returning();
    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;

    adminCookie = await signInAs("admin_m44", "AdminSandi123!");
    purchasingCookie = await signInAs("beli_m44", "BeliSandi123!");
    staffCookie = await signInAs("staf_m44", "StafSandi123!");
    viewerCookie = await signInAs("viewer_m44", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  async function createAndIssuePo(
    qtyOrdered: string,
    unitPrice: string,
    gudangId = gudangUtamaId
  ) {
    const createRes = await postPoCreate(
      new Request("http://localhost/api/pesanan-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId,
          expectedDate: new Date(Date.now() + 86400000 * 3).toISOString(),
          ppnPercent: "0",
          items: [
            {
              barangId: barangAId,
              quantityOrdered: qtyOrdered,
              unitPrice,
              discountType: "NONE",
              discountValue: "0",
            },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const po = (await createRes.json()).item;

    const submitRes = await postPoSubmit(
      new Request(`http://localhost/api/pesanan-pembelian/${po.id}/submit`, {
        method: "POST",
        headers: { Cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(po.id) }) }
    );
    expect(submitRes.status).toBe(200);
    return (await submitRes.json()).item;
  }

  async function receivePo(
    poId: number,
    poItemId: number,
    qty: string,
    unitPrice: string,
    gudangId = gudangUtamaId
  ) {
    const res = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: poId,
          pemasokId: pemasokAId,
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              lokasiId: gudangId === gudangUtamaId ? lokasiUtamaAId : null,
              pesananPembelianItemId: poItemId,
              quantity: qty,
              hargaBeliSatuan: unitPrice,
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(201);
    return (await res.json()).item;
  }

  async function seedInboundStock(
    qtyA: string,
    costA: string,
    gudangId = gudangUtamaId
  ) {
    const res = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId,
          sourceType: "LANGSUNG",
          pemasokId: pemasokAId,
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              lokasiId: gudangId === gudangUtamaId ? lokasiUtamaAId : null,
              quantity: qtyA,
              hargaBeliSatuan: costA,
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    return json.item;
  }

  it("creates and posts a standalone LANGSUNG return with RET numbering and exact MWA deduction costing", async () => {
    // Seed 10 @ 10,000 then 10 @ 20,000 -> MWA = 15,000.0000, qty = 20, value = 300,000.00
    await seedInboundStock("10", "10000");
    await seedInboundStock("10", "20000");

    const createRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "LANGSUNG",
          reason: "Barang Rusak",
          notes: "Retur 4 pcs rusak saat inspeksi",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaAId,
              quantity: "4",
              notes: "Isolasi terkelupas",
            },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.documentNumber).toMatch(/^RET-/);
    expect(created.status).toBe("TERPOSTING");
    expect(created.sourceType).toBe("LANGSUNG");
    expect(created.items).toHaveLength(1);
    expect(created.items[0].unitCostSnapshot).toBe("15000.0000");
    expect(created.items[0].totalCostSnapshot).toBe("60000.00");

    // Verify stok_gudang MWA: 16 pcs @ 15,000.0000 = 240,000.00
    const db = getDb();
    const [sg] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sg?.sisaStok).toBe("16.00");
    expect(sg?.biayaRataRata).toBe("15000.0000");
    expect(sg?.nilaiPersediaan).toBe("240000.00");

    // Verify mutasi_stok ledger entry has type RETUR_PEMBELIAN & full MWA snapshots
    const ledgerRows = await db
      .select()
      .from(mutasiStok)
      .where(
        and(
          eq(mutasiStok.documentType, "RET"),
          eq(mutasiStok.documentId, created.id)
        )
      );
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]!.type).toBe("RETUR_PEMBELIAN");
    expect(ledgerRows[0]!.quantityDelta).toBe("-4.00");
    expect(ledgerRows[0]!.resultingBalance).toBe("16.00");
    expect(ledgerRows[0]!.unitCost).toBe("15000.0000");
    expect(ledgerRows[0]!.totalCostDelta).toBe("-60000.00");
    expect(ledgerRows[0]!.resultingUnitCost).toBe("15000.0000");
    expect(ledgerRows[0]!.resultingTotalValue).toBe("240000.00");

    // Verify list endpoint returns the document
    const listRes = await getReturList(
      new Request("http://localhost/api/retur-pembelian?status=TERPOSTING", {
        headers: { Cookie: purchasingCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.items).toHaveLength(1);
    expect(listJson.items[0].documentNumber).toBe(created.documentNumber);
  });

  it("resets nilai_persediaan and biaya_rata_rata to 0 when return exhausts warehouse stock", async () => {
    await seedInboundStock("5", "12000");

    const res = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "LANGSUNG",
          reason: "Salah Kirim",
          postImmediately: true,
          items: [{ barangId: barangAId, quantity: "5" }],
        }),
      })
    );
    expect(res.status).toBe(201);

    const db = getDb();
    const [sg] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sg?.sisaStok).toBe("0.00");
    expect(sg?.biayaRataRata).toBe("0.0000");
    expect(sg?.nilaiPersediaan).toBe("0.00");
  });

  it("supports BARANG_MASUK-linked returns, enforces over-return guard, and does not reopen PO receiving quota", async () => {
    const po = await createAndIssuePo("10", "15000");
    const poItemId = po.items[0].id as number;
    const inb = await receivePo(po.id, poItemId, "10", "15000");
    const inbItemId = inb.items[0].id as number;

    // Verify PO is SELESAI with quantityReceived = 10.00
    const db = getDb();
    const [poBefore] = await db
      .select()
      .from(pesananPembelian)
      .where(eq(pesananPembelian.id, po.id));
    expect(poBefore?.status).toBe("SELESAI");

    // Return 6 of 10 via BARANG_MASUK reference
    const ret1Res = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "BARANG_MASUK",
          barangMasukId: inb.id,
          reason: "Barang Rusak",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              barangMasukItemId: inbItemId,
              quantity: "6",
            },
          ],
        }),
      })
    );
    expect(ret1Res.status).toBe(201);
    const ret1 = (await ret1Res.json()).item;
    expect(ret1.status).toBe("TERPOSTING");
    expect(ret1.barangMasukId).toBe(inb.id);
    expect(ret1.pesananPembelianId).toBe(po.id);

    // PO quantity_returned = 6.00, quantity_received STILL 10.00, status STILL SELESAI!
    const [poAfter] = await db
      .select()
      .from(pesananPembelian)
      .where(eq(pesananPembelian.id, po.id));
    const [poItemAfter] = await db
      .select()
      .from(pesananPembelianItems)
      .where(eq(pesananPembelianItems.id, poItemId));
    expect(poAfter?.status).toBe("SELESAI");
    expect(poItemAfter?.quantityReceived).toBe("10.00");
    expect(poItemAfter?.quantityReturned).toBe("6.00");

    // Attempt over-return of 5 (only 4 remaining) -> 409
    const overRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "BARANG_MASUK",
          barangMasukId: inb.id,
          reason: "Barang Rusak",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              barangMasukItemId: inbItemId,
              quantity: "5",
            },
          ],
        }),
      })
    );
    expect(overRes.status).toBe(409);
  });

  it("supports PESANAN_PEMBELIAN-linked returns and enforces over-return & negative-stock guards", async () => {
    const po = await createAndIssuePo("10", "20000");
    const poItemId = po.items[0].id as number;
    await receivePo(po.id, poItemId, "6", "20000");

    // PO is DITERIMA_SEBAGIAN (6 received of 10 ordered)
    const retRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          reason: "Tidak Sesuai Spesifikasi",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: poItemId,
              quantity: "4",
            },
          ],
        }),
      })
    );
    expect(retRes.status).toBe(201);

    const db = getDb();
    const [poAfter] = await db
      .select()
      .from(pesananPembelian)
      .where(eq(pesananPembelian.id, po.id));
    const [poItemAfter] = await db
      .select()
      .from(pesananPembelianItems)
      .where(eq(pesananPembelianItems.id, poItemId));
    expect(poAfter?.status).toBe("DITERIMA_SEBAGIAN");
    expect(poItemAfter?.quantityReceived).toBe("6.00");
    expect(poItemAfter?.quantityReturned).toBe("4.00");

    // Over-return 3 (only 2 left returnable on PO) -> 409
    const overPoRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          reason: "Barang Rusak",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: poItemId,
              quantity: "3",
            },
          ],
        }),
      })
    );
    expect(overPoRes.status).toBe(409);

    // Negative-stock guard on standalone return exceeding remaining 2 pcs in gudangUtama -> 409
    const negRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "LANGSUNG",
          reason: "Barang Rusak",
          postImmediately: true,
          items: [{ barangId: barangAId, quantity: "5" }],
        }),
      })
    );
    expect(negRes.status).toBe(409);
  });

  it("supports DRAFT edit (PATCH), posting, cancellation, and atomic VOID restoring stock, MWA valuation, and PO quantity_returned", async () => {
    const po = await createAndIssuePo("10", "18000");
    const poItemId = po.items[0].id as number;
    const inb = await receivePo(po.id, poItemId, "10", "18000");
    const inbItemId = inb.items[0].id as number;

    // 1. Create DRAFT
    const draftRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "BARANG_MASUK",
          barangMasukId: inb.id,
          reason: "Barang Rusak",
          postImmediately: false,
          items: [
            {
              barangId: barangAId,
              barangMasukItemId: inbItemId,
              quantity: "2",
            },
          ],
        }),
      })
    );
    expect(draftRes.status).toBe(201);
    const draft = (await draftRes.json()).item;
    expect(draft.status).toBe("DRAFT");

    // 2. PATCH DRAFT quantity 2 -> 3
    const patchRes = await patchReturDraft(
      new Request(`http://localhost/api/retur-pembelian/${draft.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "BARANG_MASUK",
          barangMasukId: inb.id,
          reason: "Salah Kirim",
          items: [
            {
              barangId: barangAId,
              barangMasukItemId: inbItemId,
              quantity: "3",
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(draft.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).item;
    expect(patched.reason).toBe("Salah Kirim");
    expect(patched.items[0].quantity).toBe("3.00");

    // 3. POST draft -> TERPOSTING
    const postRes = await postReturPost(
      new Request(`http://localhost/api/retur-pembelian/${draft.id}/post`, {
        method: "POST",
        headers: { Cookie: purchasingCookie },
      }),
      { params: Promise.resolve({ id: String(draft.id) }) }
    );
    expect(postRes.status).toBe(200);
    const posted = (await postRes.json()).item;
    expect(posted.status).toBe("TERPOSTING");

    const db = getDb();
    const [sgAfterPost] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgAfterPost?.sisaStok).toBe("7.00");
    expect(sgAfterPost?.nilaiPersediaan).toBe("126000.00");

    // 4. Atomic VOID by admin (mutasi_stok:void)
    const voidRes = await postReturVoid(
      new Request(`http://localhost/api/retur-pembelian/${draft.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Salah pilih dokumen retur" }),
      }),
      { params: Promise.resolve({ id: String(draft.id) }) }
    );
    expect(voidRes.status).toBe(200);
    const voided = (await voidRes.json()).item;
    expect(voided.status).toBe("DI_VOID");
    expect(voided.voidNote).toBe("Salah pilih dokumen retur");
    expect(voided.mutasi).toHaveLength(2);
    expect(voided.mutasi[0].type).toBe("RETUR_PEMBELIAN");
    expect(voided.mutasi[1].type).toBe("VOID");
    expect(voided.mutasi[1].quantityDelta).toBe("3.00");

    // Verify stock & valuation restored prospectively to 10.00 @ 18,000 = 180,000.00
    const [sgAfterVoid] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgAfterVoid?.sisaStok).toBe("10.00");
    expect(sgAfterVoid?.biayaRataRata).toBe("18000.0000");
    expect(sgAfterVoid?.nilaiPersediaan).toBe("180000.00");

    // Verify PO quantity_returned decremented back to 0.00 while quantity_received untouched
    const [poItemAfterVoid] = await db
      .select()
      .from(pesananPembelianItems)
      .where(eq(pesananPembelianItems.id, poItemId));
    expect(poItemAfterVoid?.quantityReturned).toBe("0.00");
    expect(poItemAfterVoid?.quantityReceived).toBe("10.00");

    // Double VOID rejected with 409
    const doubleVoidRes = await postReturVoid(
      new Request(`http://localhost/api/retur-pembelian/${draft.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Void ulang" }),
      }),
      { params: Promise.resolve({ id: String(draft.id) }) }
    );
    expect(doubleVoidRes.status).toBe(409);

    // 5. Create another DRAFT and cancel it
    const draft2Res = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "LANGSUNG",
          reason: "Lainnya",
          postImmediately: false,
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(draft2Res.status).toBe(201);
    const draft2 = (await draft2Res.json()).item;

    const cancelRes = await postReturCancel(
      new Request(`http://localhost/api/retur-pembelian/${draft2.id}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({ note: "Batal kirim" }),
      }),
      { params: Promise.resolve({ id: String(draft2.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelled = (await cancelRes.json()).item;
    expect(cancelled.status).toBe("DIBATALKAN");
    expect(cancelled.cancelNote).toBe("Batal kirim");
  });

  it("enforces RBAC for retur_pembelian:view, retur_pembelian:create, and mutasi_stok:void", async () => {
    await seedInboundStock("10", "10000");

    // Viewer & Warehouse Staff cannot view or create RET
    const viewerList = await getReturList(
      new Request("http://localhost/api/retur-pembelian", {
        headers: { Cookie: viewerCookie },
      })
    );
    expect(viewerList.status).toBe(403);

    const staffList = await getReturList(
      new Request("http://localhost/api/retur-pembelian", {
        headers: { Cookie: staffCookie },
      })
    );
    expect(staffList.status).toBe(403);

    const staffCreate = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: staffCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "LANGSUNG",
          reason: "Barang Rusak",
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(staffCreate.status).toBe(403);

    // Purchasing Staff can create & post RET, can view detail, but CANNOT VOID (no mutasi_stok:void)
    const createRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "LANGSUNG",
          reason: "Barang Rusak",
          postImmediately: true,
          items: [{ barangId: barangAId, quantity: "2" }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;

    const detailRes = await getReturDetail(
      new Request(`http://localhost/api/retur-pembelian/${created.id}`, {
        headers: { Cookie: purchasingCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(detailRes.status).toBe(200);

    const purchasingVoid = await postReturVoid(
      new Request(`http://localhost/api/retur-pembelian/${created.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({ note: "Coba void tanpa hak akses" }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(purchasingVoid.status).toBe(403);

    // Admin has mutasi_stok:void -> 200
    const adminVoid = await postReturVoid(
      new Request(`http://localhost/api/retur-pembelian/${created.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Admin void sah" }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(adminVoid.status).toBe(200);
  });

  it("blocks VOID on Barang Masuk (409) while a posted Retur Pembelian exists and allows VOID once RET is voided", async () => {
    const po = await createAndIssuePo("10", "15000");
    const poItemId = po.items[0].id as number;
    const inb = await receivePo(po.id, poItemId, "10", "15000");
    const inbItemId = inb.items[0].id as number;

    // 1. Post BARANG_MASUK-linked RET (qty 4)
    const retInbRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "BARANG_MASUK",
          barangMasukId: inb.id,
          reason: "Barang Rusak",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              barangMasukItemId: inbItemId,
              quantity: "4",
            },
          ],
        }),
      })
    );
    expect(retInbRes.status).toBe(201);
    const retInb = (await retInbRes.json()).item;

    // 2. Attempt VOID on INB -> MUST fail with 409 and leave DB unchanged
    const blockedInbVoid = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${inb.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Coba void saat ada RET aktif" }),
      }),
      { params: Promise.resolve({ id: String(inb.id) }) }
    );
    expect(blockedInbVoid.status).toBe(409);

    const db = getDb();
    const [inbUnchanged] = await db
      .select()
      .from(barangMasuk)
      .where(eq(barangMasuk.id, inb.id));
    expect(inbUnchanged?.status).toBe("TERPOSTING");

    const [poItemUnchanged] = await db
      .select()
      .from(pesananPembelianItems)
      .where(eq(pesananPembelianItems.id, poItemId));
    expect(poItemUnchanged?.quantityReceived).toBe("10.00");
    expect(poItemUnchanged?.quantityReturned).toBe("4.00");

    // 3. VOID the INB-linked RET, then create a PO-linked RET (barangMasukId = null)
    const voidRetInb = await postReturVoid(
      new Request(`http://localhost/api/retur-pembelian/${retInb.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Void RET INB dulu" }),
      }),
      { params: Promise.resolve({ id: String(retInb.id) }) }
    );
    expect(voidRetInb.status).toBe(200);

    const retPoRes = await postReturCreate(
      new Request("http://localhost/api/retur-pembelian", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: purchasingCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          reason: "Tidak Sesuai Spesifikasi",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: poItemId,
              quantity: "3",
            },
          ],
        }),
      })
    );
    expect(retPoRes.status).toBe(201);
    const retPo = (await retPoRes.json()).item;

    // Attempt VOID on INB while PO-linked RET exists (would drop quantity_received 10-10=0 < 3) -> 409
    const blockedPoGuard = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${inb.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Coba void saat ada RET PO aktif" }),
      }),
      { params: Promise.resolve({ id: String(inb.id) }) }
    );
    expect(blockedPoGuard.status).toBe(409);

    // 4. VOID the PO-linked RET -> now VOID on INB MUST succeed (200)
    const voidRetPo = await postReturVoid(
      new Request(`http://localhost/api/retur-pembelian/${retPo.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Void RET PO dulu" }),
      }),
      { params: Promise.resolve({ id: String(retPo.id) }) }
    );
    expect(voidRetPo.status).toBe(200);

    const allowedInbVoid = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${inb.id}/void`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({ note: "Void INB setelah semua RET di-VOID" }),
      }),
      { params: Promise.resolve({ id: String(inb.id) }) }
    );
    expect(allowedInbVoid.status).toBe(200);
    const voidedInb = (await allowedInbVoid.json()).item;
    expect(voidedInb.status).toBe("DI_VOID");

    const [poAfterVoid] = await db
      .select()
      .from(pesananPembelian)
      .where(eq(pesananPembelian.id, po.id));
    const [poItemAfterVoid] = await db
      .select()
      .from(pesananPembelianItems)
      .where(eq(pesananPembelianItems.id, poItemId));
    expect(poAfterVoid?.status).toBe("DITERBITKAN");
    expect(poItemAfterVoid?.quantityReceived).toBe("0.00");
    expect(poItemAfterVoid?.quantityReturned).toBe("0.00");
  });
});
