import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { barang, satuan, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMutasi, POST as postMutasi } from "@/app/api/mutasi-stok/route";
import { POST as postOpname } from "@/app/api/mutasi-stok/opname/route";
import { POST as postVoid } from "@/app/api/mutasi-stok/[id]/void/route";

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

describe("Stok Opname, VOID Reversal & Mutasi Stok History", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let stafCookie: string;
  let barangId: number;
  let barang2Id: number;
  let adminId: number;
  let stafId: number;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-opname-void";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Opname Void",
      setupCompletedAt: new Date(),
    });
    const insertedUsers = await db
      .insert(users)
      .values([
        {
          username: "admin_toko",
          email: "admin@toko.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "staf_gudang",
          email: "staf@toko.id",
          passwordHash: hashPassword("StafSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
      ])
      .returning();
    adminId = insertedUsers[0]!.id;
    stafId = insertedUsers[1]!.id;

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-001",
          namaBarang: "Pulpen Hitam",
          satuanId: sat.id,
          sisaStok: "0.00",
          stokMinimum: "5.00",
        },
        {
          kodeSku: "SKU-002",
          namaBarang: "Buku Tulis",
          satuanId: sat.id,
          sisaStok: "0.00",
          stokMinimum: "2.00",
        },
      ])
      .returning();
    barangId = insertedBarang[0]!.id;
    barang2Id = insertedBarang[1]!.id;

    adminCookie = await signInAs("admin_toko", "AdminSandi123!");
    stafCookie = await signInAs("staf_gudang", "StafSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("allows Admin to submit Stok Opname with mandatory note, computes physical - system delta, and logs STOK_OPNAME", async () => {
    // Seed 10.00 via MASUK
    await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "10.00" }),
      })
    );

    // Physical count is 7.50 -> delta = -2.50
    const res1 = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          barangId,
          actualQuantity: "7.50",
          note: "Hitung fisik rak A: 2.5 pcs rusak",
        }),
      })
    );
    expect(res1.status).toBe(201);
    const body1 = await res1.json();
    expect(body1.mutasi).toMatchObject({
      barangId,
      type: "OPNAME",
      quantityDelta: "-2.50",
      resultingBalance: "7.50",
      note: "Hitung fisik rak A: 2.5 pcs rusak",
    });
    expect(body1.barang.sisaStok).toBe("7.50");

    // Physical count is 9.00 -> delta = +1.50
    const res2 = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          barangId,
          actualQuantity: 9,
          note: "Ditemukan stok tambahan di gudang belakang",
        }),
      })
    );
    expect(res2.status).toBe(201);
    const body2 = await res2.json();
    expect(body2.mutasi).toMatchObject({
      type: "OPNAME",
      quantityDelta: "1.50",
      resultingBalance: "9.00",
    });
    expect(body2.barang.sisaStok).toBe("9.00");

    // Physical count can be 0.00 -> delta = -9.00
    const res3 = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          barangId,
          actualQuantity: "0",
          note: "Stok habis seluruhnya saat opname",
        }),
      })
    );
    expect(res3.status).toBe(201);
    const body3 = await res3.json();
    expect(body3.mutasi).toMatchObject({
      type: "OPNAME",
      quantityDelta: "-9.00",
      resultingBalance: "0.00",
    });

    // Verify audit_log has 3 STOK_OPNAME entries
    const auditRows = await testDb.pool.query<{
      action: string;
      actor_username: string;
      details: string;
    }>("SELECT action, actor_username, details FROM audit_log WHERE action = 'STOK_OPNAME' ORDER BY id ASC");
    expect(auditRows.rows).toHaveLength(3);
    expect(auditRows.rows[0]).toMatchObject({
      action: "STOK_OPNAME",
      actor_username: "admin_toko",
    });
    expect(auditRows.rows[0]?.details).toContain("SKU-001");
  });

  it("rejects Stok Opname for Staf (403), unauthenticated (401), missing note (400), negative quantity (400), and archived barang (409)", async () => {
    const unauth = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barangId, actualQuantity: "5", note: "Opname" }),
      })
    );
    expect(unauth.status).toBe(401);

    const stafRes = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, actualQuantity: "5", note: "Opname" }),
      })
    );
    expect(stafRes.status).toBe(403);

    const blankNote = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, actualQuantity: "5", note: "   " }),
      })
    );
    expect(blankNote.status).toBe(400);

    const negQty = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, actualQuantity: "-1", note: "Negatif" }),
      })
    );
    expect(negQty.status).toBe(400);

    await testDb.pool.query("UPDATE barang SET is_archived = true WHERE id = $1", [barangId]);
    const archivedRes = await postOpname(
      new Request("http://localhost/api/mutasi-stok/opname", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, actualQuantity: "5", note: "Arsip" }),
      })
    );
    expect(archivedRes.status).toBe(409);

    // Silence unused vars until later slices
    expect(barang2Id).toBeGreaterThan(0);
    expect(adminId).toBeGreaterThan(0);
    expect(stafId).toBeGreaterThan(0);
    expect(getMutasi).toBeDefined();
  });

  it("allows Admin to VOID a mutation once with mandatory note, updates sisa_stok, and logs MUTASI_VOID", async () => {
    const masukRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "10.00", note: "Masuk awal" }),
      })
    );
    const masukBody = await masukRes.json();
    const masukId = masukBody.mutasi.id as number;

    const keluarRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, type: "KELUAR", quantity: "4.00", note: "Salah input keluar" }),
      })
    );
    const keluarBody = await keluarRes.json();
    const keluarId = keluarBody.mutasi.id as number;
    expect(keluarBody.barang.sisaStok).toBe("6.00");

    // Admin voids the KELUAR -> +4.00 -> sisa_stok = 10.00
    const voidRes = await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${keluarId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "Pembatalan salah input keluar" }),
      }),
      { params: Promise.resolve({ id: String(keluarId) }) }
    );
    expect(voidRes.status).toBe(201);
    const voidBody = await voidRes.json();
    expect(voidBody.mutasi).toMatchObject({
      barangId,
      type: "VOID",
      quantityDelta: "4.00",
      resultingBalance: "10.00",
      referenceMutasiId: keluarId,
      note: "Pembatalan salah input keluar",
    });
    expect(voidBody.barang.sisaStok).toBe("10.00");

    // Verify audit_log has MUTASI_VOID
    const auditRows = await testDb.pool.query<{
      action: string;
      actor_username: string;
      details: string;
    }>("SELECT action, actor_username, details FROM audit_log WHERE action = 'MUTASI_VOID'");
    expect(auditRows.rows).toHaveLength(1);
    expect(auditRows.rows[0]?.actor_username).toBe("admin_toko");
    expect(auditRows.rows[0]?.details).toContain(`#${keluarId}`);
    expect(masukId).toBeGreaterThan(0);
  });

  it("rejects double-VOID (including concurrent), VOID of VOID, VOID of MASUK causing negative stock, Staf (403), and missing note (400)", async () => {
    const masukRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "10.00" }),
      })
    );
    const masukId = (await masukRes.json()).mutasi.id as number;

    const keluarRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, type: "KELUAR", quantity: "6.00" }),
      })
    );
    const keluarId = (await keluarRes.json()).mutasi.id as number;
    // Current sisa_stok is 4.00

    // Staf gets 403
    const stafVoid = await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${keluarId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ note: "Coba void oleh staf" }),
      }),
      { params: Promise.resolve({ id: String(keluarId) }) }
    );
    expect(stafVoid.status).toBe(403);

    // Blank note gets 400
    const blankNote = await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${keluarId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "   " }),
      }),
      { params: Promise.resolve({ id: String(keluarId) }) }
    );
    expect(blankNote.status).toBe(400);

    // Voiding MASUK (10.00) when sisa_stok is 4.00 would make sisa_stok = -6.00 -> 409
    const voidMasukNegative = await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${masukId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "Void masuk menyebabkan minus" }),
      }),
      { params: Promise.resolve({ id: String(masukId) }) }
    );
    expect(voidMasukNegative.status).toBe(409);

    // Concurrent double-VOID on keluarId: only 1 succeeds (201), the other gets 409
    const [c1, c2] = await Promise.all([
      postVoid(
        new Request(`http://localhost/api/mutasi-stok/${keluarId}/void`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({ note: "Void paralel 1" }),
        }),
        { params: Promise.resolve({ id: String(keluarId) }) }
      ),
      postVoid(
        new Request(`http://localhost/api/mutasi-stok/${keluarId}/void`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({ note: "Void paralel 2" }),
        }),
        { params: Promise.resolve({ id: String(keluarId) }) }
      ),
    ]);
    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const winnerBody = c1.status === 201 ? await c1.json() : await c2.json();
    const voidMutasiId = winnerBody.mutasi.id as number;

    // Voiding a VOID row -> 409
    const voidOfVoid = await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${voidMutasiId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "Coba void sebuah VOID" }),
      }),
      { params: Promise.resolve({ id: String(voidMutasiId) }) }
    );
    expect(voidOfVoid.status).toBe(409);

    // Non-existent mutasi -> 404
    const notFound = await postVoid(
      new Request("http://localhost/api/mutasi-stok/999999/void", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "Tidak ada" }),
      }),
      { params: Promise.resolve({ id: "999999" }) }
    );
    expect(notFound.status).toBe(404);
  });

  it("filters GET /api/mutasi-stok by barangId, type, date range, dibuatOleh, and paginates with isVoided metadata", async () => {
    // Create 3 mutations across 2 barang and 2 users
    const m1 = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "10.00", note: "M1" }),
      })
    );
    const m1Id = (await m1.json()).mutasi.id as number;

    const m2 = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, type: "KELUAR", quantity: "3.00", note: "M2" }),
      })
    );
    const m2Id = (await m2.json()).mutasi.id as number;

    const m3 = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId: barang2Id, type: "MASUK", quantity: "5.00", note: "M3" }),
      })
    );
    const m3Id = (await m3.json()).mutasi.id as number;

    // Backdate m1 to 2025-01-10T10:00:00Z and keep m2/m3 on 2025-02-15T10:00:00Z
    await testDb.pool.query(
      "UPDATE mutasi_stok SET created_at = '2025-01-10T10:00:00Z' WHERE id = $1",
      [m1Id]
    );
    await testDb.pool.query(
      "UPDATE mutasi_stok SET created_at = '2025-02-15T10:00:00Z' WHERE id IN ($1, $2)",
      [m2Id, m3Id]
    );

    // Admin voids m2
    await postVoid(
      new Request(`http://localhost/api/mutasi-stok/${m2Id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ note: "Void M2" }),
      }),
      { params: Promise.resolve({ id: String(m2Id) }) }
    );

    // Staf filters by dibuatOleh=stafId -> should see m2 and m3 (2 items)
    const byUserRes = await getMutasi(
      new Request(`http://localhost/api/mutasi-stok?dibuatOleh=${stafId}`, {
        headers: { Cookie: stafCookie },
      })
    );
    expect(byUserRes.status).toBe(200);
    const byUserBody = await byUserRes.json();
    expect(byUserBody.total).toBe(2);
    expect(byUserBody.items.map((i: { id: number }) => i.id).sort()).toEqual([m2Id, m3Id].sort());

    // Filter by date range 2025-01-01 to 2025-01-31 -> only m1
    const byDateRes = await getMutasi(
      new Request("http://localhost/api/mutasi-stok?startDate=2025-01-01&endDate=2025-01-31", {
        headers: { Cookie: stafCookie },
      })
    );
    expect(byDateRes.status).toBe(200);
    const byDateBody = await byDateRes.json();
    expect(byDateBody.total).toBe(1);
    expect(byDateBody.items[0].id).toBe(m1Id);
    expect(byDateBody.items[0].isVoided).toBe(false);

    // Check isVoided on m2 and referenceMutasiId on VOID row
    const m2CheckRes = await getMutasi(
      new Request(`http://localhost/api/mutasi-stok?barangId=${barangId}&type=KELUAR`, {
        headers: { Cookie: stafCookie },
      })
    );
    const m2CheckBody = await m2CheckRes.json();
    expect(m2CheckBody.items[0]).toMatchObject({
      id: m2Id,
      isVoided: true,
    });

    // Pagination: pageSize=2, page=2 across all 4 rows
    const page2Res = await getMutasi(
      new Request("http://localhost/api/mutasi-stok?page=2&pageSize=2", {
        headers: { Cookie: stafCookie },
      })
    );
    expect(page2Res.status).toBe(200);
    const page2Body = await page2Res.json();
    expect(page2Body.total).toBe(4);
    expect(page2Body.totalPages).toBe(2);
    expect(page2Body.items).toHaveLength(2);

    // Invalid date or dibuatOleh -> 400
    const badDate = await getMutasi(
      new Request("http://localhost/api/mutasi-stok?startDate=not-a-date", {
        headers: { Cookie: stafCookie },
      })
    );
    expect(badDate.status).toBe(400);

    const badActor = await getMutasi(
      new Request("http://localhost/api/mutasi-stok?dibuatOleh=abc", {
        headers: { Cookie: stafCookie },
      })
    );
    expect(badActor.status).toBe(400);
  });
});
