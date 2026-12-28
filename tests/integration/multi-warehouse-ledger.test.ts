import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/password";
import {
  postWarehouseMutationsInTx,
  voidDocumentMutationsInTx,
  MutasiStokError,
} from "@/lib/mutasi-stok";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMutasi, POST as postMutasi } from "@/app/api/mutasi-stok/route";
import { POST as postVoid } from "@/app/api/mutasi-stok/[id]/void/route";
import { GET as getLookupGudang } from "@/app/api/lookups/gudang/route";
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

describe("Multi-Warehouse Stock Ledger, Document-Level VOID & API Compatibility (#44)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let stafCookie: string;
  let adminUserId: number;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let barangAId: number;
  let barangBId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-mw-ledger";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Multi Gudang",
      setupCompletedAt: new Date(),
    });

    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_mw",
          email: "admin@mw.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "staf_mw",
          email: "staf@mw.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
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
          namaGudang: "Gudang Cabang Timur",
          isDefault: false,
          isArchived: false,
        },
        {
          kodeGudang: "GDG-ARSIP",
          namaGudang: "Gudang Lama",
          isDefault: false,
          isArchived: true,
        },
      ])
      .returning();
    gudangUtamaId = insertedGudang[0]!.id;
    gudangCabangId = insertedGudang[1]!.id;

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "MW-SKU-A",
          namaBarang: "Barang A",
          satuanId: sat!.id,
          sisaStok: "0.00",
          stokMinimum: "2.00",
        },
        {
          kodeSku: "MW-SKU-B",
          namaBarang: "Barang B",
          satuanId: sat!.id,
          sisaStok: "0.00",
          stokMinimum: "2.00",
        },
      ])
      .returning();
    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;

    adminCookie = await signInAs("admin_mw", "AdminSandi123!");
    stafCookie = await signInAs("staf_mw", "StafSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
    delete process.env.DATABASE_URL;
  });

  it("tracks per-warehouse stok_gudang balances independently and keeps barang.sisa_stok synchronized as SUM(stok_gudang.sisa_stok)", async () => {
    const db = getDb();

    // Post +15 to Gudang Utama and +5 to Gudang Cabang for Barang A
    await db.transaction((tx) =>
      postWarehouseMutationsInTx(tx, {
        userId: adminUserId,
        lines: [
          {
            gudangId: gudangUtamaId,
            barangId: barangAId,
            type: "MASUK",
            quantityDeltaCents: 1500,
            note: "Masuk utama",
          },
          {
            gudangId: gudangCabangId,
            barangId: barangAId,
            type: "MASUK",
            quantityDeltaCents: 500,
            note: "Masuk cabang",
          },
        ],
      })
    );

    const [bA] = await db
      .select({ sisaStok: barang.sisaStok })
      .from(barang)
      .where(eq(barang.id, barangAId));
    expect(bA?.sisaStok).toBe("20.00");

    // Trying to deduct 6.00 from Gudang Cabang (which only has 5.00, even though global is 20.00) must fail atomically
    await expect(
      db.transaction((tx) =>
        postWarehouseMutationsInTx(tx, {
          userId: adminUserId,
          lines: [
            {
              gudangId: gudangUtamaId,
              barangId: barangAId,
              type: "PENYESUAIAN",
              quantityDeltaCents: -200,
              note: "Line 1 valid",
            },
            {
              gudangId: gudangCabangId,
              barangId: barangAId,
              type: "PENYESUAIAN",
              quantityDeltaCents: -600,
              note: "Line 2 negative",
            },
          ],
        })
      )
    ).rejects.toThrow(MutasiStokError);

    // Verify neither warehouse changed after rollback
    const stokRows = await db
      .select({ gudangId: stokGudang.gudangId, sisaStok: stokGudang.sisaStok })
      .from(stokGudang)
      .where(eq(stokGudang.barangId, barangAId));
    const byGudang = new Map(stokRows.map((r) => [r.gudangId, r.sisaStok]));
    expect(byGudang.get(gudangUtamaId)).toBe("15.00");
    expect(byGudang.get(gudangCabangId)).toBe("5.00");
  });

  it("supports document-level atomic VOID and blocks single-row VOID on numbered document rows", async () => {
    const db = getDb();

    // Post a 2-line numbered ADJ document
    const posted = await db.transaction((tx) =>
      postWarehouseMutationsInTx(tx, {
        userId: adminUserId,
        lines: [
          {
            gudangId: gudangUtamaId,
            barangId: barangAId,
            type: "PENYESUAIAN",
            quantityDeltaCents: 1000,
            note: "Temuan A",
            documentNumber: "ADJ-202606-0001",
            documentType: "ADJ",
            documentId: 101,
          },
          {
            gudangId: gudangUtamaId,
            barangId: barangBId,
            type: "PENYESUAIAN",
            quantityDeltaCents: 400,
            note: "Temuan B",
            documentNumber: "ADJ-202606-0001",
            documentType: "ADJ",
            documentId: 101,
          },
        ],
      })
    );
    expect(posted.mutasi).toHaveLength(2);

    // Single-row VOID endpoint must reject numbered document rows (409)
    const singleVoidRes = await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${posted.mutasi[0]!.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "Coba void satu baris saja" }),
      }),
      { params: Promise.resolve({ id: String(posted.mutasi[0]!.id) }) }
    );
    expect(singleVoidRes.status).toBe(409);

    // Consume 3.00 of Barang B so voiding ADJ (+4.00) would cause Barang B to go to -3.00 -> must fail atomically
    await db.transaction((tx) =>
      postWarehouseMutationsInTx(tx, {
        userId: adminUserId,
        lines: [
          {
            gudangId: gudangUtamaId,
            barangId: barangBId,
            type: "KELUAR",
            quantityDeltaCents: -300,
            note: "Keluar B",
          },
        ],
      })
    );

    await expect(
      db.transaction((tx) =>
        voidDocumentMutationsInTx(tx, {
          documentType: "ADJ",
          documentId: 101,
          note: "Void gagal karena B kurang",
          userId: adminUserId,
          username: "admin_mw",
        })
      )
    ).rejects.toThrow(MutasiStokError);

    // Verify Barang A is still 10.00 (no partial void)
    const [bAStill] = await db
      .select({ sisaStok: barang.sisaStok })
      .from(barang)
      .where(eq(barang.id, barangAId));
    expect(bAStill?.sisaStok).toBe("10.00");

    // Restock +3.00 of Barang B so document-level VOID now succeeds atomically
    await db.transaction((tx) =>
      postWarehouseMutationsInTx(tx, {
        userId: adminUserId,
        lines: [
          {
            gudangId: gudangUtamaId,
            barangId: barangBId,
            type: "MASUK",
            quantityDeltaCents: 300,
            note: "Restok B",
          },
        ],
      })
    );

    const voided = await db.transaction((tx) =>
      voidDocumentMutationsInTx(tx, {
        documentType: "ADJ",
        documentId: 101,
        note: "Pembatalan dokumen ADJ",
        userId: adminUserId,
        username: "admin_mw",
      })
    );
    expect(voided.voidMutasi).toHaveLength(2);

    const [bAAfter] = await db
      .select({ sisaStok: barang.sisaStok })
      .from(barang)
      .where(eq(barang.id, barangAId));
    const [bBAfter] = await db
      .select({ sisaStok: barang.sisaStok })
      .from(barang)
      .where(eq(barang.id, barangBId));
    expect(bAAfter?.sisaStok).toBe("0.00");
    expect(bBAfter?.sisaStok).toBe("0.00");

    // Second document-level VOID must fail with 409
    await expect(
      db.transaction((tx) =>
        voidDocumentMutationsInTx(tx, {
          documentType: "ADJ",
          documentId: 101,
          note: "Double void",
          userId: adminUserId,
          username: "admin_mw",
        })
      )
    ).rejects.toThrow(MutasiStokError);
  });

  it("supports gudangId selection & filtering on /api/mutasi-stok and active warehouse lookup via /api/lookups/gudang", async () => {
    // Lookup endpoint works for Staf Gudang and excludes archived warehouses
    const unauthLookup = await getLookupGudang(
      new Request("http://localhost/api/lookups/gudang")
    );
    expect(unauthLookup.status).toBe(401);

    const lookupRes = await getLookupGudang(
      new Request("http://localhost/api/lookups/gudang", {
        headers: { Cookie: stafCookie },
      })
    );
    expect(lookupRes.status).toBe(200);
    const lookupBody = await lookupRes.json();
    expect(lookupBody.items).toEqual([
      {
        id: gudangUtamaId,
        kode: "GDG-UTAMA",
        nama: "Gudang Utama",
        isDefault: true,
      },
      {
        id: gudangCabangId,
        kode: "GDG-CABANG",
        nama: "Gudang Cabang Timur",
        isDefault: false,
      },
    ]);

    // POST /api/mutasi-stok without gudangId defaults to Gudang Utama
    const defaultPost = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({
          barangId: barangAId,
          type: "MASUK",
          quantity: "8.00",
          note: "Masuk default gudang",
        }),
      })
    );
    expect(defaultPost.status).toBe(201);
    const defaultPostBody = await defaultPost.json();
    expect(defaultPostBody.mutasi.gudangId).toBe(gudangUtamaId);
    expect(defaultPostBody.mutasi.documentNumber).toBeNull();

    // POST /api/mutasi-stok with explicit gudangCabangId
    const cabangPost = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({
          barangId: barangAId,
          gudangId: gudangCabangId,
          type: "MASUK",
          quantity: "4.00",
          note: "Masuk cabang",
        }),
      })
    );
    expect(cabangPost.status).toBe(201);
    const cabangPostBody = await cabangPost.json();
    expect(cabangPostBody.mutasi.gudangId).toBe(gudangCabangId);
    expect(cabangPostBody.mutasi.resultingBalance).toBe("4.00");
    expect(cabangPostBody.barang.sisaStok).toBe("12.00");

    // GET /api/mutasi-stok?gudangId=gudangCabangId filters and returns gudangName + documentNumber
    const filteredRes = await getMutasi(
      new Request(`http://localhost/api/mutasi-stok?gudangId=${gudangCabangId}`, {
        headers: { Cookie: stafCookie },
      })
    );
    expect(filteredRes.status).toBe(200);
    const filteredBody = await filteredRes.json();
    expect(filteredBody.total).toBe(1);
    expect(filteredBody.items[0]).toMatchObject({
      gudangId: gudangCabangId,
      gudangKode: "GDG-CABANG",
      gudangName: "Gudang Cabang Timur",
      documentNumber: null,
      resultingBalance: "4.00",
    });
  });
});
