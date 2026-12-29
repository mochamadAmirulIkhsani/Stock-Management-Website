import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { barang, gudang, satuan, users } from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { recordStockMutation } from "@/lib/mutasi-stok";
import { GET as listGudang, POST as createGudang } from "@/app/api/gudang/route";
import {
  DELETE as deleteGudang,
  GET as getGudangDetail,
  PATCH as updateGudang,
} from "@/app/api/gudang/[id]/route";
import {
  startTestDatabase,
  type TestDatabase,
} from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function authedRequest(
  url: string,
  token: string,
  init: RequestInit = {}
): Request {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, { ...init, headers });
}

describe("M2.4 Gudang CRUD, Default Reassignment & Archive/Delete Guardrails", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;
  let adminToken: string;
  let managerToken: string;
  let staffToken: string;
  let adminUserId: number;
  let defaultGudangId: number;
  let testBarangId: number;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    prevDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
    await closePool();

    const db = getDb();
    const roleIds = await getSystemRoleIds();
    const pw = "hashed-test-password";

    const [admin] = await db
      .insert(users)
      .values({
        username: "admin_gudang",
        email: "admin_gudang@example.com",
        passwordHash: pw,
        roleId: roleIds.super_admin,
      })
      .returning();
    adminUserId = admin!.id;
    adminToken = createSessionToken(admin!.id, 1);

    const [manager] = await db
      .insert(users)
      .values({
        username: "manager_gudang",
        email: "manager_gudang@example.com",
        passwordHash: pw,
        roleId: roleIds.warehouse_manager,
      })
      .returning();
    managerToken = createSessionToken(manager!.id, 1);

    const [staff] = await db
      .insert(users)
      .values({
        username: "staff_gudang",
        email: "staff_gudang@example.com",
        passwordHash: pw,
        roleId: roleIds.warehouse_staff,
      })
      .returning();
    staffToken = createSessionToken(staff!.id, 1);

    const [gdgUtama] = await db.select().from(gudang).limit(1);
    defaultGudangId = gdgUtama!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [brg] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-GDG-001",
        namaBarang: "Baut M8",
        satuanId: pcs!.id,
        stokMinimum: "5.00",
      })
      .returning();
    testBarangId = brg!.id;
  }, 60_000);

  afterAll(async () => {
    await closePool();
    if (prevDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDatabaseUrl;
    }
    await testDb.cleanup();
  });

  it("enforces gudang:view and gudang:manage RBAC permissions", async () => {
    // Staf Gudang lacks gudang:view and gudang:manage -> 403
    const staffListRes = await listGudang(
      authedRequest("http://localhost/api/gudang", staffToken)
    );
    expect(staffListRes.status).toBe(403);

    // Manajer Gudang has gudang:view (200) but lacks gudang:manage (403 on POST)
    const managerListRes = await listGudang(
      authedRequest("http://localhost/api/gudang", managerToken)
    );
    expect(managerListRes.status).toBe(200);

    const managerCreateRes = await createGudang(
      authedRequest("http://localhost/api/gudang", managerToken, {
        method: "POST",
        body: JSON.stringify({
          kodeGudang: "GDG-MGR",
          namaGudang: "Gudang Manajer",
        }),
      })
    );
    expect(managerCreateRes.status).toBe(403);
  });

  it("creates, lists, edits, and rejects duplicate case-insensitive kodeGudang", async () => {
    const createRes = await createGudang(
      authedRequest("http://localhost/api/gudang", adminToken, {
        method: "POST",
        body: JSON.stringify({
          kodeGudang: "GDG-TIMUR",
          namaGudang: "Gudang Timur",
          alamat: "Jl. Raya Timur No. 10",
          kapasitasMaksUnit: 500,
          kapasitasMaksSlot: 20,
          notes: "Gudang distribusi timur",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.item.kodeGudang).toBe("GDG-TIMUR");
    expect(created.item.namaGudang).toBe("Gudang Timur");
    expect(created.item.kapasitasMaksUnit).toBe("500.00");
    expect(created.item.kapasitasMaksSlot).toBe(20);
    expect(created.item.isDefault).toBe(false);

    // Duplicate case-insensitive code rejected with 409
    const dupRes = await createGudang(
      authedRequest("http://localhost/api/gudang", adminToken, {
        method: "POST",
        body: JSON.stringify({
          kodeGudang: "gdg-timur",
          namaGudang: "Gudang Timur Duplikat",
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Edit gudang
    const patchRes = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${created.item.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({
          namaGudang: "Gudang Timur Utama",
          kapasitasMaksUnit: 1000,
        }),
      }),
      { params: Promise.resolve({ id: String(created.item.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.item.namaGudang).toBe("Gudang Timur Utama");
    expect(patched.item.kapasitasMaksUnit).toBe("1000.00");

    // Get detail
    const detailRes = await getGudangDetail(
      authedRequest(`http://localhost/api/gudang/${created.item.id}`, adminToken),
      { params: Promise.resolve({ id: String(created.item.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.item.kodeGudang).toBe("GDG-TIMUR");
  });

  it("reassigns active default Gudang atomically and blocks archiving the default Gudang", async () => {
    const createRes = await createGudang(
      authedRequest("http://localhost/api/gudang", adminToken, {
        method: "POST",
        body: JSON.stringify({
          kodeGudang: "GDG-BARAT",
          namaGudang: "Gudang Barat",
        }),
      })
    );
    const { item: barat } = await createRes.json();

    // Blocking archive on current default Gudang Utama
    const archiveDefaultRes = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${defaultGudangId}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isArchived: true }),
      }),
      { params: Promise.resolve({ id: String(defaultGudangId) }) }
    );
    expect(archiveDefaultRes.status).toBe(409);
    const archiveErr = await archiveDefaultRes.json();
    expect(archiveErr.error).toMatch(/default/i);

    // Reassign default to Gudang Barat
    const reassignRes = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${barat.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isDefault: true }),
      }),
      { params: Promise.resolve({ id: String(barat.id) }) }
    );
    expect(reassignRes.status).toBe(200);
    expect((await reassignRes.json()).item.isDefault).toBe(true);

    // Old default is no longer default
    const oldDetailRes = await getGudangDetail(
      authedRequest(`http://localhost/api/gudang/${defaultGudangId}`, adminToken),
      { params: Promise.resolve({ id: String(defaultGudangId) }) }
    );
    expect((await oldDetailRes.json()).item.isDefault).toBe(false);

    // Restore default back to Gudang Utama
    const restoreDefaultRes = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${defaultGudangId}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isDefault: true }),
      }),
      { params: Promise.resolve({ id: String(defaultGudangId) }) }
    );
    expect(restoreDefaultRes.status).toBe(200);
  });

  it("blocks hard-deleting Gudang with Mutasi Stok and blocks archiving Gudang with positive Sisa Stok", async () => {
    const createRes = await createGudang(
      authedRequest("http://localhost/api/gudang", adminToken, {
        method: "POST",
        body: JSON.stringify({
          kodeGudang: "GDG-STOK",
          namaGudang: "Gudang Berstok",
        }),
      })
    );
    const { item: gdgStok } = await createRes.json();

    // Add stock (+10) to GDG-STOK
    await recordStockMutation(getDb(), {
      barangId: testBarangId,
      gudangId: gdgStok.id,
      type: "MASUK",
      quantity: "10.00",
      note: "Stok awal gudang",
      userId: adminUserId,
    });

    // Hard delete blocked (has mutasi_stok) -> 409
    const delWithMutasi = await deleteGudang(
      authedRequest(`http://localhost/api/gudang/${gdgStok.id}`, adminToken, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: String(gdgStok.id) }) }
    );
    expect(delWithMutasi.status).toBe(409);

    // Archive blocked (sisa_stok > 0) -> 409
    const archiveWithStock = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${gdgStok.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isArchived: true }),
      }),
      { params: Promise.resolve({ id: String(gdgStok.id) }) }
    );
    expect(archiveWithStock.status).toBe(409);
    const stockErr = await archiveWithStock.json();
    expect(stockErr.error).toMatch(/sisa stok/i);

    // Drain stock to 0 (-10)
    await recordStockMutation(getDb(), {
      barangId: testBarangId,
      gudangId: gdgStok.id,
      type: "KELUAR",
      quantity: "10.00",
      note: "Kosongkan gudang",
      userId: adminUserId,
    });

    // Hard delete STILL blocked because mutasi_stok history exists -> 409
    const delStillBlocked = await deleteGudang(
      authedRequest(`http://localhost/api/gudang/${gdgStok.id}`, adminToken, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: String(gdgStok.id) }) }
    );
    expect(delStillBlocked.status).toBe(409);

    // Archive now succeeds because sisa_stok == 0 and not default
    const archiveZeroStock = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${gdgStok.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isArchived: true }),
      }),
      { params: Promise.resolve({ id: String(gdgStok.id) }) }
    );
    expect(archiveZeroStock.status).toBe(200);
    expect((await archiveZeroStock.json()).item.isArchived).toBe(true);

    // Hard delete of brand-new unused gudang succeeds
    const unusedRes = await createGudang(
      authedRequest("http://localhost/api/gudang", adminToken, {
        method: "POST",
        body: JSON.stringify({
          kodeGudang: "GDG-TEMP",
          namaGudang: "Gudang Sementara",
        }),
      })
    );
    const { item: unused } = await unusedRes.json();
    const delUnused = await deleteGudang(
      authedRequest(`http://localhost/api/gudang/${unused.id}`, adminToken, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: String(unused.id) }) }
    );
    expect(delUnused.status).toBe(200);
    expect((await delUnused.json()).ok).toBe(true);
  });
});
