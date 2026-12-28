import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  permissions,
  rolePermissions,
  roles,
  satuan,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { recordStockMutation } from "@/lib/mutasi-stok";
import { POST as createGudang } from "@/app/api/gudang/route";
import {
  GET as listZona,
  POST as createZona,
} from "@/app/api/gudang/[id]/zona/route";
import {
  DELETE as deleteZona,
  PATCH as updateZona,
} from "@/app/api/gudang/[id]/zona/[zonaId]/route";
import {
  GET as listLokasi,
  POST as createLokasi,
} from "@/app/api/gudang/[id]/lokasi/route";
import {
  DELETE as deleteLokasi,
  PATCH as updateLokasi,
} from "@/app/api/gudang/[id]/lokasi/[lokasiId]/route";
import { GET as getKapasitas } from "@/app/api/gudang/kapasitas/route";
import { PATCH as updateStokGudang } from "@/app/api/stok-gudang/[gudangId]/[barangId]/route";
import { PATCH as updateGudangSettingsRoute } from "@/app/api/pengaturan/gudang/route";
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

describe("M2.4 Zona Gudang, Lokasi Gudang & Soft Capacity Monitoring", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;
  let adminToken: string;
  let managerToken: string;
  let staffToken: string;
  let adminUserId: number;
  let gudangAId: number;
  let gudangBId: number;
  let barang1Id: number;
  let barang2Id: number;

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
        username: "admin_zl",
        email: "admin_zl@example.com",
        passwordHash: pw,
        roleId: roleIds.super_admin,
      })
      .returning();
    adminUserId = admin!.id;
    adminToken = createSessionToken(admin!.id, 1);

    const [manager] = await db
      .insert(users)
      .values({
        username: "mgr_zl",
        email: "mgr_zl@example.com",
        passwordHash: pw,
        roleId: roleIds.warehouse_manager,
      })
      .returning();
    managerToken = createSessionToken(manager!.id, 1);

    const [staff] = await db
      .insert(users)
      .values({
        username: "staff_zl",
        email: "staff_zl@example.com",
        passwordHash: pw,
        roleId: roleIds.warehouse_staff,
      })
      .returning();
    staffToken = createSessionToken(staff!.id, 1);

    const [gdgA] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-A",
        namaGudang: "Gudang Alpha",
        kapasitasMaksUnit: "100.00",
        kapasitasMaksSlot: 2,
      })
      .returning();
    gudangAId = gdgA!.id;

    const [gdgB] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-B",
        namaGudang: "Gudang Beta",
      })
      .returning();
    gudangBId = gdgB!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [b1] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-CAP-01",
        namaBarang: "Barang Kapasitas 1",
        satuanId: pcs!.id,
      })
      .returning();
    const [b2] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-CAP-02",
        namaBarang: "Barang Kapasitas 2",
        satuanId: pcs!.id,
      })
      .returning();
    barang1Id = b1!.id;
    barang2Id = b2!.id;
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

  it("manages Zona Gudang and Lokasi Gudang (with & without zonaId), rejecting cross-warehouse zonaId and duplicate codes", async () => {
    // Staff cannot mutate zona/lokasi
    const staffDeny = await createZona(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/zona`, staffToken, {
        method: "POST",
        body: JSON.stringify({ kodeZona: "Z-DENY", namaZona: "Deny" }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(staffDeny.status).toBe(403);

    // Manager with lokasi_gudang:manage creates Zona in Gudang A & Gudang B
    const zARes = await createZona(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/zona`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          kodeZona: "Z-DINGIN",
          namaZona: "Zona Dingin",
          kapasitasMaksUnit: 50,
          kapasitasMaksSlot: 2,
        }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(zARes.status).toBe(201);
    const { item: zonaA } = await zARes.json();

    // Duplicate case-insensitive kodeZona in same Gudang -> 409
    const dupZonaRes = await createZona(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/zona`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          kodeZona: "z-dingin",
          namaZona: "Duplikat",
        }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(dupZonaRes.status).toBe(409);

    // Same kodeZona in Gudang B is allowed
    const zBRes = await createZona(
      authedRequest(`http://localhost/api/gudang/${gudangBId}/zona`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          kodeZona: "Z-DINGIN",
          namaZona: "Zona Dingin Beta",
        }),
      }),
      { params: Promise.resolve({ id: String(gudangBId) }) }
    );
    expect(zBRes.status).toBe(201);
    const { item: zonaB } = await zBRes.json();

    // Cross-warehouse zonaId rejected when creating Lokasi in Gudang A -> 400
    const crossLokRes = await createLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/lokasi`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          zonaId: zonaB.id,
          kodeLokasi: "RAK-X1",
          namaLokasi: "Rak Salah Gudang",
        }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(crossLokRes.status).toBe(400);

    // Create Lokasi under Zona A
    const lok1Res = await createLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/lokasi`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          zonaId: zonaA.id,
          kodeLokasi: "RAK-A1",
          namaLokasi: "Rak A1",
        }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(lok1Res.status).toBe(201);
    const { item: lok1 } = await lok1Res.json();
    expect(lok1.zonaId).toBe(zonaA.id);

    // Create Lokasi directly under Gudang A (zonaId = null)
    const lok2Res = await createLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/lokasi`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          zonaId: null,
          kodeLokasi: "BIN-LANGSUNG",
          namaLokasi: "Bin Langsung",
        }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(lok2Res.status).toBe(201);
    const { item: lok2 } = await lok2Res.json();
    expect(lok2.zonaId).toBeNull();

    // Duplicate case-insensitive kodeLokasi in Gudang A -> 409
    const dupLokRes = await createLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/lokasi`, managerToken, {
        method: "POST",
        body: JSON.stringify({
          kodeLokasi: "rak-a1",
          namaLokasi: "Duplikat Rak",
        }),
      }),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(dupLokRes.status).toBe(409);

    // Update Zona & Lokasi
    const patchZonaRes = await updateZona(
      authedRequest(
        `http://localhost/api/gudang/${gudangAId}/zona/${zonaA.id}`,
        managerToken,
        {
          method: "PATCH",
          body: JSON.stringify({ namaZona: "Zona Dingin Utama" }),
        }
      ),
      {
        params: Promise.resolve({
          id: String(gudangAId),
          zonaId: String(zonaA.id),
        }),
      }
    );
    expect(patchZonaRes.status).toBe(200);

    const patchLokRes = await updateLokasi(
      authedRequest(
        `http://localhost/api/gudang/${gudangAId}/lokasi/${lok2.id}`,
        managerToken,
        {
          method: "PATCH",
          body: JSON.stringify({ namaLokasi: "Bin Langsung Baru" }),
        }
      ),
      {
        params: Promise.resolve({
          id: String(gudangAId),
          lokasiId: String(lok2.id),
        }),
      }
    );
    expect(patchLokRes.status).toBe(200);

    // List Zona & Lokasi (manager has gudang:view + lokasi_gudang:manage; staff has stok:view for lokasi)
    const listZ = await listZona(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/zona`, managerToken),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(listZ.status).toBe(200);
    expect((await listZ.json()).items).toHaveLength(1);

    const listL = await listLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/lokasi`, staffToken),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(listL.status).toBe(200);
    expect((await listL.json()).items).toHaveLength(2);

    // Delete temporary zona & lokasi
    const tempLokRes = await createLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangBId}/lokasi`, managerToken, {
        method: "POST",
        body: JSON.stringify({ kodeLokasi: "TMP-1", namaLokasi: "Temp" }),
      }),
      { params: Promise.resolve({ id: String(gudangBId) }) }
    );
    const { item: tempLok } = await tempLokRes.json();
    const delLok = await deleteLokasi(
      authedRequest(
        `http://localhost/api/gudang/${gudangBId}/lokasi/${tempLok.id}`,
        managerToken,
        { method: "DELETE" }
      ),
      {
        params: Promise.resolve({
          id: String(gudangBId),
          lokasiId: String(tempLok.id),
        }),
      }
    );
    expect(delLok.status).toBe(200);

    const delZona = await deleteZona(
      authedRequest(
        `http://localhost/api/gudang/${gudangBId}/zona/${zonaB.id}`,
        managerToken,
        { method: "DELETE" }
      ),
      {
        params: Promise.resolve({
          id: String(gudangBId),
          zonaId: String(zonaB.id),
        }),
      }
    );
    expect(delZona.status).toBe(200);
  });

  it("accurately counts occupied slots only when sisa_stok > 0 and triggers amber/red soft warnings without blocking mutations", async () => {
    // Get Lokasi list in Gudang A (RAK-A1 and BIN-LANGSUNG)
    const listL = await listLokasi(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/lokasi`, adminToken),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    const { items: lokList } = await listL.json();
    const lok1 = lokList.find((l: { kodeLokasi: string }) => l.kodeLokasi === "RAK-A1");
    const lok2 = lokList.find((l: { kodeLokasi: string }) => l.kodeLokasi === "BIN-LANGSUNG");

    // Assign lok1 to barang1 and lok2 to barang2 while stock is STILL 0
    await updateStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang/${gudangAId}/${barang1Id}`,
        managerToken,
        { method: "PATCH", body: JSON.stringify({ lokasiId: lok1.id }) }
      ),
      {
        params: Promise.resolve({
          gudangId: String(gudangAId),
          barangId: String(barang1Id),
        }),
      }
    );
    await updateStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang/${gudangAId}/${barang2Id}`,
        managerToken,
        { method: "PATCH", body: JSON.stringify({ lokasiId: lok2.id }) }
      ),
      {
        params: Promise.resolve({
          gudangId: String(gudangAId),
          barangId: String(barang2Id),
        }),
      }
    );

    // Since sisa_stok == 0 for both, occupiedSlots MUST be 0
    const capZeroRes = await getKapasitas(
      authedRequest("http://localhost/api/gudang/kapasitas", adminToken)
    );
    expect(capZeroRes.status).toBe(200);
    const capZero = await capZeroRes.json();
    const gdgAZero = capZero.items.find((g: { id: number }) => g.id === gudangAId);
    expect(gdgAZero.occupiedSlots).toBe(0);
    expect(gdgAZero.unitUtilization.status).toBe("NORMAL");
    expect(gdgAZero.slotUtilization.status).toBe("NORMAL");

    // Add 85 units of barang1 (85% of 100 max -> AMBER; 1 of 2 slots -> 50% NORMAL)
    await recordStockMutation(getDb(), {
      barangId: barang1Id,
      gudangId: gudangAId,
      type: "MASUK",
      quantity: "85.00",
      note: "Masuk 85 unit",
      userId: adminUserId,
    });

    const capAmberRes = await getKapasitas(
      authedRequest("http://localhost/api/gudang/kapasitas", adminToken)
    );
    const capAmber = await capAmberRes.json();
    const gdgAAmber = capAmber.items.find((g: { id: number }) => g.id === gudangAId);
    expect(gdgAAmber.occupiedSlots).toBe(1);
    expect(gdgAAmber.unitUtilization.pct).toBe(85);
    expect(gdgAAmber.unitUtilization.status).toBe("AMBER");
    expect(gdgAAmber.slotUtilization.pct).toBe(50);
    expect(gdgAAmber.slotUtilization.status).toBe("NORMAL");
    expect(gdgAAmber.overallCapacityStatus).toBe("AMBER");

    // Add 30 units of barang2 (total 115 units -> 115% RED; 2 of 2 slots -> 100% RED)
    // Soft warning must NOT block the stock movement!
    const overCapMut = await recordStockMutation(getDb(), {
      barangId: barang2Id,
      gudangId: gudangAId,
      type: "MASUK",
      quantity: "30.00",
      note: "Masuk melebihi kapasitas soft",
      userId: adminUserId,
    });
    expect(overCapMut.mutasi.resultingBalance).toBe("30.00");

    const capRedRes = await getKapasitas(
      authedRequest("http://localhost/api/gudang/kapasitas", adminToken)
    );
    const capRed = await capRedRes.json();
    const gdgARed = capRed.items.find((g: { id: number }) => g.id === gudangAId);
    expect(gdgARed.occupiedSlots).toBe(2);
    expect(gdgARed.unitUtilization.pct).toBe(115);
    expect(gdgARed.unitUtilization.status).toBe("RED");
    expect(gdgARed.slotUtilization.pct).toBe(100);
    expect(gdgARed.slotUtilization.status).toBe("RED");
    expect(gdgARed.overallCapacityStatus).toBe("RED");

    // Change amber/red thresholds via Pengaturan -> Gudang (e.g. amber 90%, red 120%)
    const [defaultGdg] = await getDb()
      .select()
      .from(gudang)
      .limit(1);
    const setRes = await updateGudangSettingsRoute(
      authedRequest("http://localhost/api/pengaturan/gudang", adminToken, {
        method: "PATCH",
        body: JSON.stringify({
          defaultGudangId: defaultGdg!.id,
          capacityWarningAmberPct: 90,
          capacityWarningRedPct: 120,
          defaultTransferMode: "DUA_TAHAP",
        }),
      })
    );
    expect(setRes.status).toBe(200);

    // Now 115% units and 100% slots should both be AMBER (between 90% and 120%)
    const capAdjustedRes = await getKapasitas(
      authedRequest("http://localhost/api/gudang/kapasitas", adminToken)
    );
    const capAdjusted = await capAdjustedRes.json();
    const gdgAAdjusted = capAdjusted.items.find(
      (g: { id: number }) => g.id === gudangAId
    );
    expect(gdgAAdjusted.unitUtilization.status).toBe("AMBER");
    expect(gdgAAdjusted.slotUtilization.status).toBe("AMBER");

    // Unused createGudang import check
    expect(typeof createGudang).toBe("function");
  });

  it("allows Stok Opname creators/viewers to read GET /api/gudang/[id]/zona while blocking unrelated roles", async () => {
    const db = getDb();
    const [opnameCreatePerm] = await db
      .select({ id: permissions.id })
      .from(permissions)
      .where(eq(permissions.code, "stok_opname:create"))
      .limit(1);
    const [opnameRole] = await db
      .insert(roles)
      .values({
        name: "Opname Creator Only",
        slug: "opname_creator_zona_test",
        description: "Only stok_opname:create",
      })
      .returning();
    await db.insert(rolePermissions).values({
      roleId: opnameRole!.id,
      permissionId: opnameCreatePerm!.id,
    });
    const [opnameUser] = await db
      .insert(users)
      .values({
        username: "opname_zona_user",
        email: "opname_zona@example.com",
        passwordHash: "hashed",
        roleId: opnameRole!.id,
      })
      .returning();
    const opnameToken = createSessionToken(opnameUser!.id, 1);

    const allowedRes = await listZona(
      authedRequest(`http://localhost/api/gudang/${gudangAId}/zona`, opnameToken),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(allowedRes.status).toBe(200);

    const [berandaPerm] = await db
      .select({ id: permissions.id })
      .from(permissions)
      .where(eq(permissions.code, "beranda:view"))
      .limit(1);
    const [noAccessRole] = await db
      .insert(roles)
      .values({
        name: "Beranda Only Zona",
        slug: "beranda_only_zona_test",
        description: "Only beranda:view",
      })
      .returning();
    await db.insert(rolePermissions).values({
      roleId: noAccessRole!.id,
      permissionId: berandaPerm!.id,
    });
    const [noAccessUser] = await db
      .insert(users)
      .values({
        username: "beranda_zona_user",
        email: "beranda_zona@example.com",
        passwordHash: "hashed",
        roleId: noAccessRole!.id,
      })
      .returning();
    const noAccessToken = createSessionToken(noAccessUser!.id, 1);

    const deniedRes = await listZona(
      authedRequest(
        `http://localhost/api/gudang/${gudangAId}/zona`,
        noAccessToken
      ),
      { params: Promise.resolve({ id: String(gudangAId) }) }
    );
    expect(deniedRes.status).toBe(403);
  });
});
