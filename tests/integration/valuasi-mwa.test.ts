import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  adjustmentReasons,
  auditLog,
  barang,
  gudang,
  kategori,
  merek,
  mutasiStok,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { POST as postLogin } from "@/app/api/auth/login/route";
import {
  GET as getMutasiList,
  POST as postMutasiCreate,
} from "@/app/api/mutasi-stok/route";
import { POST as postMutasiVoid } from "@/app/api/mutasi-stok/[id]/void/route";
import { POST as postPenyesuaianCreate } from "@/app/api/penyesuaian-stok/route";
import { POST as postPenyesuaianPost } from "@/app/api/penyesuaian-stok/[id]/post/route";
import { POST as postTransferCreate } from "@/app/api/transfer-stok/route";
import { POST as postTransferReceive } from "@/app/api/transfer-stok/[id]/receive/route";
import { POST as postOpnameCreate } from "@/app/api/stok-opname/route";
import { PATCH as patchOpnameDraft } from "@/app/api/stok-opname/[id]/route";
import { POST as postOpnameFinalize } from "@/app/api/stok-opname/[id]/finalize/route";
import { GET as getValuasiStok } from "@/app/api/valuasi-stok/route";
import { POST as postRevaluasiBiaya } from "@/app/api/valuasi-stok/revaluasi/route";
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

describe("M3.1 — Mesin Valuasi Stok MWA, Snapshot Ledger, & Revaluasi Biaya (#53)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let adminUserId: number;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let gudangArsipId: number;
  let kategoriId: number;
  let merekId: number;
  let barangAId: number;
  let barangBId: number;
  let barangArsipId: number;
  let reasonId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-valuasi-mwa";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, stok_opname_items, stok_opname, transfer_stok_items, transfer_stok, penyesuaian_stok_items, penyesuaian_stok, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, barang, merek, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    // Disable ADJ/OPN approval toggles for M3 MWA direct-post tests (M4.1 approval flow is tested in m4-settings-approvals.test.ts)
    await testDb.pool.query(
      `INSERT INTO system_settings (key, value, updated_at) VALUES ('inventaris', '{"requireAdjApproval":false,"requireOpnameApproval":false,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Valuasi MWA Test",
      setupCompletedAt: new Date(),
    });

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_val",
          email: "admin@val.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "manajer_val",
          email: "manajer@val.id",
          passwordHash: hashPassword("ManajerSandi123!"),
          roleId: roleIds.warehouse_manager,
          isActive: true,
        },
        {
          username: "staf_val",
          email: "staf@val.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "viewer_val",
          email: "viewer@val.id",
          passwordHash: hashPassword("ViewerSandi123!"),
          roleId: roleIds.viewer,
          isActive: true,
        },
      ])
      .returning();

    adminUserId = insertedUsers[0]!.id;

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
        {
          kodeGudang: "GDG-ARSIP",
          namaGudang: "Gudang Arsip",
          isDefault: false,
          isArchived: true,
        },
      ])
      .returning();

    gudangUtamaId = insertedGudang[0]!.id;
    gudangCabangId = insertedGudang[1]!.id;
    gudangArsipId = insertedGudang[2]!.id;

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [kat] = await db
      .insert(kategori)
      .values({ name: "Elektronik" })
      .returning();
    const [mrk] = await db
      .insert(merek)
      .values({ name: "Merek Prima" })
      .returning();

    kategoriId = kat!.id;
    merekId = mrk!.id;

    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-VAL-A",
          namaBarang: "Kabel HDMI Premium",
          kategoriId,
          merekId,
          satuanId: sat!.id,
          hargaBeliDefault: "15000.00",
          sisaStok: "0.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-VAL-B",
          namaBarang: "Adaptor USB-C",
          kategoriId: null,
          merekId: null,
          satuanId: sat!.id,
          hargaBeliDefault: "25000.00",
          sisaStok: "0.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-VAL-ARSIP",
          namaBarang: "Barang Arsip",
          kategoriId,
          merekId,
          satuanId: sat!.id,
          hargaBeliDefault: "10000.00",
          sisaStok: "0.00",
          isArchived: true,
        },
      ])
      .returning();

    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;
    barangArsipId = insertedBarang[2]!.id;

    const [reason] = await db
      .select({ id: adjustmentReasons.id })
      .from(adjustmentReasons)
      .where(eq(adjustmentReasons.isActive, true))
      .limit(1);
    reasonId = reason!.id;

    adminCookie = await signInAs("admin_val", "AdminSandi123!");
    managerCookie = await signInAs("manajer_val", "ManajerSandi123!");
    staffCookie = await signInAs("staf_val", "StafSandi123!");
    viewerCookie = await signInAs("viewer_val", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("calculates MWA with 4-decimal precision on MASUK, preserves avg on KELUAR, and resets to 0 on depletion", async () => {
    // 1. MASUK 1 pcs @ 10000 -> total 10000.00, avg 10000.0000
    const res1 = await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "1",
          unitCost: "10000",
          note: "Penerimaan batch 1",
        }),
      })
    );
    expect(res1.status).toBe(201);
    const d1 = await res1.json();
    expect(d1.mutasi.unitCost).toBe("10000.0000");
    expect(d1.mutasi.totalCostDelta).toBe("10000.00");
    expect(d1.mutasi.resultingUnitCost).toBe("10000.0000");
    expect(d1.mutasi.resultingTotalValue).toBe("10000.00");

    // 2. MASUK 2 pcs @ 20000 -> total 50000.00, qty 3 -> avg 50000 / 3 = 16666.6667 (half-up!)
    const res2 = await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "2",
          unitCost: "20000",
          note: "Penerimaan batch 2",
        }),
      })
    );
    expect(res2.status).toBe(201);
    const d2 = await res2.json();
    expect(d2.mutasi.unitCost).toBe("20000.0000");
    expect(d2.mutasi.totalCostDelta).toBe("40000.00");
    expect(d2.mutasi.resultingUnitCost).toBe("16666.6667");
    expect(d2.mutasi.resultingTotalValue).toBe("50000.00");

    // 3. KELUAR 1 pcs -> deducts at 16666.6667 -> delta -16666.67, remaining value 33333.33, avg stays 16666.6667
    const res3 = await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "KELUAR",
          quantity: "1",
          note: "Pengeluaran 1",
        }),
      })
    );
    expect(res3.status).toBe(201);
    const d3 = await res3.json();
    expect(d3.mutasi.unitCost).toBe("16666.6667");
    expect(d3.mutasi.totalCostDelta).toBe("-16666.67");
    expect(d3.mutasi.resultingUnitCost).toBe("16666.6667");
    expect(d3.mutasi.resultingTotalValue).toBe("33333.33");

    // 4. KELUAR remaining 2 pcs -> stock hits 0 -> value & unit cost reset cleanly to 0
    const res4 = await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "KELUAR",
          quantity: "2",
          note: "Habiskan stok",
        }),
      })
    );
    expect(res4.status).toBe(201);
    const d4 = await res4.json();
    expect(d4.mutasi.resultingBalance).toBe("0.00");
    expect(d4.mutasi.resultingUnitCost).toBe("0.0000");
    expect(d4.mutasi.resultingTotalValue).toBe("0.00");
    expect(d4.mutasi.totalCostDelta).toBe("-33333.33");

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

  it("locks origin warehouse MWA cost on TRANSFER_KELUAR and feeds it into destination MWA on TRANSFER_MASUK (2-step & Terima Langsung)", async () => {
    // Seed Utama: 10 pcs @ 10000 = 100000
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "10",
          unitCost: "10000",
          note: "Stok awal Utama",
        }),
      })
    );
    // Seed Cabang: 4 pcs @ 20000 = 80000
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangCabangId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "4",
          unitCost: "20000",
          note: "Stok awal Cabang",
        }),
      })
    );

    // 2-step transfer: dispatch 4 pcs from Utama (cost locked @ 10000)
    const trfRes = await postTransferCreate(
      new Request("http://localhost/api/transfer-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          sourceGudangId: gudangUtamaId,
          destGudangId: gudangCabangId,
          mode: "DUA_TAHAP",
          action: "DISPATCH",
          notes: "Transfer 2 tahap",
          items: [{ barangId: barangAId, quantity: "4" }],
        }),
      })
    );
    expect(trfRes.status).toBe(201);
    const trfData = await trfRes.json();
    const trfId = trfData.item.id;

    // Before receiving, Utama receives another expensive batch: 6 pcs @ 30000 -> Utama avg changes!
    // Utama had 6 pcs @ 10000 (60000) + 6 pcs @ 30000 (180000) = 12 pcs @ 20000
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "6",
          unitCost: "30000",
          note: "Batch baru di Utama saat transit",
        }),
      })
    );

    // Receive transfer at Cabang: MUST use locked 10000 (NOT Utama's new 20000!)
    // Cabang: 4 pcs @ 20000 (80000) + 4 pcs @ 10000 (40000) = 8 pcs @ 15000 (120000)
    const recvRes = await postTransferReceive(
      new Request(`http://localhost/api/transfer-stok/${trfId}/receive`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(trfId) }) }
    );
    expect(recvRes.status).toBe(200);

    const db = getDb();
    const [cabangStok] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangCabangId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(cabangStok?.sisaStok).toBe("8.00");
    expect(cabangStok?.biayaRataRata).toBe("15000.0000");
    expect(cabangStok?.nilaiPersediaan).toBe("120000.00");

    // Terima Langsung: transfer 2 pcs from Utama (now @ 20000) to Cabang (now 8 @ 15000 = 120000)
    // Cabang becomes: 120000 + 40000 = 160000 / 10 = 16000.0000
    const directRes = await postTransferCreate(
      new Request("http://localhost/api/transfer-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          sourceGudangId: gudangUtamaId,
          destGudangId: gudangCabangId,
          mode: "TERIMA_LANGSUNG",
          action: "TERIMA_LANGSUNG",
          notes: "Transfer langsung",
          items: [{ barangId: barangAId, quantity: "2" }],
        }),
      })
    );
    expect(directRes.status).toBe(201);

    const [cabangAfterDirect] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangCabangId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(cabangAfterDirect?.sisaStok).toBe("10.00");
    expect(cabangAfterDirect?.biayaRataRata).toBe("16000.0000");
    expect(cabangAfterDirect?.nilaiPersediaan).toBe("160000.00");
  });

  it("applies MWA rules for Penyesuaian Stok & Stok Opname (negative uses MWA, positive uses MWA/hargaBeliDefault/optional unitCost gated by valuasi_stok:manage)", async () => {
    // 1. Positive Penyesuaian on 0-stock Barang A (hargaBeliDefault = 15000) without unitCost -> falls back to hargaBeliDefault 15000
    const adj1Create = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Temuan stok awal",
          items: [{ barangId: barangAId, quantityDelta: "4" }],
        }),
      })
    );
    expect(adj1Create.status).toBe(201);
    const adj1Id = (await adj1Create.json()).item.id;
    const adj1Post = await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${adj1Id}/post`, {
        method: "POST",
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(adj1Id) }) }
    );
    expect(adj1Post.status).toBe(200);

    const db = getDb();
    let [sgA] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgA?.sisaStok).toBe("4.00");
    expect(sgA?.biayaRataRata).toBe("15000.0000");
    expect(sgA?.nilaiPersediaan).toBe("60000.00");

    // 2. Manager (no valuasi_stok:manage) trying to pass unitCost override -> 403
    const forbiddenAdj = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Coba override biaya",
          items: [{ barangId: barangAId, quantityDelta: "2", unitCost: "30000" }],
        }),
      })
    );
    expect(forbiddenAdj.status).toBe(403);

    // 3. Admin (has valuasi_stok:manage) passing unitCost override 30000 for +2 pcs -> (60000 + 60000) / 6 = 20000
    const adj2Create = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Penyesuaian positif dengan biaya khusus",
          items: [{ barangId: barangAId, quantityDelta: "2", unitCost: "30000" }],
        }),
      })
    );
    expect(adj2Create.status).toBe(201);
    const adj2Id = (await adj2Create.json()).item.id;
    await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${adj2Id}/post`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(adj2Id) }) }
    );

    [sgA] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgA?.sisaStok).toBe("6.00");
    expect(sgA?.biayaRataRata).toBe("20000.0000");
    expect(sgA?.nilaiPersediaan).toBe("120000.00");

    // 4. Stok Opname negative variance (-1 pcs on Barang A @ 20000) -> value 100000, avg stays 20000
    const opnCreate = await postOpnameCreate(
      new Request("http://localhost/api/stok-opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangIds: [barangAId],
          notes: "Opname uji valuasi",
        }),
      })
    );
    expect(opnCreate.status).toBe(201);
    const opnId = (await opnCreate.json()).item.id;

    await patchOpnameDraft(
      new Request(`http://localhost/api/stok-opname/${opnId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          items: [{ barangId: barangAId, countedStok: "5" }],
        }),
      }),
      { params: Promise.resolve({ id: String(opnId) }) }
    );

    const opnFin = await postOpnameFinalize(
      new Request(`http://localhost/api/stok-opname/${opnId}/finalize`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(opnId) }) }
    );
    expect(opnFin.status).toBe(200);

    [sgA] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgA?.sisaStok).toBe("5.00");
    expect(sgA?.biayaRataRata).toBe("20000.0000");
    expect(sgA?.nilaiPersediaan).toBe("100000.00");
  });

  it("handles prospective exact-cost VOID, non-negative clamp, zero-stock reset, and legacy NULL snapshot VOID", async () => {
    // 1. MASUK 2 @ 50000 (val 100000, avg 50000)
    const m1 = await (
      await postMutasiCreate(
        new Request("http://localhost/api/mutasi-stok", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: adminCookie },
          body: JSON.stringify({
            gudangId: gudangUtamaId,
            barangId: barangAId,
            type: "MASUK",
            quantity: "2",
            unitCost: "50000",
            note: "Batch mahal",
          }),
        })
      )
    ).json();

    // 2. MASUK 2 @ 10000 (val 120000, avg 30000)
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "2",
          unitCost: "10000",
          note: "Batch murah",
        }),
      })
    );

    // 3. KELUAR 1 @ 30000 (val 90000, qty 3, avg 30000)
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "KELUAR",
          quantity: "1",
          note: "Keluar 1",
        }),
      })
    );

    // 4. VOID m1 (-2 qty, -100000 value): remaining qty = 1, raw value = 90000 - 100000 = -10000 -> MUST clamp to 0.00!
    const voidRes = await postMutasiVoid(
      new Request(`http://localhost/api/mutasi-stok/${m1.mutasi.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Salah input batch mahal" }),
      }),
      { params: Promise.resolve({ id: String(m1.mutasi.id) }) }
    );
    expect(voidRes.status).toBe(201);
    const voidData = await voidRes.json();
    expect(voidData.mutasi.unitCost).toBe("50000.0000");
    expect(voidData.mutasi.totalCostDelta).toBe("-100000.00");
    expect(voidData.mutasi.resultingBalance).toBe("1.00");
    expect(voidData.mutasi.resultingTotalValue).toBe("0.00");
    expect(voidData.mutasi.resultingUnitCost).toBe("0.0000");

    // 5. Legacy v1 row (unit_cost IS NULL) VOID -> records unit_cost = 0, total_cost_delta = 0
    const db = getDb();
    await db.insert(stokGudang).values({
      gudangId: gudangUtamaId,
      barangId: barangBId,
      sisaStok: "5.00",
      biayaRataRata: "0.0000",
      nilaiPersediaan: "0.00",
    });
    const [legacyRow] = await db
      .insert(mutasiStok)
      .values({
        gudangId: gudangUtamaId,
        barangId: barangBId,
        type: "MASUK",
        quantityDelta: "5.00",
        resultingBalance: "5.00",
        note: "Legacy v1 row",
        dibuatOleh: adminUserId,
        // snapshot columns intentionally NULL
      })
      .returning();

    const legacyVoidRes = await postMutasiVoid(
      new Request(`http://localhost/api/mutasi-stok/${legacyRow!.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "VOID legacy" }),
      }),
      { params: Promise.resolve({ id: String(legacyRow!.id) }) }
    );
    expect(legacyVoidRes.status).toBe(201);
    const legacyVoid = await legacyVoidRes.json();
    expect(legacyVoid.mutasi.unitCost).toBe("0.0000");
    expect(legacyVoid.mutasi.totalCostDelta).toBe("0.00");
    expect(legacyVoid.mutasi.resultingBalance).toBe("0.00");
    expect(legacyVoid.mutasi.resultingUnitCost).toBe("0.0000");
    expect(legacyVoid.mutasi.resultingTotalValue).toBe("0.00");
  });

  it("enforces RBAC, zero-stock/archive guards, and ledger immutability on POST /api/valuasi-stok/revaluasi", async () => {
    // Seed 5 pcs @ 0 (legacy/unset cost) in Gudang Utama
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "5",
          unitCost: "0",
          note: "Stok awal biaya belum diatur",
        }),
      })
    );

    // 1. Pemantau (viewer) -> 403
    const viewerRes = await postRevaluasiBiaya(
      new Request("http://localhost/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: viewerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          newUnitCost: "12500",
          note: "Inisialisasi biaya",
        }),
      })
    );
    expect(viewerRes.status).toBe(403);

    // 2. Zero stock (Barang B has 0 stock) -> 409
    const zeroStockRes = await postRevaluasiBiaya(
      new Request("http://localhost/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangBId,
          newUnitCost: "12500",
          note: "Coba revaluasi stok 0",
        }),
      })
    );
    expect(zeroStockRes.status).toBe(409);

    // 3. Archived barang or archived gudang -> 409
    const archivedBarangRes = await postRevaluasiBiaya(
      new Request("http://localhost/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangArsipId,
          newUnitCost: "10000",
          note: "Arsip barang",
        }),
      })
    );
    expect(archivedBarangRes.status).toBe(409);

    const archivedGudangRes = await postRevaluasiBiaya(
      new Request("http://localhost/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangArsipId,
          barangId: barangAId,
          newUnitCost: "10000",
          note: "Arsip gudang",
        }),
      })
    );
    expect(archivedGudangRes.status).toBe(409);

    // 4. Empty note or negative cost -> 400
    const badNoteRes = await postRevaluasiBiaya(
      new Request("http://localhost/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          newUnitCost: "12500",
          note: "   ",
        }),
      })
    );
    expect(badNoteRes.status).toBe(400);

    // 5. Valid REVALUASI by Admin -> quantity_delta = 0.00, sisa_stok unchanged, nilai = 62500.00
    const okRes = await postRevaluasiBiaya(
      new Request("http://localhost/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          newUnitCost: "12500.5",
          note: "Penetapan biaya awal migrasi v1",
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const okData = await okRes.json();
    expect(okData.mutasi.type).toBe("REVALUASI");
    expect(okData.mutasi.quantityDelta).toBe("0.00");
    expect(okData.mutasi.resultingBalance).toBe("5.00");
    expect(okData.mutasi.unitCost).toBe("12500.5000");
    expect(okData.mutasi.totalCostDelta).toBe("62502.50");
    expect(okData.mutasi.resultingUnitCost).toBe("12500.5000");
    expect(okData.mutasi.resultingTotalValue).toBe("62502.50");

    // Verify audit log & GET /api/mutasi-stok?type=REVALUASI
    const db = getDb();
    const [log] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "VALUASI_REVALUASI"))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(log).toBeDefined();

    const mutasiListRes = await getMutasiList(
      new Request("http://localhost/api/mutasi-stok?type=REVALUASI", {
        headers: { cookie: adminCookie },
      })
    );
    expect(mutasiListRes.status).toBe(200);
    const mutasiList = await mutasiListRes.json();
    expect(mutasiList.items).toHaveLength(1);
    expect(mutasiList.items[0].type).toBe("REVALUASI");
    expect(mutasiList.items[0].resultingTotalValue).toBe("62502.50");
  });

  it("serves GET /api/valuasi-stok with RBAC, global/per-gudang aggregation, onlyUnsetCost, filters, and historical asOf snapshot", async () => {
    // Staff has no valuasi_stok:view -> 403
    const staffRes = await getValuasiStok(
      new Request("http://localhost/api/valuasi-stok", {
        headers: { cookie: staffCookie },
      })
    );
    expect(staffRes.status).toBe(403);

    // T1: Utama receives 10 Barang A @ 10000 (100000) and 5 Barang B @ 0 (unset cost!)
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "10",
          unitCost: "10000",
          note: "T1 A",
        }),
      })
    );
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangId: barangBId,
          type: "MASUK",
          quantity: "5",
          unitCost: "0",
          note: "T1 B unset",
        }),
      })
    );

    // Capture T1 timestamp after small delay
    await new Promise((r) => setTimeout(r, 30));
    const t1Iso = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 30));

    // T2: Cabang receives 10 Barang A @ 20000 (200000) -> global A becomes 20 pcs, 300000, avg 15000
    await postMutasiCreate(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangCabangId,
          barangId: barangAId,
          type: "MASUK",
          quantity: "10",
          unitCost: "20000",
          note: "T2 Cabang A",
        }),
      })
    );

    // Viewer can read global live valuation
    const globalRes = await getValuasiStok(
      new Request("http://localhost/api/valuasi-stok", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(globalRes.status).toBe(200);
    const globalData = await globalRes.json();
    expect(globalData.mode).toBe("global");
    expect(globalData.summary.totalNilaiPersediaan).toBe("300000.00");
    expect(globalData.summary.totalBiayaBelumDiatur).toBe(1);

    const rowA = globalData.items.find(
      (i: { barangId: number }) => i.barangId === barangAId
    );
    expect(rowA.sisaStok).toBe("20.00");
    expect(rowA.biayaRataRata).toBe("15000.0000");
    expect(rowA.nilaiPersediaan).toBe("300000.00");
    expect(rowA.warehouses).toHaveLength(2);

    // Filter onlyUnsetCost=true -> only Barang B
    const unsetRes = await getValuasiStok(
      new Request("http://localhost/api/valuasi-stok?onlyUnsetCost=true", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(unsetRes.status).toBe(200);
    const unsetData = await unsetRes.json();
    expect(unsetData.items).toHaveLength(1);
    expect(unsetData.items[0].barangId).toBe(barangBId);
    expect(unsetData.items[0].isCostUnset).toBe(true);

    // Filter kategoriId + merekId -> only Barang A
    const filteredRes = await getValuasiStok(
      new Request(
        `http://localhost/api/valuasi-stok?kategoriId=${kategoriId}&merekId=${merekId}`,
        { headers: { cookie: viewerCookie } }
      )
    );
    expect(filteredRes.status).toBe(200);
    const filteredData = await filteredRes.json();
    expect(filteredData.items).toHaveLength(1);
    expect(filteredData.items[0].barangId).toBe(barangAId);

    // Historical asOf = T1 -> ONLY T1 state (100000.00 total, Cabang not yet received!)
    const asOfRes = await getValuasiStok(
      new Request(
        `http://localhost/api/valuasi-stok?asOf=${encodeURIComponent(t1Iso)}`,
        { headers: { cookie: viewerCookie } }
      )
    );
    expect(asOfRes.status).toBe(200);
    const asOfData = await asOfRes.json();
    expect(asOfData.asOf).toBe(t1Iso);
    expect(asOfData.summary.totalNilaiPersediaan).toBe("100000.00");
    const asOfRowA = asOfData.items.find(
      (i: { barangId: number }) => i.barangId === barangAId
    );
    expect(asOfRowA.sisaStok).toBe("10.00");
    expect(asOfRowA.biayaRataRata).toBe("10000.0000");
    expect(asOfRowA.nilaiPersediaan).toBe("100000.00");
  });

  it("preserves saved unitCost on PATCH /api/stok-opname/[id] when unitCost is omitted and clears it only when explicitly null", async () => {
    const opnCreate = await postOpnameCreate(
      new Request("http://localhost/api/stok-opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          barangIds: [barangAId],
          notes: "Opname uji preserve unitCost",
        }),
      })
    );
    expect(opnCreate.status).toBe(201);
    const opnId = (await opnCreate.json()).item.id;

    // 1. Admin sets countedStok + unitCost
    const setCostRes = await patchOpnameDraft(
      new Request(`http://localhost/api/stok-opname/${opnId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          items: [
            {
              barangId: barangAId,
              countedStok: "3",
              unitCost: "22500",
              notes: "Hitung awal",
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(opnId) }) }
    );
    expect(setCostRes.status).toBe(200);
    const afterSet = (await setCostRes.json()).item;
    expect(afterSet.items[0].unitCost).toBe("22500.0000");

    // 2. Manager (no valuasi_stok:manage) patches countedStok & notes WITHOUT sending unitCost -> 200 and unitCost is preserved!
    const partialRes = await patchOpnameDraft(
      new Request(`http://localhost/api/stok-opname/${opnId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          items: [
            {
              barangId: barangAId,
              countedStok: "4",
              notes: "Revisi hitung ulang",
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(opnId) }) }
    );
    expect(partialRes.status).toBe(200);
    const afterPartial = (await partialRes.json()).item;
    expect(afterPartial.items[0].countedStok).toBe("4.00");
    expect(afterPartial.items[0].notes).toBe("Revisi hitung ulang");
    expect(afterPartial.items[0].unitCost).toBe("22500.0000");

    // 3. Explicitly sending unitCost: null clears it
    const clearRes = await patchOpnameDraft(
      new Request(`http://localhost/api/stok-opname/${opnId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          items: [
            {
              barangId: barangAId,
              countedStok: "4",
              unitCost: null,
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(opnId) }) }
    );
    expect(clearRes.status).toBe(200);
    const afterClear = (await clearRes.json()).item;
    expect(afterClear.items[0].unitCost).toBeNull();
  });
});
