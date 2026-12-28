import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  auditLog,
  barang,
  gudang,
  kategori,
  lokasiGudang,
  satuan,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getGudangSettings } from "@/lib/gudang";
import { recordStockMutation } from "@/lib/mutasi-stok";
import { GET as listStokGudang } from "@/app/api/stok-gudang/route";
import { PATCH as updateStokGudang } from "@/app/api/stok-gudang/[gudangId]/[barangId]/route";
import {
  GET as getGudangSettingsRoute,
  PATCH as patchGudangSettingsRoute,
} from "@/app/api/pengaturan/gudang/route";
import {
  GET as listInventarisReasons,
  POST as createInventarisReason,
} from "@/app/api/pengaturan/inventaris/route";
import {
  DELETE as deleteInventarisReason,
  PATCH as updateInventarisReason,
} from "@/app/api/pengaturan/inventaris/[id]/route";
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

describe("M2.4 Ringkasan Sisa Stok, Pengaturan Gudang & Pengaturan Inventaris", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;
  let adminToken: string;
  let managerToken: string;
  let viewerToken: string;
  let adminUserId: number;
  let defaultGudangId: number;
  let secondGudangId: number;
  let lokDefaultId: number;
  let lokSecondId: number;
  let katElektronikId: number;
  let barangAId: number;
  let barangBId: number;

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
        username: "admin_stok",
        email: "admin_stok@example.com",
        passwordHash: pw,
        roleId: roleIds.super_admin,
      })
      .returning();
    adminUserId = admin!.id;
    adminToken = createSessionToken(admin!.id, 1);

    const [manager] = await db
      .insert(users)
      .values({
        username: "mgr_stok",
        email: "mgr_stok@example.com",
        passwordHash: pw,
        roleId: roleIds.warehouse_manager,
      })
      .returning();
    managerToken = createSessionToken(manager!.id, 1);

    const [viewer] = await db
      .insert(users)
      .values({
        username: "viewer_stok",
        email: "viewer_stok@example.com",
        passwordHash: pw,
        roleId: roleIds.viewer,
      })
      .returning();
    viewerToken = createSessionToken(viewer!.id, 1);

    const [gdgUtama] = await db.select().from(gudang).limit(1);
    defaultGudangId = gdgUtama!.id;

    const [gdgCabang] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-CBG",
        namaGudang: "Gudang Cabang",
      })
      .returning();
    secondGudangId = gdgCabang!.id;

    const [lok1] = await db
      .insert(lokasiGudang)
      .values({
        gudangId: defaultGudangId,
        kodeLokasi: "U-01",
        namaLokasi: "Rak Utama 01",
      })
      .returning();
    lokDefaultId = lok1!.id;

    const [lok2] = await db
      .insert(lokasiGudang)
      .values({
        gudangId: secondGudangId,
        kodeLokasi: "C-01",
        namaLokasi: "Rak Cabang 01",
      })
      .returning();
    lokSecondId = lok2!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [kat] = await db
      .insert(kategori)
      .values({ name: "Elektronik" })
      .returning();
    katElektronikId = kat!.id;

    const [bA] = await db
      .insert(barang)
      .values({
        kodeSku: "ELK-001",
        namaBarang: "Adaptor 12V",
        kategoriId: katElektronikId,
        satuanId: pcs!.id,
        stokMinimum: "10.00",
      })
      .returning();
    barangAId = bA!.id;

    const [bB] = await db
      .insert(barang)
      .values({
        kodeSku: "UMM-001",
        namaBarang: "Kabel Roll",
        satuanId: pcs!.id,
        stokMinimum: "2.00",
      })
      .returning();
    barangBId = bB!.id;

    // Seed stock: Adaptor 12V has 5 in Utama (global 5 <= 10 low stock), Kabel Roll has 20 in Utama and 3 in Cabang
    await recordStockMutation(db, {
      barangId: barangAId,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "5.00",
      note: "Init A",
      userId: adminUserId,
    });
    await recordStockMutation(db, {
      barangId: barangBId,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "20.00",
      note: "Init B Utama",
      userId: adminUserId,
    });
    await recordStockMutation(db, {
      barangId: barangBId,
      gudangId: secondGudangId,
      type: "MASUK",
      quantity: "3.00",
      note: "Init B Cabang",
      userId: adminUserId,
    });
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

  it("lists global & per-Gudang Sisa Stok with Kategori and low-stock filters, and updates lokasiId & per-Gudang stokMinimum", async () => {
    // Viewer with stok:view can read, cannot edit
    const viewGlobalRes = await listStokGudang(
      authedRequest("http://localhost/api/stok-gudang", viewerToken)
    );
    expect(viewGlobalRes.status).toBe(200);
    const globalBody = await viewGlobalRes.json();
    expect(globalBody.mode).toBe("global");
    expect(globalBody.items).toHaveLength(2);

    const viewerPatchDeny = await updateStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang/${secondGudangId}/${barangBId}`,
        viewerToken,
        { method: "PATCH", body: JSON.stringify({ stokMinimum: 5 }) }
      ),
      {
        params: Promise.resolve({
          gudangId: String(secondGudangId),
          barangId: String(barangBId),
        }),
      }
    );
    expect(viewerPatchDeny.status).toBe(403);

    // Cross-warehouse lokasiId rejected -> 400
    const crossLokasi = await updateStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang/${secondGudangId}/${barangBId}`,
        managerToken,
        { method: "PATCH", body: JSON.stringify({ lokasiId: lokDefaultId }) }
      ),
      {
        params: Promise.resolve({
          gudangId: String(secondGudangId),
          barangId: String(barangBId),
        }),
      }
    );
    expect(crossLokasi.status).toBe(400);

    // Manager assigns valid lokasiId and per-warehouse stokMinimum = 5 for Kabel Roll in Gudang Cabang (sisa 3 <= 5 -> warehouse low stock!)
    const validPatch = await updateStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang/${secondGudangId}/${barangBId}`,
        managerToken,
        {
          method: "PATCH",
          body: JSON.stringify({ lokasiId: lokSecondId, stokMinimum: 5 }),
        }
      ),
      {
        params: Promise.resolve({
          gudangId: String(secondGudangId),
          barangId: String(barangBId),
        }),
      }
    );
    expect(validPatch.status).toBe(200);
    const patched = await validPatch.json();
    expect(patched.item.lokasiId).toBe(lokSecondId);
    expect(patched.item.stokMinimum).toBe("5.00");

    // Per-Gudang view for Gudang Cabang with status=menipis returns Kabel Roll (3 <= 5)
    const perGdgLowRes = await listStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang?gudangId=${secondGudangId}&status=menipis`,
        viewerToken
      )
    );
    expect(perGdgLowRes.status).toBe(200);
    const perGdgLow = await perGdgLowRes.json();
    expect(perGdgLow.mode).toBe("per_gudang");
    expect(perGdgLow.items).toHaveLength(1);
    expect(perGdgLow.items[0].barangId).toBe(barangBId);
    expect(perGdgLow.items[0].isGudangLowStock).toBe(true);
    expect(perGdgLow.items[0].kodeLokasi).toBe("C-01");

    // Filter by Kategori
    const katRes = await listStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang?kategoriId=${katElektronikId}`,
        viewerToken
      )
    );
    expect(katRes.status).toBe(200);
    const katBody = await katRes.json();
    expect(katBody.items).toHaveLength(1);
    expect(katBody.items[0].kodeSku).toBe("ELK-001");
    expect(katBody.items[0].isGlobalLowStock).toBe(true);

    // Per-Gudang mode: unstocked warehouse (sisaStok = 0.00, stokMinimum = null)
    // must NOT raise a false isLowStock alert even when global stock is low
    const unstockedPerGdgRes = await listStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang?gudangId=${secondGudangId}`,
        viewerToken
      )
    );
    expect(unstockedPerGdgRes.status).toBe(200);
    const unstockedPerGdg = await unstockedPerGdgRes.json();
    const adaptorInCabang = unstockedPerGdg.items.find(
      (i: { barangId: number }) => i.barangId === barangAId
    );
    expect(adaptorInCabang).toMatchObject({
      sisaStok: "0.00",
      stokMinimum: null,
      isGudangLowStock: false,
      isGlobalLowStock: true,
      isLowStock: false,
    });

    // Whereas in defaultGudangId where sisaStok = 5.00 > 0 and global stock is low, isLowStock is true
    const stockedPerGdgRes = await listStokGudang(
      authedRequest(
        `http://localhost/api/stok-gudang?gudangId=${defaultGudangId}`,
        viewerToken
      )
    );
    expect(stockedPerGdgRes.status).toBe(200);
    const stockedPerGdg = await stockedPerGdgRes.json();
    const adaptorInUtama = stockedPerGdg.items.find(
      (i: { barangId: number }) => i.barangId === barangAId
    );
    expect(adaptorInUtama).toMatchObject({
      sisaStok: "5.00",
      stokMinimum: null,
      isGudangLowStock: false,
      isGlobalLowStock: true,
      isLowStock: true,
    });
  });

  it("manages Pengaturan -> Gudang with validation, default sync, and audit_log", async () => {
    // Non-admin viewer cannot view/manage pengaturan
    const viewerDeny = await getGudangSettingsRoute(
      authedRequest("http://localhost/api/pengaturan/gudang", viewerToken)
    );
    expect(viewerDeny.status).toBe(403);

    // Invalid threshold (amber > red) -> 400
    const badThreshold = await patchGudangSettingsRoute(
      authedRequest("http://localhost/api/pengaturan/gudang", adminToken, {
        method: "PATCH",
        body: JSON.stringify({
          defaultGudangId,
          capacityWarningAmberPct: 110,
          capacityWarningRedPct: 100,
          defaultTransferMode: "DUA_TAHAP",
        }),
      })
    );
    expect(badThreshold.status).toBe(400);

    // Valid update: reassign default to secondGudangId and switch transfer mode to TERIMA_LANGSUNG
    const okPatch = await patchGudangSettingsRoute(
      authedRequest("http://localhost/api/pengaturan/gudang", adminToken, {
        method: "PATCH",
        body: JSON.stringify({
          defaultGudangId: secondGudangId,
          capacityWarningAmberPct: 75,
          capacityWarningRedPct: 95,
          defaultTransferMode: "TERIMA_LANGSUNG",
        }),
      })
    );
    expect(okPatch.status).toBe(200);
    const saved = await okPatch.json();
    expect(saved.defaultGudangId).toBe(secondGudangId);
    expect(saved.capacityWarningAmberPct).toBe(75);
    expect(saved.capacityWarningRedPct).toBe(95);
    expect(saved.defaultTransferMode).toBe("TERIMA_LANGSUNG");

    // Exported helper getGudangSettings() reflects the persisted values
    const fromHelper = await getGudangSettings();
    expect(fromHelper).toEqual(saved);

    // Audit log recorded
    const logs = await getDb()
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "SETTINGS_UPDATE"))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(logs[0]?.details).toContain("Pengaturan Gudang");
    expect(logs[0]?.details).toContain("TERIMA_LANGSUNG");
  });

  it("manages Pengaturan -> Inventaris adjustment reasons, locking the 6 built-in reasons and auditing custom CRUD", async () => {
    const listRes = await listInventarisReasons(
      authedRequest("http://localhost/api/pengaturan/inventaris", adminToken)
    );
    expect(listRes.status).toBe(200);
    const { items: initialReasons } = await listRes.json();
    const systemReasons = initialReasons.filter(
      (r: { isSystem: boolean }) => r.isSystem
    );
    expect(systemReasons).toHaveLength(6);

    // Attempting to deactivate or rename a built-in system reason -> 409
    const builtInId = systemReasons[0].id;
    const patchBuiltIn = await updateInventarisReason(
      authedRequest(
        `http://localhost/api/pengaturan/inventaris/${builtInId}`,
        adminToken,
        { method: "PATCH", body: JSON.stringify({ isActive: false }) }
      ),
      { params: Promise.resolve({ id: String(builtInId) }) }
    );
    expect(patchBuiltIn.status).toBe(409);

    // Attempting to delete a built-in system reason -> 409
    const delBuiltIn = await deleteInventarisReason(
      authedRequest(
        `http://localhost/api/pengaturan/inventaris/${builtInId}`,
        adminToken,
        { method: "DELETE" }
      ),
      { params: Promise.resolve({ id: String(builtInId) }) }
    );
    expect(delBuiltIn.status).toBe(409);

    // Add custom reason
    const createRes = await createInventarisReason(
      authedRequest("http://localhost/api/pengaturan/inventaris", adminToken, {
        method: "POST",
        body: JSON.stringify({
          name: "Sampel Promosi",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { item: custom } = await createRes.json();
    expect(custom.isSystem).toBe(false);
    expect(custom.isActive).toBe(true);
    expect(custom.code).toBe("SAMPEL_PROMOSI");

    // Rename & deactivate custom reason
    const patchCustom = await updateInventarisReason(
      authedRequest(
        `http://localhost/api/pengaturan/inventaris/${custom.id}`,
        adminToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: "Sampel Pemasaran",
            isActive: false,
          }),
        }
      ),
      { params: Promise.resolve({ id: String(custom.id) }) }
    );
    expect(patchCustom.status).toBe(200);
    const updatedCustom = (await patchCustom.json()).item;
    expect(updatedCustom.name).toBe("Sampel Pemasaran");
    expect(updatedCustom.isActive).toBe(false);

    // Delete custom reason
    const delCustom = await deleteInventarisReason(
      authedRequest(
        `http://localhost/api/pengaturan/inventaris/${custom.id}`,
        adminToken,
        { method: "DELETE" }
      ),
      { params: Promise.resolve({ id: String(custom.id) }) }
    );
    expect(delCustom.status).toBe(200);

    // Audit log recorded Inventaris changes
    const logs = await getDb()
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "SETTINGS_UPDATE"))
      .orderBy(desc(auditLog.id))
      .limit(3);
    expect(logs.some((l) => l.details?.includes("Pengaturan Inventaris"))).toBe(
      true
    );
  });
});
