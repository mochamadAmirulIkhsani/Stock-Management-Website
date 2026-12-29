import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  lokasiGudang,
  pemasok,
  satuan,
  stokGudang,
  storeSettings,
  systemSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { POST as postLogin } from "@/app/api/auth/login/route";
import {
  GET as getBarangMasukList,
  POST as postBarangMasukCreate,
} from "@/app/api/barang-masuk/route";
import {
  GET as getBarangMasukDetail,
  PATCH as patchBarangMasukDraft,
} from "@/app/api/barang-masuk/[id]/route";
import { POST as postBarangMasukPost } from "@/app/api/barang-masuk/[id]/post/route";
import { POST as postBarangMasukVoid } from "@/app/api/barang-masuk/[id]/void/route";
import { POST as postPoCreate } from "@/app/api/pesanan-pembelian/route";
import { GET as getPoDetail } from "@/app/api/pesanan-pembelian/[id]/route";
import { POST as postPoSubmit } from "@/app/api/pesanan-pembelian/[id]/submit/route";
import { POST as postPoShortClose } from "@/app/api/pesanan-pembelian/[id]/short-close/route";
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

describe("M4.3: Penerimaan Tertaut PO di Barang Masuk (INB) (#61)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let managerCookie: string;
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
    process.env.AUTH_SECRET = "test-auth-secret-m4-po-inb";
    await runMigrations(testDb.connectionString);
    // Verify 0018_m4_barang_masuk_po_fk is idempotent
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, persetujuan_history, persetujuan_requests, pr_po_conversions, barang_masuk_items, barang_masuk, pesanan_pembelian_items, pesanan_pembelian, permintaan_pembelian_items, permintaan_pembelian, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, pemasok, barang, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko M4.3 PO-INB",
      setupCompletedAt: new Date(),
    });

    // Disable PO approval so PO submit issues directly to DITERBITKAN
    await db
      .insert(systemSettings)
      .values({ key: "pembelian", value: { requirePoApproval: false } })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: { requirePoApproval: false } },
      });

    await db.insert(users).values([
      {
        username: "admin_m43",
        email: "admin@m43.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleIds.admin,
        isActive: true,
      },
      {
        username: "manajer_m43",
        email: "manajer@m43.id",
        passwordHash: hashPassword("ManajerSandi123!"),
        roleId: roleIds.warehouse_manager,
        isActive: true,
      },
      {
        username: "staf_m43",
        email: "staf@m43.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
      {
        username: "viewer_m43",
        email: "viewer@m43.id",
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
          kodePemasok: "SUP-A",
          namaPemasok: "PT Pemasok Utama",
          isArchived: false,
        },
        {
          kodePemasok: "SUP-B",
          namaPemasok: "CV Pemasok Lain",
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
          kodeSku: "SKU-A",
          namaBarang: "Barang Alpha",
          satuanId: pcs!.id,
          hargaBeliDefault: "10000.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-B",
          namaBarang: "Barang Beta",
          satuanId: pcs!.id,
          hargaBeliDefault: "25000.00",
          isArchived: false,
        },
      ])
      .returning();
    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;

    adminCookie = await signInAs("admin_m43", "AdminSandi123!");
    managerCookie = await signInAs("manajer_m43", "ManajerSandi123!");
    staffCookie = await signInAs("staf_m43", "StafSandi123!");
    viewerCookie = await signInAs("viewer_m43", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  async function createIssuedPo(
    items: Array<{
      barangId: number;
      quantityOrdered: string;
      unitPrice: string;
      discountType?: "NONE" | "PERCENT" | "NOMINAL";
      discountValue?: string;
    }>,
    ppnPercent = "11.00"
  ) {
    const createRes = await postPoCreate(
      new Request("http://localhost/api/pesanan-pembelian", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-12-31",
          ppnPercent,
          items,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const po = (await createRes.json()).item;

    const submitRes = await postPoSubmit(
      new Request(`http://localhost/api/pesanan-pembelian/${po.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(po.id) }) }
    );
    expect(submitRes.status).toBe(200);
    const issued = (await submitRes.json()).item;
    expect(issued.status).toBe("DITERBITKAN");
    return issued;
  }

  it("supports partial deliveries across multiple INBs, auto-advances PO status (DITERBITKAN -> DITERIMA_SEBAGIAN -> SELESAI), and links PO <-> INB", async () => {
    const po = await createIssuedPo([
      { barangId: barangAId, quantityOrdered: "10", unitPrice: "10000" },
      { barangId: barangBId, quantityOrdered: "5", unitPrice: "20000" },
    ]);
    const poItemA = po.items[0];
    const poItemB = po.items[1];

    // Receipt #1: partial qty (4 of 10 for A, 0 for B), created as DRAFT then patched then posted
    const inb1Res = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          externalRef: "SJ-PARTIAL-1",
          postImmediately: false,
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaAId,
              pesananPembelianItemId: poItemA.id,
              quantity: "3",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(inb1Res.status).toBe(201);
    const inb1Draft = (await inb1Res.json()).item;
    expect(inb1Draft.status).toBe("DRAFT");
    expect(inb1Draft.pesananPembelianId).toBe(po.id);
    expect(inb1Draft.pesananPembelianNumber).toBe(po.documentNumber);

    // Manager patches draft qty from 3 -> 4
    const patchRes = await patchBarangMasukDraft(
      new Request(`http://localhost/api/barang-masuk/${inb1Draft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          externalRef: "SJ-PARTIAL-1-REV",
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaAId,
              pesananPembelianItemId: poItemA.id,
              quantity: "4",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(inb1Draft.id) }) }
    );
    expect(patchRes.status).toBe(200);

    // Post Receipt #1
    const post1Res = await postBarangMasukPost(
      new Request(`http://localhost/api/barang-masuk/${inb1Draft.id}/post`, {
        method: "POST",
        headers: { cookie: staffCookie },
      }),
      { params: Promise.resolve({ id: String(inb1Draft.id) }) }
    );
    expect(post1Res.status).toBe(200);

    // PO should now be DITERIMA_SEBAGIAN with 4.00 received on item A
    const poAfter1 = (
      await (
        await getPoDetail(
          new Request(`http://localhost/api/pesanan-pembelian/${po.id}`, {
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(po.id) }) }
        )
      ).json()
    ).item;
    expect(poAfter1.status).toBe("DITERIMA_SEBAGIAN");
    expect(poAfter1.items[0].quantityReceived).toBe("4.00");
    expect(poAfter1.items[0].quantityRemaining).toBe("6.00");
    expect(poAfter1.items[1].quantityReceived).toBe("0.00");
    expect(poAfter1.linkedReceipts).toHaveLength(1);
    expect(poAfter1.linkedReceipts[0].documentNumber).toBe(
      inb1Draft.documentNumber
    );

    // Receipt #2: remaining 6 of A + all 5 of B, postImmediately
    const inb2Res = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          externalRef: "SJ-FINAL-2",
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: poItemA.id,
              quantity: "6",
              hargaBeliSatuan: "10000",
            },
            {
              barangId: barangBId,
              pesananPembelianItemId: poItemB.id,
              quantity: "5",
              hargaBeliSatuan: "20000",
            },
          ],
        }),
      })
    );
    expect(inb2Res.status).toBe(201);
    const inb2 = (await inb2Res.json()).item;
    expect(inb2.status).toBe("TERPOSTING");

    // PO should now be SELESAI
    const poAfter2 = (
      await (
        await getPoDetail(
          new Request(`http://localhost/api/pesanan-pembelian/${po.id}`, {
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(po.id) }) }
        )
      ).json()
    ).item;
    expect(poAfter2.status).toBe("SELESAI");
    expect(poAfter2.items[0].quantityReceived).toBe("10.00");
    expect(poAfter2.items[0].quantityRemaining).toBe("0.00");
    expect(poAfter2.items[1].quantityReceived).toBe("5.00");
    expect(poAfter2.linkedReceipts).toHaveLength(2);

    // List endpoint includes pesananPembelianNumber
    const listRes = await getBarangMasukList(
      new Request(
        `http://localhost/api/barang-masuk?sourceType=PESANAN_PEMBELIAN`,
        { headers: { cookie: adminCookie } }
      )
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.total).toBe(2);
    expect(listBody.items[0].pesananPembelianNumber).toBe(po.documentNumber);
  });

  it("enforces strict cap under concurrent Promise.all posting (exactly one 200 and one 409)", async () => {
    const po = await createIssuedPo([
      { barangId: barangAId, quantityOrdered: "10", unitPrice: "15000" },
    ]);
    const poItemA = po.items[0];

    // Create two DRAFT INBs each requesting 6 (6 + 6 = 12 > 10)
    const [d1Res, d2Res] = await Promise.all([
      postBarangMasukCreate(
        new Request("http://localhost/api/barang-masuk", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: staffCookie },
          body: JSON.stringify({
            gudangId: gudangUtamaId,
            sourceType: "PESANAN_PEMBELIAN",
            pesananPembelianId: po.id,
            pemasokId: pemasokAId,
            postImmediately: false,
            items: [
              {
                barangId: barangAId,
                pesananPembelianItemId: poItemA.id,
                quantity: "6",
                hargaBeliSatuan: "15000",
              },
            ],
          }),
        })
      ),
      postBarangMasukCreate(
        new Request("http://localhost/api/barang-masuk", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: staffCookie },
          body: JSON.stringify({
            gudangId: gudangUtamaId,
            sourceType: "PESANAN_PEMBELIAN",
            pesananPembelianId: po.id,
            pemasokId: pemasokAId,
            postImmediately: false,
            items: [
              {
                barangId: barangAId,
                pesananPembelianItemId: poItemA.id,
                quantity: "6",
                hargaBeliSatuan: "15000",
              },
            ],
          }),
        })
      ),
    ]);
    expect(d1Res.status).toBe(201);
    expect(d2Res.status).toBe(201);
    const d1 = (await d1Res.json()).item;
    const d2 = (await d2Res.json()).item;

    // Concurrently post both drafts
    const [p1Res, p2Res] = await Promise.all([
      postBarangMasukPost(
        new Request(`http://localhost/api/barang-masuk/${d1.id}/post`, {
          method: "POST",
          headers: { cookie: staffCookie },
        }),
        { params: Promise.resolve({ id: String(d1.id) }) }
      ),
      postBarangMasukPost(
        new Request(`http://localhost/api/barang-masuk/${d2.id}/post`, {
          method: "POST",
          headers: { cookie: staffCookie },
        }),
        { params: Promise.resolve({ id: String(d2.id) }) }
      ),
    ]);

    const statuses = [p1Res.status, p2Res.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const poDetail = (
      await (
        await getPoDetail(
          new Request(`http://localhost/api/pesanan-pembelian/${po.id}`, {
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(po.id) }) }
        )
      ).json()
    ).item;
    expect(poDetail.status).toBe("DITERIMA_SEBAGIAN");
    expect(poDetail.items[0].quantityReceived).toBe("6.00");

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
    expect(sg?.sisaStok).toBe("6.00");
  });

  it("costs MWA valuation at PO net_unit_price (after line discount, excluding PPN)", async () => {
    // unitPrice = 10000, discount = 10% -> netUnitPrice = 9000.0000, PPN = 11% (excluded from MWA!)
    const po = await createIssuedPo(
      [
        {
          barangId: barangAId,
          quantityOrdered: "10",
          unitPrice: "10000",
          discountType: "PERCENT",
          discountValue: "10",
        },
      ],
      "11.00"
    );
    expect(po.items[0].netUnitPrice).toBe("9000.0000");
    expect(po.ppnAmount).toBe("9900.00");
    expect(po.grandTotal).toBe("99900.00");

    // Even if client passes a tampered hargaBeliSatuan (e.g. including PPN = 9990),
    // server enforces PO netUnitPrice = 9000.0000
    const inbRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: po.items[0].id,
              quantity: "5",
              hargaBeliSatuan: "9990",
            },
          ],
        }),
      })
    );
    expect(inbRes.status).toBe(201);
    const inb = (await inbRes.json()).item;
    expect(inb.items[0].hargaBeliSatuan).toBe("9000.0000");
    expect(inb.items[0].subtotal).toBe("45000.00");

    const db = getDb();
    const [sgRow] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgRow?.sisaStok).toBe("5.00");
    expect(sgRow?.biayaRataRata).toBe("9000.0000");
    expect(sgRow?.nilaiPersediaan).toBe("45000.00");
    expect(inb.mutations[0]?.unitCost).toBe("9000.0000");
  });

  it("atomically restores PO quota & recalculates status on VOID, and respects Short-Close", async () => {
    const po = await createIssuedPo([
      { barangId: barangAId, quantityOrdered: "10", unitPrice: "10000" },
    ]);
    const poItemA = po.items[0];

    // Receive 4 then 6 -> SELESAI
    const inb1 = (
      await (
        await postBarangMasukCreate(
          new Request("http://localhost/api/barang-masuk", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: staffCookie },
            body: JSON.stringify({
              gudangId: gudangUtamaId,
              sourceType: "PESANAN_PEMBELIAN",
              pesananPembelianId: po.id,
              pemasokId: pemasokAId,
              postImmediately: true,
              items: [
                {
                  barangId: barangAId,
                  pesananPembelianItemId: poItemA.id,
                  quantity: "4",
                  hargaBeliSatuan: "10000",
                },
              ],
            }),
          })
        )
      ).json()
    ).item;

    const inb2 = (
      await (
        await postBarangMasukCreate(
          new Request("http://localhost/api/barang-masuk", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: staffCookie },
            body: JSON.stringify({
              gudangId: gudangUtamaId,
              sourceType: "PESANAN_PEMBELIAN",
              pesananPembelianId: po.id,
              pemasokId: pemasokAId,
              postImmediately: true,
              items: [
                {
                  barangId: barangAId,
                  pesananPembelianItemId: poItemA.id,
                  quantity: "6",
                  hargaBeliSatuan: "10000",
                },
              ],
            }),
          })
        )
      ).json()
    ).item;

    // VOID inb2 (6) -> PO moves SELESAI -> DITERIMA_SEBAGIAN (received 4.00)
    const void2Res = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${inb2.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Salah hitung batch 2" }),
      }),
      { params: Promise.resolve({ id: String(inb2.id) }) }
    );
    expect(void2Res.status).toBe(200);

    let poDetail = (
      await (
        await getPoDetail(
          new Request(`http://localhost/api/pesanan-pembelian/${po.id}`, {
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(po.id) }) }
        )
      ).json()
    ).item;
    expect(poDetail.status).toBe("DITERIMA_SEBAGIAN");
    expect(poDetail.items[0].quantityReceived).toBe("4.00");

    // VOID inb1 (4) -> PO moves DITERIMA_SEBAGIAN -> DITERBITKAN (received 0.00)
    const void1Res = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${inb1.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Salah input batch 1" }),
      }),
      { params: Promise.resolve({ id: String(inb1.id) }) }
    );
    expect(void1Res.status).toBe(200);

    poDetail = (
      await (
        await getPoDetail(
          new Request(`http://localhost/api/pesanan-pembelian/${po.id}`, {
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(po.id) }) }
        )
      ).json()
    ).item;
    expect(poDetail.status).toBe("DITERBITKAN");
    expect(poDetail.items[0].quantityReceived).toBe("0.00");

    // Now test Short-Close protection: receive 3 -> Short-Close -> VOID -> stays SELESAI
    const inb3 = (
      await (
        await postBarangMasukCreate(
          new Request("http://localhost/api/barang-masuk", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: staffCookie },
            body: JSON.stringify({
              gudangId: gudangUtamaId,
              sourceType: "PESANAN_PEMBELIAN",
              pesananPembelianId: po.id,
              pemasokId: pemasokAId,
              postImmediately: true,
              items: [
                {
                  barangId: barangAId,
                  pesananPembelianItemId: poItemA.id,
                  quantity: "3",
                  hargaBeliSatuan: "10000",
                },
              ],
            }),
          })
        )
      ).json()
    ).item;

    const scRes = await postPoShortClose(
      new Request(`http://localhost/api/pesanan-pembelian/${po.id}/short-close`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Sisa stok pemasok habis" }),
      }),
      { params: Promise.resolve({ id: String(po.id) }) }
    );
    expect(scRes.status).toBe(200);

    const void3Res = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${inb3.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "VOID setelah short-close" }),
      }),
      { params: Promise.resolve({ id: String(inb3.id) }) }
    );
    expect(void3Res.status).toBe(200);

    poDetail = (
      await (
        await getPoDetail(
          new Request(`http://localhost/api/pesanan-pembelian/${po.id}`, {
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(po.id) }) }
        )
      ).json()
    ).item;
    expect(poDetail.isShortClosed).toBe(true);
    expect(poDetail.status).toBe("SELESAI");
    expect(poDetail.items[0].quantityReceived).toBe("0.00");
  });

  it("rejects ineligible PO, mismatched gudang/pemasok/line-item, and enforces RBAC", async () => {
    // Draft PO (not issued yet)
    const draftPoRes = await postPoCreate(
      new Request("http://localhost/api/pesanan-pembelian", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          pemasokId: pemasokAId,
          gudangId: gudangUtamaId,
          expectedDate: "2026-12-31",
          items: [
            { barangId: barangAId, quantityOrdered: "5", unitPrice: "10000" },
          ],
        }),
      })
    );
    const draftPo = (await draftPoRes.json()).item;

    // 1. Ineligible PO status (DRAFT -> 409)
    const ineligibleRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: draftPo.id,
          pemasokId: pemasokAId,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: draftPo.items[0].id,
              quantity: "2",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(ineligibleRes.status).toBe(409);

    // Issue a real PO for validation checks
    const po = await createIssuedPo([
      { barangId: barangAId, quantityOrdered: "5", unitPrice: "10000" },
    ]);

    // 2. Mismatched Gudang -> 400
    const badGudangRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangCabangId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: po.items[0].id,
              quantity: "2",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(badGudangRes.status).toBe(400);

    // 3. Mismatched Pemasok -> 400
    const badPemasokRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokBId,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: po.items[0].id,
              quantity: "2",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(badPemasokRes.status).toBe(400);

    // 4. Line item from another PO -> 400
    const badLineRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: draftPo.items[0].id,
              quantity: "2",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(badLineRes.status).toBe(400);

    // 5. Viewer cannot create PO-linked INB -> 403
    const viewerRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: viewerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: po.items[0].id,
              quantity: "2",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(viewerRes.status).toBe(403);

    // 6. Verify detail endpoint returns 200 for staff after valid creation
    const okRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          pesananPembelianId: po.id,
          pemasokId: pemasokAId,
          items: [
            {
              barangId: barangAId,
              pesananPembelianItemId: po.items[0].id,
              quantity: "2",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()).item;
    const detailRes = await getBarangMasukDetail(
      new Request(`http://localhost/api/barang-masuk/${created.id}`, {
        headers: { cookie: staffCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json();
    expect(detailBody.item.pesananPembelianNumber).toBe(po.documentNumber);
  });
});
