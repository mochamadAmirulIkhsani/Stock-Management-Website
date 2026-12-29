import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  lokasiGudang,
  mutasiStok,
  pelanggan,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { POST as postLogin } from "@/app/api/auth/login/route";
import {
  GET as getBarangKeluarList,
  POST as postBarangKeluarCreate,
} from "@/app/api/barang-keluar/route";
import {
  GET as getBarangKeluarDetail,
  PATCH as patchBarangKeluarDraft,
} from "@/app/api/barang-keluar/[id]/route";
import { POST as postBarangKeluarPost } from "@/app/api/barang-keluar/[id]/post/route";
import { POST as postBarangKeluarCancel } from "@/app/api/barang-keluar/[id]/cancel/route";
import { POST as postBarangKeluarVoid } from "@/app/api/barang-keluar/[id]/void/route";
import { GET as getBarangKeluarRiwayat } from "@/app/api/barang-keluar/riwayat/route";
import { GET as getPelangganRiwayat } from "@/app/api/pelanggan/[id]/riwayat/route";
import { DELETE as deletePelanggan } from "@/app/api/pelanggan/[id]/route";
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

describe("Barang Keluar (OUT) Multi-Baris, Riwayat Pengeluaran, & Riwayat Pelanggan (#55)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let adminUserId: number;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let gudangArsipId: number;
  let lokasiUtamaId: number;
  let lokasiCabangId: number;
  let barangAId: number;
  let barangBId: number;
  let barangArsipId: number;
  let pelangganAktifId: number;
  let pelangganArsipId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-barang-keluar";
    await runMigrations(testDb.connectionString);
    // Verify idempotency of migration 0015
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, barang_keluar_items, barang_keluar, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, pelanggan, barang, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Barang Keluar Test",
      addressContact: "Jl. Gudang Raya No. 55, Jakarta",
      setupCompletedAt: new Date(),
    });

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_out",
          email: "admin@out.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "manajer_out",
          email: "manajer@out.id",
          passwordHash: hashPassword("ManajerSandi123!"),
          roleId: roleIds.warehouse_manager,
          isActive: true,
        },
        {
          username: "staf_out",
          email: "staf@out.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "viewer_out",
          email: "viewer@out.id",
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

    const insertedLokasi = await db
      .insert(lokasiGudang)
      .values([
        {
          gudangId: gudangUtamaId,
          kodeLokasi: "RAK-A1",
          namaLokasi: "Rak A1 Utama",
        },
        {
          gudangId: gudangCabangId,
          kodeLokasi: "RAK-B1",
          namaLokasi: "Rak B1 Cabang",
        },
      ])
      .returning();
    lokasiUtamaId = insertedLokasi[0]!.id;
    lokasiCabangId = insertedLokasi[1]!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-OUT-A",
          namaBarang: "Kabel Listrik NYM",
          satuanId: pcs!.id,
          hargaBeliDefault: "10000.00",
          hargaJualDefault: "25000.00",
          sisaStok: "10.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-OUT-B",
          namaBarang: "Saklar Dinding",
          satuanId: pcs!.id,
          hargaBeliDefault: "15000.00",
          hargaJualDefault: "30000.00",
          sisaStok: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-OUT-ARSIP",
          namaBarang: "Barang Diarsipkan",
          satuanId: pcs!.id,
          sisaStok: "5.00",
          isArchived: true,
        },
      ])
      .returning();
    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;
    barangArsipId = insertedBarang[2]!.id;

    // Seed stok_gudang with explicit MWA cost basis
    await db.insert(stokGudang).values([
      {
        gudangId: gudangUtamaId,
        barangId: barangAId,
        sisaStok: "10.00",
        biayaRataRata: "10000.0000",
        nilaiPersediaan: "100000.00",
        lokasiId: lokasiUtamaId,
      },
      {
        gudangId: gudangUtamaId,
        barangId: barangBId,
        sisaStok: "5.00",
        biayaRataRata: "15000.0000",
        nilaiPersediaan: "75000.00",
      },
      {
        gudangId: gudangUtamaId,
        barangId: barangArsipId,
        sisaStok: "5.00",
        biayaRataRata: "5000.0000",
        nilaiPersediaan: "25000.00",
      },
    ]);

    const insertedPelanggan = await db
      .insert(pelanggan)
      .values([
        {
          kodePelanggan: "PLG-0001",
          namaPelanggan: "PT Mitra Jaya",
          tipePelanggan: "GROSIR",
          isArchived: false,
        },
        {
          kodePelanggan: "PLG-ARSIP",
          namaPelanggan: "CV Lama Arsip",
          tipePelanggan: "RETAIL",
          isArchived: true,
        },
      ])
      .returning();
    pelangganAktifId = insertedPelanggan[0]!.id;
    pelangganArsipId = insertedPelanggan[1]!.id;

    adminCookie = await signInAs("admin_out", "AdminSandi123!");
    managerCookie = await signInAs("manajer_out", "ManajerSandi123!");
    staffCookie = await signInAs("staf_out", "StafSandi123!");
    viewerCookie = await signInAs("viewer_out", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("enforces all 4 reason validation rules and active entity / lokasi constraints", async () => {
    // 1. PENJUALAN without pelangganId -> 400
    const res1 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          items: [{ barangId: barangAId, quantity: "2", hargaJualSatuan: "25000" }],
        }),
      })
    );
    expect(res1.status).toBe(400);

    // 2. PENJUALAN with archived pelanggan -> 409
    const res2 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganArsipId,
          items: [{ barangId: barangAId, quantity: "2", hargaJualSatuan: "25000" }],
        }),
      })
    );
    expect(res2.status).toBe(409);

    // 3. PEMAKAIAN_INTERNAL with pelangganId -> 400
    const res3 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          pelangganId: pelangganAktifId,
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(res3.status).toBe(400);

    // 4. LAINNYA without header notes -> 400
    const res4 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "LAINNYA",
          notes: "   ",
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(res4.status).toBe(400);

    // 5. Lokasi Gudang belonging to different Gudang -> 400
    const res5 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "SAMPEL_PROMOSI",
          items: [{ barangId: barangAId, lokasiId: lokasiCabangId, quantity: "1" }],
        }),
      })
    );
    expect(res5.status).toBe(400);

    // 6. Archived Gudang -> 409
    const res6 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangArsipId,
          reason: "PEMAKAIAN_INTERNAL",
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(res6.status).toBe(409);

    // 7. Archived Barang -> 409
    const res7 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          items: [{ barangId: barangArsipId, quantity: "1" }],
        }),
      })
    );
    expect(res7.status).toBe(409);

    // 8. Negative hargaJualSatuan -> 400
    const res8 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "SAMPEL_PROMOSI",
          items: [{ barangId: barangAId, quantity: "1", hargaJualSatuan: "-100" }],
        }),
      })
    );
    expect(res8.status).toBe(400);

    // 9. Valid SAMPEL_PROMOSI without pelangganId succeeds (201)
    const res9 = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "SAMPEL_PROMOSI",
          items: [{ barangId: barangAId, lokasiId: lokasiUtamaId, quantity: "1" }],
        }),
      })
    );
    expect(res9.status).toBe(201);
    const data9 = await res9.json();
    expect(data9.item.documentNumber).toMatch(/^OUT-/);
    expect(data9.item.status).toBe("DRAFT");
  });

  it("supports DRAFT -> PATCH -> POST with MWA costing completely decoupled from hargaJualSatuan, and atomic VOID", async () => {
    // Create DRAFT
    const createRes = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          externalRef: "SJ-2026-001",
          notes: "Pengiriman tahap 1",
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaId,
              quantity: "3",
              hargaJualSatuan: "25000.00",
            },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.status).toBe("DRAFT");
    expect(created.totalNilaiJual).toBe("75000.00");

    // Manager edits DRAFT to 4 units @ Rp 25.000 = Rp 100.000
    const patchRes = await patchBarangKeluarDraft(
      new Request(`http://localhost/api/barang-keluar/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          externalRef: "SJ-2026-001-REV",
          notes: "Pengiriman revisi",
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaId,
              quantity: "4",
              hargaJualSatuan: "25000.00",
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).item;
    expect(patched.externalRef).toBe("SJ-2026-001-REV");
    expect(patched.totalNilaiJual).toBe("100000.00");

    // Staff posts DRAFT
    const postRes = await postBarangKeluarPost(
      new Request(`http://localhost/api/barang-keluar/${created.id}/post`, {
        method: "POST",
        headers: { cookie: staffCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(postRes.status).toBe(200);
    const posted = (await postRes.json()).item;
    expect(posted.status).toBe("TERPOSTING");
    expect(posted.items[0].mutasiId).toBeTypeOf("number");
    // MWA unitCost must be 10000.0000 (NOT 25000.00 selling price!)
    expect(posted.items[0].unitCost).toBe("10000.0000");
    expect(posted.items[0].totalCostDelta).toBe("-40000.00");

    // Verify stok_gudang MWA valuation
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
    expect(sgAfterPost?.sisaStok).toBe("6.00");
    expect(sgAfterPost?.biayaRataRata).toBe("10000.0000");
    expect(sgAfterPost?.nilaiPersediaan).toBe("60000.00");

    // Cannot PATCH posted doc -> 409
    const patchPostedRes = await patchBarangKeluarDraft(
      new Request(`http://localhost/api/barang-keluar/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          items: [{ barangId: barangAId, quantity: "1", hargaJualSatuan: "25000" }],
        }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchPostedRes.status).toBe(409);

    // VOID without note -> 400
    const voidNoNote = await postBarangKeluarVoid(
      new Request(`http://localhost/api/barang-keluar/${created.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "  " }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(voidNoNote.status).toBe(400);

    // Atomic VOID by Admin -> 200
    const voidRes = await postBarangKeluarVoid(
      new Request(`http://localhost/api/barang-keluar/${created.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Salah pilih pelanggan" }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(voidRes.status).toBe(200);
    const voided = (await voidRes.json()).item;
    expect(voided.status).toBe("DI_VOID");
    expect(voided.voidNote).toBe("Salah pilih pelanggan");

    // Stock and valuation restored prospectively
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
    expect(sgAfterVoid?.biayaRataRata).toBe("10000.0000");
    expect(sgAfterVoid?.nilaiPersediaan).toBe("100000.00");

    // Second VOID rejected -> 409
    const voidAgain = await postBarangKeluarVoid(
      new Request(`http://localhost/api/barang-keluar/${created.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Coba void ulang" }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(voidAgain.status).toBe(409);
  });

  it("rejects posting atomically (409) when accumulated stock across duplicate Barang lines is insufficient", async () => {
    // barangA has 10.00 in Gudang Utama; two lines of 6.00 + 5.00 = 11.00 > 10.00
    const res = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          postImmediately: true,
          items: [
            { barangId: barangAId, quantity: "6.00", notes: "Baris 1" },
            { barangId: barangAId, quantity: "5.00", notes: "Baris 2" },
          ],
        }),
      })
    );
    expect(res.status).toBe(409);

    // Ensure zero mutasi_stok rows and unchanged stok_gudang
    const db = getDb();
    const mutasiRows = await db.select().from(mutasiStok);
    expect(mutasiRows).toHaveLength(0);
    const [sg] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sg?.sisaStok).toBe("10.00");
  });

  it("supports DRAFT cancellation and GET /api/pelanggan/[id]/riwayat strictly excluding DRAFT, DIBATALKAN, and DI_VOID", async () => {
    // 1. TERPOSTING doc #1: 2 units @ 25000 = 50000
    const d1Res = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          postImmediately: true,
          items: [{ barangId: barangAId, quantity: "2", hargaJualSatuan: "25000" }],
        }),
      })
    );
    expect(d1Res.status).toBe(201);

    // 2. TERPOSTING doc #2: 1 unit @ 30000 = 30000
    const d2Res = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          postImmediately: true,
          items: [{ barangId: barangBId, quantity: "1", hargaJualSatuan: "30000" }],
        }),
      })
    );
    expect(d2Res.status).toBe(201);

    // 3. DRAFT doc (excluded from Pelanggan Riwayat)
    const d3Res = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          items: [{ barangId: barangAId, quantity: "3", hargaJualSatuan: "25000" }],
        }),
      })
    );
    expect(d3Res.status).toBe(201);

    // 4. DIBATALKAN doc (excluded from Pelanggan Riwayat)
    const d4Res = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          items: [{ barangId: barangAId, quantity: "1", hargaJualSatuan: "25000" }],
        }),
      })
    );
    const d4 = (await d4Res.json()).item;
    const cancelRes = await postBarangKeluarCancel(
      new Request(`http://localhost/api/barang-keluar/${d4.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({ note: "Batal order" }),
      }),
      { params: Promise.resolve({ id: String(d4.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).item.status).toBe("DIBATALKAN");

    // 5. DI_VOID doc (excluded from Pelanggan Riwayat)
    const d5Res = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId: pelangganAktifId,
          postImmediately: true,
          items: [{ barangId: barangAId, quantity: "2", hargaJualSatuan: "25000" }],
        }),
      })
    );
    const d5 = (await d5Res.json()).item;
    await postBarangKeluarVoid(
      new Request(`http://localhost/api/barang-keluar/${d5.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Void untuk tes" }),
      }),
      { params: Promise.resolve({ id: String(d5.id) }) }
    );

    // Check Pelanggan Riwayat -> ONLY d1 + d2
    const riwayatRes = await getPelangganRiwayat(
      new Request(`http://localhost/api/pelanggan/${pelangganAktifId}/riwayat`, {
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(pelangganAktifId) }) }
    );
    expect(riwayatRes.status).toBe(200);
    const riwayat = await riwayatRes.json();
    expect(riwayat.summary.totalPengiriman).toBe(2);
    expect(riwayat.summary.totalKuantitas).toBe("3.00");
    expect(riwayat.summary.totalNilaiJual).toBe("80000.00");
    expect(riwayat.items).toHaveLength(2);

    // Referenced Pelanggan cannot be permanently deleted (409)
    const delRes = await deletePelanggan(
      new Request(`http://localhost/api/pelanggan/${pelangganAktifId}`, {
        method: "DELETE",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(pelangganAktifId) }) }
    );
    expect(delRes.status).toBe(409);
  });

  it("lists Riwayat Pengeluaran with Legacy v1 & Di-VOID flags and exports CSV, XLSX, and PDF", async () => {
    const db = getDb();
    // Insert a Legacy v1 KELUAR row directly into mutasi_stok (document_number IS NULL)
    await db.insert(mutasiStok).values({
      gudangId: gudangUtamaId,
      barangId: barangAId,
      type: "KELUAR",
      quantityDelta: "-1.00",
      resultingBalance: "9.00",
      note: "Pengeluaran lama v1",
      documentNumber: null,
      documentType: null,
      documentId: null,
      dibuatOleh: adminUserId,
    });

    // Post a new Barang Keluar doc and then VOID it
    const createRes = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "LAINNYA",
          notes: "Pengeluaran khusus",
          postImmediately: true,
          items: [{ barangId: barangBId, quantity: "2", hargaJualSatuan: "30000" }],
        }),
      })
    );
    const doc = (await createRes.json()).item;
    await postBarangKeluarVoid(
      new Request(`http://localhost/api/barang-keluar/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Koreksi riwayat" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );

    const listRes = await getBarangKeluarRiwayat(
      new Request("http://localhost/api/barang-keluar/riwayat", {
        headers: { cookie: staffCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.total).toBe(2);

    const legacyRow = listData.items.find(
      (r: { isLegacyV1: boolean }) => r.isLegacyV1
    );
    const docRow = listData.items.find(
      (r: { isLegacyV1: boolean }) => !r.isLegacyV1
    );
    expect(legacyRow).toBeDefined();
    expect(legacyRow.documentNumber).toBeNull();
    expect(legacyRow.isVoided).toBe(false);

    expect(docRow).toBeDefined();
    expect(docRow.documentNumber).toBe(doc.documentNumber);
    expect(docRow.isVoided).toBe(true);
    expect(docRow.reason).toBe("LAINNYA");

    // Export CSV
    const csvRes = await getBarangKeluarRiwayat(
      new Request("http://localhost/api/barang-keluar/riwayat?format=csv", {
        headers: { cookie: staffCookie },
      })
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText).toContain(doc.documentNumber);
    expect(csvText).toContain("Legacy v1");

    // Export XLSX
    const xlsxRes = await getBarangKeluarRiwayat(
      new Request("http://localhost/api/barang-keluar/riwayat?format=xlsx", {
        headers: { cookie: staffCookie },
      })
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    const xlsxBuf = await xlsxRes.arrayBuffer();
    expect(xlsxBuf.byteLength).toBeGreaterThan(100);

    // Export PDF
    const pdfRes = await getBarangKeluarRiwayat(
      new Request("http://localhost/api/barang-keluar/riwayat?format=pdf", {
        headers: { cookie: staffCookie },
      })
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toContain("application/pdf");
    const pdfBuf = await pdfRes.arrayBuffer();
    expect(Buffer.from(pdfBuf).subarray(0, 4).toString("ascii")).toBe("%PDF");
  });

  it("enforces RBAC matrix across endpoints", async () => {
    // Unauthenticated -> 401
    const unauth = await getBarangKeluarList(
      new Request("http://localhost/api/barang-keluar")
    );
    expect(unauth.status).toBe(401);

    // Viewer -> 403 on barang-keluar and pelanggan riwayat
    const viewerList = await getBarangKeluarList(
      new Request("http://localhost/api/barang-keluar", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(viewerList.status).toBe(403);

    const viewerPelangganRiwayat = await getPelangganRiwayat(
      new Request(`http://localhost/api/pelanggan/${pelangganAktifId}/riwayat`, {
        headers: { cookie: viewerCookie },
      }),
      { params: Promise.resolve({ id: String(pelangganAktifId) }) }
    );
    expect(viewerPelangganRiwayat.status).toBe(403);

    // Create draft as staff
    const createRes = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const doc = (await createRes.json()).item;

    // Staff cannot PATCH (no barang_keluar:edit) -> 403
    const staffPatch = await patchBarangKeluarDraft(
      new Request(`http://localhost/api/barang-keluar/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          items: [{ barangId: barangAId, quantity: "2" }],
        }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(staffPatch.status).toBe(403);

    // Staff cannot cancel (no barang_keluar:cancel) -> 403
    const staffCancel = await postBarangKeluarCancel(
      new Request(`http://localhost/api/barang-keluar/${doc.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(staffCancel.status).toBe(403);

    // Staff can view detail -> 200
    const staffDetail = await getBarangKeluarDetail(
      new Request(`http://localhost/api/barang-keluar/${doc.id}`, {
        headers: { cookie: staffCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(staffDetail.status).toBe(200);

    // Manager cannot VOID (no mutasi_stok:void) -> 403
    const mgrVoid = await postBarangKeluarVoid(
      new Request(`http://localhost/api/barang-keluar/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({ note: "Tes" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(mgrVoid.status).toBe(403);
  });

  it("filters GET /api/barang-keluar/riwayat strictly by barangId and returns 400 on invalid barangId", async () => {
    // Post a multi-line Barang Keluar covering both barangA and barangB
    const createRes = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          postImmediately: true,
          items: [
            { barangId: barangAId, quantity: "2" },
            { barangId: barangBId, quantity: "1" },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);

    // Filter strictly to barangA
    const resA = await getBarangKeluarRiwayat(
      new Request(
        `http://localhost/api/barang-keluar/riwayat?barangId=${barangAId}`,
        { headers: { cookie: staffCookie } }
      )
    );
    expect(resA.status).toBe(200);
    const dataA = await resA.json();
    expect(dataA.total).toBe(1);
    expect(dataA.items).toHaveLength(1);
    expect(dataA.items[0].barangId).toBe(barangAId);

    // Filter strictly to barangB
    const resB = await getBarangKeluarRiwayat(
      new Request(
        `http://localhost/api/barang-keluar/riwayat?barangId=${barangBId}`,
        { headers: { cookie: staffCookie } }
      )
    );
    expect(resB.status).toBe(200);
    const dataB = await resB.json();
    expect(dataB.total).toBe(1);
    expect(dataB.items).toHaveLength(1);
    expect(dataB.items[0].barangId).toBe(barangBId);

    // Invalid barangId values -> 400
    for (const invalidVal of ["abc", "0", "-5", "1.5"]) {
      const badRes = await getBarangKeluarRiwayat(
        new Request(
          `http://localhost/api/barang-keluar/riwayat?barangId=${invalidVal}`,
          { headers: { cookie: staffCookie } }
        )
      );
      expect(badRes.status).toBe(400);
    }
  });

  it("rejects malformed JSON on POST /api/barang-keluar/[id]/cancel with 400 while allowing empty body", async () => {
    const createRes = await postBarangKeluarCreate(
      new Request("http://localhost/api/barang-keluar", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PEMAKAIAN_INTERNAL",
          items: [{ barangId: barangAId, quantity: "1" }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const doc = (await createRes.json()).item;

    // Malformed JSON -> 400
    const badRes = await postBarangKeluarCancel(
      new Request(`http://localhost/api/barang-keluar/${doc.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: "{bad json",
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(badRes.status).toBe(400);
    expect((await badRes.json()).error).toBe("Format data JSON tidak valid.");

    // Empty body -> 200
    const emptyRes = await postBarangKeluarCancel(
      new Request(`http://localhost/api/barang-keluar/${doc.id}/cancel`, {
        method: "POST",
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(emptyRes.status).toBe(200);
    expect((await emptyRes.json()).item.status).toBe("DIBATALKAN");
  });
});
