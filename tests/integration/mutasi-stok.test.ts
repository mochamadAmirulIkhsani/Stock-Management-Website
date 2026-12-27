import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { barang, satuan, storeSettings, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMutasi, POST as postMutasi } from "@/app/api/mutasi-stok/route";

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

describe("Atomic Stock Ledger (/api/mutasi-stok)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let stafCookie: string;
  let barangId: number;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-mutasi-stok";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE TABLE mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();
    await db.insert(storeSettings).values({
      businessName: "Toko Uji Mutasi",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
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
    ]);
    const [sat] = await db.insert(satuan).values({ name: "kg" }).returning();
    const [brg] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-BERAS-01",
        namaBarang: "Beras Premium",
        satuanId: sat.id,
        sisaStok: "0.00",
        stokMinimum: "5.00",
      })
      .returning();
    barangId = brg.id;

    adminCookie = await signInAs("admin_toko", "AdminSandi123!");
    stafCookie = await signInAs("staf_gudang", "StafSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("creates mutasi_stok table with numeric(12, 2) precision and records MASUK atomically for Staf and Admin", async () => {
    const cols = await testDb.pool.query<{
      column_name: string;
      data_type: string;
      numeric_precision: number | null;
      numeric_scale: number | null;
      is_nullable: string;
    }>(`
      SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'mutasi_stok'
    `);
    const byCol = new Map(cols.rows.map((r) => [r.column_name, r]));

    expect(byCol.get("barang_id")?.is_nullable).toBe("NO");
    expect(byCol.get("type")?.is_nullable).toBe("NO");
    expect(byCol.get("quantity_delta")).toMatchObject({
      data_type: "numeric",
      numeric_precision: 12,
      numeric_scale: 2,
      is_nullable: "NO",
    });
    expect(byCol.get("resulting_balance")).toMatchObject({
      data_type: "numeric",
      numeric_precision: 12,
      numeric_scale: 2,
      is_nullable: "NO",
    });
    expect(byCol.get("note")?.is_nullable).toBe("YES");
    expect(byCol.get("dibuat_oleh")?.is_nullable).toBe("NO");
    expect(byCol.get("created_at")?.is_nullable).toBe("NO");

    // Staf records first MASUK with decimal 12.50
    const res1 = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stafCookie,
        },
        body: JSON.stringify({
          barangId,
          type: "MASUK",
          quantity: "12.50",
          note: "Restok pagi dari supplier",
        }),
      })
    );
    expect(res1.status).toBe(201);
    const body1 = await res1.json();
    expect(body1.mutasi).toMatchObject({
      barangId,
      type: "MASUK",
      quantityDelta: "12.50",
      resultingBalance: "12.50",
      note: "Restok pagi dari supplier",
    });
    expect(body1.barang.sisaStok).toBe("12.50");

    // Admin records second MASUK with decimal 0.75 -> 13.25
    const res2 = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          barangId,
          type: "MASUK",
          quantity: 0.75,
        }),
      })
    );
    expect(res2.status).toBe(201);
    const body2 = await res2.json();
    expect(body2.mutasi).toMatchObject({
      barangId,
      type: "MASUK",
      quantityDelta: "0.75",
      resultingBalance: "13.25",
      note: null,
    });
    expect(body2.barang.sisaStok).toBe("13.25");
  });

  it("records valid KELUAR, rejects KELUAR exceeding sisa_stok, and rejects mutations on archived barang", async () => {
    // Seed 10.50 via MASUK
    const masukRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          barangId,
          type: "MASUK",
          quantity: "10.50",
          note: "Stok awal",
        }),
      })
    );
    expect(masukRes.status).toBe(201);

    // Staf records valid KELUAR of 4.25 -> 6.25 remaining
    const keluarOk = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({
          barangId,
          type: "KELUAR",
          quantity: "4.25",
          note: "Pengiriman toko",
        }),
      })
    );
    expect(keluarOk.status).toBe(201);
    const keluarBody = await keluarOk.json();
    expect(keluarBody.mutasi).toMatchObject({
      type: "KELUAR",
      quantityDelta: "-4.25",
      resultingBalance: "6.25",
    });
    expect(keluarBody.barang.sisaStok).toBe("6.25");

    // KELUAR of 6.26 exceeds 6.25 -> must be rejected (409), no ledger row added, sisa_stok unchanged
    const countBefore = await testDb.pool.query<{ cnt: string }>(
      "SELECT count(*)::text AS cnt FROM mutasi_stok WHERE barang_id = $1",
      [barangId]
    );
    const keluarTooMuch = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({
          barangId,
          type: "KELUAR",
          quantity: "6.26",
        }),
      })
    );
    expect(keluarTooMuch.status).toBe(409);

    const countAfter = await testDb.pool.query<{ cnt: string }>(
      "SELECT count(*)::text AS cnt FROM mutasi_stok WHERE barang_id = $1",
      [barangId]
    );
    expect(countAfter.rows[0]?.cnt).toBe(countBefore.rows[0]?.cnt);

    const barangRow = await testDb.pool.query<{ sisa_stok: string }>(
      "SELECT sisa_stok::text FROM barang WHERE id = $1",
      [barangId]
    );
    expect(barangRow.rows[0]?.sisa_stok).toBe("6.25");

    // Archive barang and verify both MASUK and KELUAR are rejected
    await testDb.pool.query("UPDATE barang SET is_archived = true WHERE id = $1", [barangId]);

    const archivedMasuk = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "1.00" }),
      })
    );
    expect(archivedMasuk.status).toBe(409);

    const archivedKeluar = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, type: "KELUAR", quantity: "1.00" }),
      })
    );
    expect(archivedKeluar.status).toBe(409);

    const countFinal = await testDb.pool.query<{ cnt: string }>(
      "SELECT count(*)::text AS cnt FROM mutasi_stok WHERE barang_id = $1",
      [barangId]
    );
    expect(countFinal.rows[0]?.cnt).toBe(countBefore.rows[0]?.cnt);
  });

  it("rejects unauthenticated requests and invalid quantities", async () => {
    const unauth = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "1.00" }),
      })
    );
    expect(unauth.status).toBe(401);

    for (const badQty of ["0", "0.00", "-5", "1.234", "abc"]) {
      const badRes = await postMutasi(
        new Request("http://localhost/api/mutasi-stok", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: stafCookie },
          body: JSON.stringify({ barangId, type: "MASUK", quantity: badQty }),
        })
      );
      expect(badRes.status).toBe(400);
    }
  });

  it("serializes concurrent KELUAR submissions with SELECT FOR UPDATE so stock never goes negative", async () => {
    const seedRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "10.00" }),
      })
    );
    expect(seedRes.status).toBe(201);

    const requests = Array.from({ length: 10 }, (_, idx) =>
      postMutasi(
        new Request("http://localhost/api/mutasi-stok", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: idx % 2 === 0 ? adminCookie : stafCookie,
          },
          body: JSON.stringify({
            barangId,
            type: "KELUAR",
            quantity: "2.00",
            note: `Keluar paralel #${idx + 1}`,
          }),
        })
      )
    );

    const responses = await Promise.all(requests);
    const statuses = responses.map((r) => r.status);
    const createdCount = statuses.filter((s) => s === 201).length;
    const rejectedCount = statuses.filter((s) => s === 409).length;

    expect(createdCount).toBe(5);
    expect(rejectedCount).toBe(5);

    const barangRow = await testDb.pool.query<{ sisa_stok: string }>(
      "SELECT sisa_stok::text FROM barang WHERE id = $1",
      [barangId]
    );
    expect(barangRow.rows[0]?.sisa_stok).toBe("0.00");

    const sumRow = await testDb.pool.query<{ total: string }>(
      "SELECT COALESCE(SUM(quantity_delta), 0)::numeric(12, 2)::text AS total FROM mutasi_stok WHERE barang_id = $1",
      [barangId]
    );
    expect(sumRow.rows[0]?.total).toBe("0.00");
  });

  it("serializes concurrent mixed MASUK and KELUAR submissions without lost updates", async () => {
    const seedRes = await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "10.00" }),
      })
    );
    expect(seedRes.status).toBe(201);

    const masukReqs = Array.from({ length: 5 }, (_, idx) =>
      postMutasi(
        new Request("http://localhost/api/mutasi-stok", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({
            barangId,
            type: "MASUK",
            quantity: "3.50",
            note: `Masuk paralel #${idx + 1}`,
          }),
        })
      )
    );
    const keluarReqs = Array.from({ length: 5 }, (_, idx) =>
      postMutasi(
        new Request("http://localhost/api/mutasi-stok", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: stafCookie },
          body: JSON.stringify({
            barangId,
            type: "KELUAR",
            quantity: "1.25",
            note: `Keluar paralel #${idx + 1}`,
          }),
        })
      )
    );

    const responses = await Promise.all([...masukReqs, ...keluarReqs]);
    expect(responses.every((r) => r.status === 201)).toBe(true);

    // 10.00 + (5 * 3.50) - (5 * 1.25) = 10.00 + 17.50 - 6.25 = 21.25
    const barangRow = await testDb.pool.query<{ sisa_stok: string }>(
      "SELECT sisa_stok::text FROM barang WHERE id = $1",
      [barangId]
    );
    expect(barangRow.rows[0]?.sisa_stok).toBe("21.25");

    const sumRow = await testDb.pool.query<{ total: string }>(
      "SELECT COALESCE(SUM(quantity_delta), 0)::numeric(12, 2)::text AS total FROM mutasi_stok WHERE barang_id = $1",
      [barangId]
    );
    expect(sumRow.rows[0]?.total).toBe("21.25");
  });

  it("lists mutasi_stok entries via GET /api/mutasi-stok with barang and actor metadata", async () => {
    await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ barangId, type: "MASUK", quantity: "5.00", note: "Masuk 1" }),
      })
    );
    await postMutasi(
      new Request("http://localhost/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: stafCookie },
        body: JSON.stringify({ barangId, type: "KELUAR", quantity: "2.00", note: "Keluar 1" }),
      })
    );

    const listRes = await getMutasi(
      new Request(`http://localhost/api/mutasi-stok?barangId=${barangId}`, {
        headers: { Cookie: stafCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.items).toHaveLength(2);
    expect(listBody.items[0]).toMatchObject({
      type: "KELUAR",
      quantityDelta: "-2.00",
      resultingBalance: "3.00",
      note: "Keluar 1",
      kodeSku: "SKU-BERAS-01",
      namaBarang: "Beras Premium",
      satuanName: "kg",
      dibuatOlehUsername: "staf_gudang",
    });
    expect(listBody.items[1]).toMatchObject({
      type: "MASUK",
      quantityDelta: "5.00",
      resultingBalance: "5.00",
      dibuatOlehUsername: "admin_toko",
    });
  });
});
