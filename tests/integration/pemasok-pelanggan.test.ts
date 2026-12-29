import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { storeSettings, users } from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import {
  GET as getPemasokList,
  POST as createPemasok,
} from "@/app/api/pemasok/route";
import {
  DELETE as deletePemasok,
  GET as getPemasokDetail,
  PATCH as updatePemasok,
} from "@/app/api/pemasok/[id]/route";
import { GET as lookupPemasok } from "@/app/api/lookups/pemasok/route";
import {
  GET as getPelangganList,
  POST as createPelanggan,
} from "@/app/api/pelanggan/route";
import {
  DELETE as deletePelanggan,
  GET as getPelangganDetail,
  PATCH as updatePelanggan,
} from "@/app/api/pelanggan/[id]/route";
import { GET as lookupPelanggan } from "@/app/api/lookups/pelanggan/route";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function makeRequest(
  path: string,
  options: { method?: string; cookie?: string; body?: unknown } = {}
): Request {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost:3000${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe("Master Pemasok & Pelanggan (M2.3)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let purchasingCookie: string;
  let staffCookie: string;
  let viewerCookie: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-pemasok-pelanggan-secret";
    await runMigrations(testDb.connectionString);
    // Verify migration is idempotent on re-run
    await runMigrations(testDb.connectionString);

    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Uji Master Counterparty",
      setupCompletedAt: new Date(),
    });

    const [admin, purchasing, staff, viewer] = await db
      .insert(users)
      .values([
        {
          username: "admin_m23",
          email: "admin-m23@test.id",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "purchasing_m23",
          email: "purchasing-m23@test.id",
          passwordHash: hashPassword("PurchSandi123!"),
          roleId: roleIds.purchasing_staff,
          isActive: true,
        },
        {
          username: "staff_m23",
          email: "staff-m23@test.id",
          passwordHash: hashPassword("StaffSandi123!"),
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "viewer_m23",
          email: "viewer-m23@test.id",
          passwordHash: hashPassword("ViewerSandi123!"),
          roleId: roleIds.viewer,
          isActive: true,
        },
      ])
      .returning();

    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(admin.id, admin.sessionVersion)}`;
    purchasingCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(purchasing.id, purchasing.sessionVersion)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staff.id, staff.sessionVersion)}`;
    viewerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(viewer.id, viewer.sessionVersion)}`;
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  describe("Pemasok API (/api/pemasok, /api/pemasok/[id], /api/lookups/pemasok)", () => {
    it("auto-generates sequential SUP codes when kodePemasok is omitted and accepts custom unique codes", async () => {
      // 1. Auto-generated SUP-0001
      const createRes1 = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: purchasingCookie,
          body: {
            namaPemasok: "PT Sumber Makmur",
            contactPerson: "Budi Santoso",
            phone: "081234567890",
            email: "budi@sumbermakmur.co.id",
            address: "Jl. Industri No. 12, Jakarta",
            npwp: "01.234.567.8-901.000",
            paymentTermsDays: 30,
            notes: "Pemasok utama bahan baku",
          },
        })
      );
      expect(createRes1.status).toBe(201);
      const body1 = await createRes1.json();
      expect(body1.item.kodePemasok).toBe("SUP-0001");
      expect(body1.item.namaPemasok).toBe("PT Sumber Makmur");
      expect(body1.item.paymentTermsDays).toBe(30);
      expect(body1.item.isArchived).toBe(false);

      // 2. Auto-generated SUP-0002 when kodePemasok is empty string
      const createRes2 = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePemasok: "   ",
            namaPemasok: "CV Berkah Jaya",
            paymentTermsDays: 0,
          },
        })
      );
      expect(createRes2.status).toBe(201);
      const body2 = await createRes2.json();
      expect(body2.item.kodePemasok).toBe("SUP-0002");
      expect(body2.item.paymentTermsDays).toBe(0);

      // 3. Custom manual kodePemasok succeeds
      const createRes3 = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePemasok: "PMK-KHUSUS",
            namaPemasok: "UD Khusus Sentosa",
          },
        })
      );
      expect(createRes3.status).toBe(201);
      const body3 = await createRes3.json();
      expect(body3.item.kodePemasok).toBe("PMK-KHUSUS");

      // 4. Case-insensitive collision returns 409
      const dupRes = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePemasok: "pmk-khusus",
            namaPemasok: "Duplikat Pemasok",
          },
        })
      );
      expect(dupRes.status).toBe(409);
    });

    it("rejects negative paymentTermsDays with HTTP 400", async () => {
      const negRes = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: adminCookie,
          body: {
            namaPemasok: "PT Termin Negatif",
            paymentTermsDays: -7,
          },
        })
      );
      expect(negRes.status).toBe(400);
    });

    it("supports search, archive/unarchive filtering, lookup exclusion, edit, and safe hard-delete", async () => {
      const createRes = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePemasok: "PMK-ARSIP",
            namaPemasok: "PT Arsip Uji",
            contactPerson: "Siti Rahma",
          },
        })
      );
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()).item;

      // Appears in active lookup
      const lookupBefore = await lookupPemasok(
        makeRequest("/api/lookups/pemasok?q=Arsip", { cookie: purchasingCookie })
      );
      expect(lookupBefore.status).toBe(200);
      const lookupBeforeBody = await lookupBefore.json();
      expect(lookupBeforeBody.items.some((i: { id: number }) => i.id === created.id)).toBe(true);

      // Edit & archive
      const patchRes = await updatePemasok(
        makeRequest(`/api/pemasok/${created.id}`, {
          method: "PATCH",
          cookie: adminCookie,
          body: { namaPemasok: "PT Arsip Uji Diedit", isArchived: true },
        }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()).item;
      expect(patched.isArchived).toBe(true);
      expect(patched.namaPemasok).toBe("PT Arsip Uji Diedit");

      // Hidden from active lookup
      const lookupAfter = await lookupPemasok(
        makeRequest("/api/lookups/pemasok?q=Arsip", { cookie: purchasingCookie })
      );
      expect(lookupAfter.status).toBe(200);
      const lookupAfterBody = await lookupAfter.json();
      expect(lookupAfterBody.items.some((i: { id: number }) => i.id === created.id)).toBe(false);

      // Visible when filtering archived=true, hidden when archived=false
      const listArchived = await getPemasokList(
        makeRequest("/api/pemasok?archived=true&q=Arsip", { cookie: adminCookie })
      );
      expect(listArchived.status).toBe(200);
      const archivedBody = await listArchived.json();
      expect(archivedBody.items.some((i: { id: number }) => i.id === created.id)).toBe(true);

      const listActive = await getPemasokList(
        makeRequest("/api/pemasok?archived=false&q=Arsip", { cookie: adminCookie })
      );
      const activeBody = await listActive.json();
      expect(activeBody.items.some((i: { id: number }) => i.id === created.id)).toBe(false);

      // Detail GET works
      const detailRes = await getPemasokDetail(
        makeRequest(`/api/pemasok/${created.id}`, { cookie: adminCookie }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(detailRes.status).toBe(200);

      // Hard-delete unreferenced pemasok succeeds
      const delRes = await deletePemasok(
        makeRequest(`/api/pemasok/${created.id}`, {
          method: "DELETE",
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(delRes.status).toBe(200);
      const delBody = await delRes.json();
      expect(delBody.ok).toBe(true);

      // Confirm gone (404)
      const afterDel = await getPemasokDetail(
        makeRequest(`/api/pemasok/${created.id}`, { cookie: adminCookie }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(afterDel.status).toBe(404);
    });

    it("enforces RBAC permissions for pemasok:view/create/edit/delete (HTTP 403 for unauthorized)", async () => {
      // Staf Gudang & Pemantau lack pemasok:* permissions
      const listDenied = await getPemasokList(
        makeRequest("/api/pemasok", { cookie: staffCookie })
      );
      expect(listDenied.status).toBe(403);

      const createDenied = await createPemasok(
        makeRequest("/api/pemasok", {
          method: "POST",
          cookie: viewerCookie,
          body: { namaPemasok: "Ditolak" },
        })
      );
      expect(createDenied.status).toBe(403);

      const patchDenied = await updatePemasok(
        makeRequest("/api/pemasok/1", {
          method: "PATCH",
          cookie: staffCookie,
          body: { namaPemasok: "Ditolak" },
        }),
        { params: Promise.resolve({ id: "1" }) }
      );
      expect(patchDenied.status).toBe(403);

      const deleteDenied = await deletePemasok(
        makeRequest("/api/pemasok/1", {
          method: "DELETE",
          cookie: viewerCookie,
        }),
        { params: Promise.resolve({ id: "1" }) }
      );
      expect(deleteDenied.status).toBe(403);
    });
  });

  describe("Pelanggan API (/api/pelanggan, /api/pelanggan/[id], /api/lookups/pelanggan)", () => {
    it("auto-generates sequential CUS codes when kodePelanggan is omitted and accepts custom unique codes", async () => {
      const res1 = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: adminCookie,
          body: {
            namaPelanggan: "Toko Sinar Terang",
            tipePelanggan: "RETAIL",
            contactPerson: "Andi Wijaya",
            phone: "08199887766",
            email: "andi@sinarterang.id",
            address: "Jl. Sudirman No. 5, Bandung",
            npwp: "02.345.678.9-012.000",
            notes: "Pelanggan ritel aktif",
          },
        })
      );
      expect(res1.status).toBe(201);
      const body1 = await res1.json();
      expect(body1.item.kodePelanggan).toBe("CUS-0001");
      expect(body1.item.tipePelanggan).toBe("RETAIL");
      expect(body1.item.isArchived).toBe(false);

      const res2 = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePelanggan: "",
            namaPelanggan: "CV Grosir Nusantara",
            tipePelanggan: "GROSIR",
          },
        })
      );
      expect(res2.status).toBe(201);
      const body2 = await res2.json();
      expect(body2.item.kodePelanggan).toBe("CUS-0002");
      expect(body2.item.tipePelanggan).toBe("GROSIR");

      // Null tipePelanggan is allowed
      const res3 = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePelanggan: "PLG-KHUSUS",
            namaPelanggan: "Pelanggan Umum",
            tipePelanggan: null,
          },
        })
      );
      expect(res3.status).toBe(201);
      const body3 = await res3.json();
      expect(body3.item.kodePelanggan).toBe("PLG-KHUSUS");
      expect(body3.item.tipePelanggan).toBeNull();

      // Case-insensitive collision returns 409
      const dupRes = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePelanggan: "plg-khusus",
            namaPelanggan: "Duplikat Pelanggan",
          },
        })
      );
      expect(dupRes.status).toBe(409);
    });

    it("validates tipePelanggan against RETAIL, GROSIR, DISTRIBUTOR, LAINNYA (or null) and rejects invalid values with 400", async () => {
      const invalidRes = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: adminCookie,
          body: {
            namaPelanggan: "Pelanggan Tipe Salah",
            tipePelanggan: "VIP_UNKNOWN",
          },
        })
      );
      expect(invalidRes.status).toBe(400);

      for (const validType of ["DISTRIBUTOR", "LAINNYA"] as const) {
        const okRes = await createPelanggan(
          makeRequest("/api/pelanggan", {
            method: "POST",
            cookie: adminCookie,
            body: {
              namaPelanggan: `Pelanggan ${validType}`,
              tipePelanggan: validType,
            },
          })
        );
        expect(okRes.status).toBe(201);
        const body = await okRes.json();
        expect(body.item.tipePelanggan).toBe(validType);
      }
    });

    it("supports filtering by tipePelanggan and archived status, lookup exclusion, edit, and safe hard-delete", async () => {
      const createRes = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: adminCookie,
          body: {
            kodePelanggan: "PLG-ARSIP",
            namaPelanggan: "PT Pelanggan Arsip",
            tipePelanggan: "DISTRIBUTOR",
          },
        })
      );
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()).item;

      // Filter by tipePelanggan=DISTRIBUTOR finds it
      const filterDist = await getPelangganList(
        makeRequest("/api/pelanggan?tipePelanggan=DISTRIBUTOR&q=Arsip", {
          cookie: adminCookie,
        })
      );
      expect(filterDist.status).toBe(200);
      expect((await filterDist.json()).items.some((i: { id: number }) => i.id === created.id)).toBe(true);

      // Filter by tipePelanggan=RETAIL excludes it
      const filterRetail = await getPelangganList(
        makeRequest("/api/pelanggan?tipePelanggan=RETAIL&q=Arsip", {
          cookie: adminCookie,
        })
      );
      expect(filterRetail.status).toBe(200);
      expect((await filterRetail.json()).items.some((i: { id: number }) => i.id === created.id)).toBe(false);

      // Appears in active lookup
      const lookupBefore = await lookupPelanggan(
        makeRequest("/api/lookups/pelanggan?q=Arsip", { cookie: adminCookie })
      );
      expect(lookupBefore.status).toBe(200);
      expect((await lookupBefore.json()).items.some((i: { id: number }) => i.id === created.id)).toBe(true);

      // Archive via PATCH
      const patchRes = await updatePelanggan(
        makeRequest(`/api/pelanggan/${created.id}`, {
          method: "PATCH",
          cookie: adminCookie,
          body: { isArchived: true, namaPelanggan: "PT Pelanggan Arsip Baru" },
        }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(patchRes.status).toBe(200);
      expect((await patchRes.json()).item.isArchived).toBe(true);

      // Excluded from active lookup
      const lookupAfter = await lookupPelanggan(
        makeRequest("/api/lookups/pelanggan?q=Arsip", { cookie: adminCookie })
      );
      expect(lookupAfter.status).toBe(200);
      expect((await lookupAfter.json()).items.some((i: { id: number }) => i.id === created.id)).toBe(false);

      // Visible when filtering archived=true
      const listArchived = await getPelangganList(
        makeRequest("/api/pelanggan?archived=true&q=Arsip", {
          cookie: adminCookie,
        })
      );
      expect(listArchived.status).toBe(200);
      expect((await listArchived.json()).items.some((i: { id: number }) => i.id === created.id)).toBe(true);

      // Detail GET
      const detailRes = await getPelangganDetail(
        makeRequest(`/api/pelanggan/${created.id}`, { cookie: adminCookie }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(detailRes.status).toBe(200);

      // Hard-delete unreferenced pelanggan succeeds
      const delRes = await deletePelanggan(
        makeRequest(`/api/pelanggan/${created.id}`, {
          method: "DELETE",
          cookie: adminCookie,
        }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(delRes.status).toBe(200);
      expect((await delRes.json()).ok).toBe(true);

      const afterDel = await getPelangganDetail(
        makeRequest(`/api/pelanggan/${created.id}`, { cookie: adminCookie }),
        { params: Promise.resolve({ id: String(created.id) }) }
      );
      expect(afterDel.status).toBe(404);
    });

    it("enforces RBAC permissions for pelanggan:view/create/edit/delete (HTTP 403 for unauthorized)", async () => {
      // Staf Pembelian & Staf Gudang lack pelanggan:* permissions
      const listDenied = await getPelangganList(
        makeRequest("/api/pelanggan", { cookie: purchasingCookie })
      );
      expect(listDenied.status).toBe(403);

      const createDenied = await createPelanggan(
        makeRequest("/api/pelanggan", {
          method: "POST",
          cookie: staffCookie,
          body: { namaPelanggan: "Ditolak" },
        })
      );
      expect(createDenied.status).toBe(403);

      const patchDenied = await updatePelanggan(
        makeRequest("/api/pelanggan/1", {
          method: "PATCH",
          cookie: purchasingCookie,
          body: { namaPelanggan: "Ditolak" },
        }),
        { params: Promise.resolve({ id: "1" }) }
      );
      expect(patchDenied.status).toBe(403);

      const deleteDenied = await deletePelanggan(
        makeRequest("/api/pelanggan/1", {
          method: "DELETE",
          cookie: viewerCookie,
        }),
        { params: Promise.resolve({ id: "1" }) }
      );
      expect(deleteDenied.status).toBe(403);
    });
  });
});
