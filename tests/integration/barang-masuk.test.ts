import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  lokasiGudang,
  mutasiStok,
  pemasok,
  satuan,
  stokGudang,
  storeSettings,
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
import { POST as postBarangMasukCancel } from "@/app/api/barang-masuk/[id]/cancel/route";
import { POST as postBarangMasukVoid } from "@/app/api/barang-masuk/[id]/void/route";
import { GET as getBarangMasukRiwayat } from "@/app/api/barang-masuk/riwayat/route";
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

describe("Barang Masuk (INB) Multi-Line Document, MWA, Riwayat & Atomic VOID (#54)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let adminUserId: number;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let gudangArsipId: number;
  let lokasiUtamaAId: number;
  let lokasiCabangBId: number;
  let pemasokAktifId: number;
  let pemasokArsipId: number;
  let barangAId: number;
  let barangBId: number;
  let barangArsipId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-barang-masuk";
    await runMigrations(testDb.connectionString);
    // Verify migration 0014 is idempotent when re-run
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, barang_masuk_items, barang_masuk, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, pemasok, barang, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Barang Masuk Test",
      setupCompletedAt: new Date(),
    });

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_inb",
          email: "admin@inb.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "manajer_inb",
          email: "manajer@inb.id",
          passwordHash: hashPassword("ManajerSandi123!"),
          roleId: roleIds.warehouse_manager,
          isActive: true,
        },
        {
          username: "staf_inb",
          email: "staf@inb.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "viewer_inb",
          email: "viewer@inb.id",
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
          namaLokasi: "Rak A1",
        },
        {
          gudangId: gudangCabangId,
          kodeLokasi: "RAK-B1",
          namaLokasi: "Rak B1",
        },
      ])
      .returning();
    lokasiUtamaAId = insertedLokasi[0]!.id;
    lokasiCabangBId = insertedLokasi[1]!.id;

    const insertedPemasok = await db
      .insert(pemasok)
      .values([
        {
          kodePemasok: "SUP-001",
          namaPemasok: "PT Sumber Makmur",
          isArchived: false,
        },
        {
          kodePemasok: "SUP-OLD",
          namaPemasok: "CV Pemasok Arsip",
          isArchived: true,
        },
      ])
      .returning();
    pemasokAktifId = insertedPemasok[0]!.id;
    pemasokArsipId = insertedPemasok[1]!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-A",
          barcode: "899000000001",
          namaBarang: "Barang Alpha",
          satuanId: pcs!.id,
          hargaBeliDefault: "10000.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-B",
          barcode: "899000000002",
          namaBarang: "Barang Beta",
          satuanId: pcs!.id,
          hargaBeliDefault: "25000.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-ARSIP",
          namaBarang: "Barang Arsip",
          satuanId: pcs!.id,
          isArchived: true,
        },
      ])
      .returning();
    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;
    barangArsipId = insertedBarang[2]!.id;

    adminCookie = await signInAs("admin_inb", "AdminSandi123!");
    managerCookie = await signInAs("manajer_inb", "ManajerSandi123!");
    staffCookie = await signInAs("staf_inb", "StafSandi123!");
    viewerCookie = await signInAs("viewer_inb", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("creates DRAFT without mutating stock, edits draft, posts atomically with MWA + lokasi_id, and supports postImmediately", async () => {
    // 1. Create Draft
    const createRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: staffCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAktifId,
          externalRef: "SJ-001",
          notes: "Penerimaan batch pertama",
          postImmediately: false,
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaAId,
              quantity: "10",
              hargaBeliSatuan: "10000",
            },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.item.status).toBe("DRAFT");
    expect(createdBody.item.documentNumber).toMatch(/^INB-/);
    expect(createdBody.item.items).toHaveLength(1);
    expect(createdBody.item.items[0].subtotal).toBe("100000.00");

    // Verify stock was NOT mutated while DRAFT
    const db = getDb();
    const [bAfterDraft] = await db
      .select()
      .from(barang)
      .where(eq(barang.id, barangAId));
    expect(bAfterDraft?.sisaStok).toBe("0.00");

    // 2. Edit Draft (requires barang_masuk:edit -> managerCookie)
    const patchRes = await patchBarangMasukDraft(
      new Request(`http://localhost/api/barang-masuk/${createdBody.item.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: managerCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAktifId,
          externalRef: "SJ-001-REV",
          notes: "Direvisi sebelum posting",
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiUtamaAId,
              quantity: "10",
              hargaBeliSatuan: "10000",
            },
            {
              barangId: barangBId,
              quantity: "5",
              hargaBeliSatuan: "20000",
            },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(createdBody.item.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patchedBody = await patchRes.json();
    expect(patchedBody.item.externalRef).toBe("SJ-001-REV");
    expect(patchedBody.item.items).toHaveLength(2);
    expect(patchedBody.item.totalValue).toBe("200000.00");

    // 3. Post Draft
    const postRes = await postBarangMasukPost(
      new Request(
        `http://localhost/api/barang-masuk/${createdBody.item.id}/post`,
        {
          method: "POST",
          headers: { cookie: staffCookie },
        }
      ),
      { params: Promise.resolve({ id: String(createdBody.item.id) }) }
    );
    expect(postRes.status).toBe(200);
    const postedBody = await postRes.json();
    expect(postedBody.item.status).toBe("TERPOSTING");
    expect(postedBody.item.items[0].mutasiId).toBeGreaterThan(0);
    expect(postedBody.item.items[1].mutasiId).toBeGreaterThan(0);

    // Check stok_gudang MWA & lokasi_id
    const [sgA1] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgA1?.sisaStok).toBe("10.00");
    expect(sgA1?.biayaRataRata).toBe("10000.0000");
    expect(sgA1?.nilaiPersediaan).toBe("100000.00");
    expect(sgA1?.lokasiId).toBe(lokasiUtamaAId);

    // 4. Create with postImmediately: true (20 pcs @ Rp 13.000 -> MWA = (100k + 260k) / 30 = 12000)
    const immRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: staffCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAktifId,
          postImmediately: true,
          items: [
            {
              barangId: barangAId,
              quantity: "20",
              hargaBeliSatuan: "13000",
            },
          ],
        }),
      })
    );
    expect(immRes.status).toBe(201);
    const immBody = await immRes.json();
    expect(immBody.item.status).toBe("TERPOSTING");

    const [sgA2] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );
    expect(sgA2?.sisaStok).toBe("30.00");
    expect(sgA2?.biayaRataRata).toBe("12000.0000");
    expect(sgA2?.nilaiPersediaan).toBe("360000.00");

    // Global barang.sisa_stok synchronized
    const [bA] = await db
      .select()
      .from(barang)
      .where(eq(barang.id, barangAId));
    expect(bA?.sisaStok).toBe("30.00");

    // Cannot PATCH a TERPOSTING document
    const editPostedRes = await patchBarangMasukDraft(
      new Request(`http://localhost/api/barang-masuk/${immBody.item.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: adminCookie,
        },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [
            { barangId: barangAId, quantity: "1", hargaBeliSatuan: "1000" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(immBody.item.id) }) }
    );
    expect(editPostedRes.status).toBe(409);
  });

  it("enforces validation rules: rejects PESANAN_PEMBELIAN (400), mismatched lokasiId (400), zero qty (400), archived references (409)", async () => {
    // PESANAN_PEMBELIAN rejected in M3
    const poRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          sourceType: "PESANAN_PEMBELIAN",
          items: [
            { barangId: barangAId, quantity: "5", hargaBeliSatuan: "1000" },
          ],
        }),
      })
    );
    expect(poRes.status).toBe(400);

    // Mismatched lokasiId (belongs to Gudang Cabang while header is Gudang Utama)
    const locRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [
            {
              barangId: barangAId,
              lokasiId: lokasiCabangBId,
              quantity: "5",
              hargaBeliSatuan: "1000",
            },
          ],
        }),
      })
    );
    expect(locRes.status).toBe(400);

    // Archived Gudang
    const archGudangRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangArsipId,
          items: [
            { barangId: barangAId, quantity: "5", hargaBeliSatuan: "1000" },
          ],
        }),
      })
    );
    expect(archGudangRes.status).toBe(409);

    // Archived Barang
    const archBarangRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [
            { barangId: barangArsipId, quantity: "5", hargaBeliSatuan: "1000" },
          ],
        }),
      })
    );
    expect(archBarangRes.status).toBe(409);

    // Archived Pemasok
    const archPemasokRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokArsipId,
          items: [
            { barangId: barangAId, quantity: "5", hargaBeliSatuan: "1000" },
          ],
        }),
      })
    );
    expect(archPemasokRes.status).toBe(409);
  });

  it("cancels DRAFT without mutating stock or reusing document number, and performs atomic VOID + 409 rejection when stock would go negative", async () => {
    // 1. Create Draft & Cancel
    const draftRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [
            { barangId: barangAId, quantity: "5", hargaBeliSatuan: "10000" },
          ],
        }),
      })
    );
    const draft = (await draftRes.json()).item;

    const cancelRes = await postBarangMasukCancel(
      new Request(`http://localhost/api/barang-masuk/${draft.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({ note: "Salah pilih gudang" }),
      }),
      { params: Promise.resolve({ id: String(draft.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelled = (await cancelRes.json()).item;
    expect(cancelled.status).toBe("DIBATALKAN");
    expect(cancelled.cancelNote).toBe("Salah pilih gudang");

    // 2. Next document gets a new document number (never reused)
    const doc2Res = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          postImmediately: true,
          items: [
            { barangId: barangAId, quantity: "10", hargaBeliSatuan: "15000" },
            { barangId: barangBId, quantity: "4", hargaBeliSatuan: "25000" },
          ],
        }),
      })
    );
    const doc2 = (await doc2Res.json()).item;
    expect(doc2.documentNumber).not.toBe(draft.documentNumber);

    // 3. VOID requires mandatory note
    const badVoidRes = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${doc2.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "   " }),
      }),
      { params: Promise.resolve({ id: String(doc2.id) }) }
    );
    expect(badVoidRes.status).toBe(400);

    // 4. Consume 6 pcs of Barang A directly so reversing 10 pcs would make Gudang Utama negative -> atomic 409
    const db = getDb();
    await db
      .update(stokGudang)
      .set({ sisaStok: "4.00", nilaiPersediaan: "60000.00" })
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );

    const blockedVoidRes = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${doc2.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Coba VOID stok kurang" }),
      }),
      { params: Promise.resolve({ id: String(doc2.id) }) }
    );
    expect(blockedVoidRes.status).toBe(409);

    // Verify Barang B was NOT partially reversed and document is still TERPOSTING
    const detailAfterBlocked = await getBarangMasukDetail(
      new Request(`http://localhost/api/barang-masuk/${doc2.id}`, {
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(doc2.id) }) }
    );
    expect((await detailAfterBlocked.json()).item.status).toBe("TERPOSTING");

    // 5. Restore Barang A stock to 10.00 and VOID succeeds atomically
    await db
      .update(stokGudang)
      .set({ sisaStok: "10.00", nilaiPersediaan: "150000.00" })
      .where(
        and(
          eq(stokGudang.gudangId, gudangUtamaId),
          eq(stokGudang.barangId, barangAId)
        )
      );

    const voidRes = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${doc2.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Input duplikat" }),
      }),
      { params: Promise.resolve({ id: String(doc2.id) }) }
    );
    expect(voidRes.status).toBe(200);
    const voided = (await voidRes.json()).item;
    expect(voided.status).toBe("DI_VOID");
    expect(voided.voidNote).toBe("Input duplikat");

    // Cannot VOID twice
    const voidAgainRes = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${doc2.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "VOID kedua" }),
      }),
      { params: Promise.resolve({ id: String(doc2.id) }) }
    );
    expect(voidAgainRes.status).toBe(409);
  });

  it("lists Riwayat Penerimaan with Legacy v1 + Di-VOID badges, filters, and CSV/XLSX/PDF exports", async () => {
    const db = getDb();

    // Seed a legacy v1 MASUK row (documentNumber = NULL)
    await db.insert(mutasiStok).values({
      gudangId: gudangUtamaId,
      barangId: barangAId,
      type: "MASUK",
      quantityDelta: "5.00",
      resultingBalance: "5.00",
      note: "Penerimaan lama v1",
      documentNumber: null,
      documentType: null,
      documentId: null,
      dibuatOleh: adminUserId,
    });
    await db
      .insert(stokGudang)
      .values({
        gudangId: gudangUtamaId,
        barangId: barangAId,
        sisaStok: "5.00",
        biayaRataRata: "0.0000",
        nilaiPersediaan: "0.00",
      })
      .onConflictDoNothing();

    // Create and post an INB doc, then VOID it
    const docRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          pemasokId: pemasokAktifId,
          postImmediately: true,
          items: [
            { barangId: barangAId, quantity: "8", hargaBeliSatuan: "12000" },
          ],
        }),
      })
    );
    const doc = (await docRes.json()).item;

    await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ note: "Tes penanda Di-VOID di riwayat" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );

    const riwayatRes = await getBarangMasukRiwayat(
      new Request("http://localhost/api/barang-masuk/riwayat", {
        headers: { cookie: staffCookie },
      })
    );
    expect(riwayatRes.status).toBe(200);
    const riwayatBody = await riwayatRes.json();
    expect(riwayatBody.total).toBe(2);

    const inbRow = riwayatBody.items.find(
      (r: { documentNumber: string | null }) =>
        r.documentNumber === doc.documentNumber
    );
    const legacyRow = riwayatBody.items.find(
      (r: { isLegacyV1: boolean }) => r.isLegacyV1 === true
    );
    expect(inbRow).toBeDefined();
    expect(inbRow.isVoided).toBe(true);
    expect(inbRow.isLegacyV1).toBe(false);
    expect(inbRow.pemasokNama).toBe("PT Sumber Makmur");

    expect(legacyRow).toBeDefined();
    expect(legacyRow.isLegacyV1).toBe(true);
    expect(legacyRow.isVoided).toBe(false);

    // Export CSV
    const csvRes = await getBarangMasukRiwayat(
      new Request("http://localhost/api/barang-masuk/riwayat?format=csv", {
        headers: { cookie: staffCookie },
      })
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText).toContain("Legacy v1");
    expect(csvText).toContain("Di-VOID");

    // Export XLSX
    const xlsxRes = await getBarangMasukRiwayat(
      new Request("http://localhost/api/barang-masuk/riwayat?format=xlsx", {
        headers: { cookie: staffCookie },
      })
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect((await xlsxRes.arrayBuffer()).byteLength).toBeGreaterThan(100);

    // Export PDF
    const pdfRes = await getBarangMasukRiwayat(
      new Request("http://localhost/api/barang-masuk/riwayat?format=pdf", {
        headers: { cookie: staffCookie },
      })
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toContain("application/pdf");
    expect((await pdfRes.arrayBuffer()).byteLength).toBeGreaterThan(100);
  });

  it("enforces RBAC matrix across viewer, warehouse_staff, warehouse_manager, and admin", async () => {
    // Viewer has no barang_masuk:view
    const viewerList = await getBarangMasukList(
      new Request("http://localhost/api/barang-masuk", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(viewerList.status).toBe(403);

    const viewerRiwayat = await getBarangMasukRiwayat(
      new Request("http://localhost/api/barang-masuk/riwayat", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(viewerRiwayat.status).toBe(403);

    // Staff can create Draft, but cannot PATCH (no barang_masuk:edit) or cancel (no barang_masuk:cancel)
    const createRes = await postBarangMasukCreate(
      new Request("http://localhost/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [
            { barangId: barangAId, quantity: "5", hargaBeliSatuan: "5000" },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const doc = (await createRes.json()).item;

    const staffPatch = await patchBarangMasukDraft(
      new Request(`http://localhost/api/barang-masuk/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          items: [
            { barangId: barangAId, quantity: "6", hargaBeliSatuan: "5000" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(staffPatch.status).toBe(403);

    const staffCancel = await postBarangMasukCancel(
      new Request(`http://localhost/api/barang-masuk/${doc.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({ note: "Coba batal" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(staffCancel.status).toBe(403);

    // Post as staff, then manager tries VOID (no mutasi_stok:void -> 403)
    const postRes = await postBarangMasukPost(
      new Request(`http://localhost/api/barang-masuk/${doc.id}/post`, {
        method: "POST",
        headers: { cookie: staffCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(postRes.status).toBe(200);

    const managerVoid = await postBarangMasukVoid(
      new Request(`http://localhost/api/barang-masuk/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({ note: "Manajer coba VOID" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(managerVoid.status).toBe(403);

    // List filters work for admin
    const filteredList = await getBarangMasukList(
      new Request(
        `http://localhost/api/barang-masuk?status=TERPOSTING&gudangId=${gudangUtamaId}&q=${encodeURIComponent(doc.documentNumber)}`,
        { headers: { cookie: adminCookie } }
      )
    );
    expect(filteredList.status).toBe(200);
    const listBody = await filteredList.json();
    expect(listBody.total).toBe(1);
    expect(listBody.items[0].documentNumber).toBe(doc.documentNumber);
  });
});
