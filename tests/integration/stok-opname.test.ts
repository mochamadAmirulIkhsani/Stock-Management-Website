import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  kategori,
  lokasiGudang,
  mutasiStok,
  satuan,
  stokGudang,
  users,
  zonaGudang,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { recordStockMutation } from "@/lib/mutasi-stok";
import {
  GET as listStokOpname,
  POST as createStokOpname,
} from "@/app/api/stok-opname/route";
import {
  GET as getStokOpnameDetail,
  PATCH as patchStokOpnameDraft,
} from "@/app/api/stok-opname/[id]/route";
import { POST as refreshStokOpname } from "@/app/api/stok-opname/[id]/refresh/route";
import { POST as finalizeStokOpname } from "@/app/api/stok-opname/[id]/finalize/route";
import { POST as cancelStokOpname } from "@/app/api/stok-opname/[id]/cancel/route";
import { POST as voidStokOpname } from "@/app/api/stok-opname/[id]/void/route";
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

describe("M2.7 Multi-Barang Stok Opname (OPN) Without Warehouse Freeze & Conflict Detection", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;
  let adminToken: string;
  let managerToken: string;
  let staffToken: string;
  let viewerToken: string;
  let adminUserId: number;
  let defaultGudangId: number;
  let secondGudangId: number;
  let zonaAId: number;
  let lokasiA1Id: number;
  let kategoriElektronikId: number;
  let kategoriAlatId: number;
  let barang1Id: number; // Elektronik, Zona A
  let barang2Id: number; // Elektronik, no Zona
  let barang3Id: number; // Alat, Zona A
  let archivedBarangId: number;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    prevDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
    // Disable OPN approval toggle for M2 direct-finalize tests (M4.1 approval flow is tested in m4-settings-approvals.test.ts)
    await testDb.pool.query(
      `UPDATE system_settings SET value = '{"requireAdjApproval":false,"requireOpnameApproval":false,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb WHERE key = 'inventaris'`
    );
    await closePool();

    const db = getDb();
    const roleIds = await getSystemRoleIds();
    const pw = "hashed-test-password";

    const [admin, manager, staff, viewer] = await db
      .insert(users)
      .values([
        {
          username: "admin_opn",
          email: "admin_opn@example.com",
          passwordHash: pw,
          roleId: roleIds.admin,
        },
        {
          username: "manager_opn",
          email: "manager_opn@example.com",
          passwordHash: pw,
          roleId: roleIds.warehouse_manager,
        },
        {
          username: "staff_opn",
          email: "staff_opn@example.com",
          passwordHash: pw,
          roleId: roleIds.warehouse_staff,
        },
        {
          username: "viewer_opn",
          email: "viewer_opn@example.com",
          passwordHash: pw,
          roleId: roleIds.viewer,
        },
      ])
      .returning();

    adminUserId = admin!.id;
    adminToken = createSessionToken(admin!.id, 1);
    managerToken = createSessionToken(manager!.id, 1);
    staffToken = createSessionToken(staff!.id, 1);
    viewerToken = createSessionToken(viewer!.id, 1);

    const [gdgUtama] = await db.select().from(gudang).limit(1);
    defaultGudangId = gdgUtama!.id;

    const [gdg2] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-TIMUR",
        namaGudang: "Gudang Timur",
        isDefault: false,
      })
      .returning();
    secondGudangId = gdg2!.id;

    const [zA] = await db
      .insert(zonaGudang)
      .values({
        gudangId: defaultGudangId,
        kodeZona: "Z-A",
        namaZona: "Zona A",
      })
      .returning();
    zonaAId = zA!.id;

    const [lA1] = await db
      .insert(lokasiGudang)
      .values({
        gudangId: defaultGudangId,
        zonaId: zonaAId,
        kodeLokasi: "RAK-A1",
        namaLokasi: "Rak A1",
      })
      .returning();
    lokasiA1Id = lA1!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [katE, katA] = await db
      .insert(kategori)
      .values([{ name: "Elektronik" }, { name: "Alat Tulis" }])
      .returning();
    kategoriElektronikId = katE!.id;
    kategoriAlatId = katA!.id;

    const [b1, b2, b3, bArch] = await db
      .insert(barang)
      .values([
        {
          kodeSku: "OPN-SKU-01",
          namaBarang: "Kabel LAN 10m",
          kategoriId: kategoriElektronikId,
          satuanId: pcs!.id,
        },
        {
          kodeSku: "OPN-SKU-02",
          namaBarang: "Adaptor 12V",
          kategoriId: kategoriElektronikId,
          satuanId: pcs!.id,
        },
        {
          kodeSku: "OPN-SKU-03",
          namaBarang: "Spidol Permanen",
          kategoriId: kategoriAlatId,
          satuanId: pcs!.id,
        },
        {
          kodeSku: "OPN-SKU-ARCH",
          namaBarang: "Barang Arsip",
          kategoriId: kategoriElektronikId,
          satuanId: pcs!.id,
          isArchived: true,
        },
      ])
      .returning();

    barang1Id = b1!.id;
    barang2Id = b2!.id;
    barang3Id = b3!.id;
    archivedBarangId = bArch!.id;

    // Seed initial stock in Gudang Utama & Gudang Timur
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "50",
      note: "Stok awal B1",
      userId: adminUserId,
    });
    await recordStockMutation(db, {
      barangId: barang2Id,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "30",
      note: "Stok awal B2",
      userId: adminUserId,
    });
    await recordStockMutation(db, {
      barangId: barang3Id,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "20",
      note: "Stok awal B3",
      userId: adminUserId,
    });
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: secondGudangId,
      type: "MASUK",
      quantity: "15",
      note: "Stok awal B1 Timur",
      userId: adminUserId,
    });

    // Assign B1 and B3 to Lokasi Rak A1 (inside Zona A) in Gudang Utama
    await db
      .update(stokGudang)
      .set({ lokasiId: lokasiA1Id })
      .where(
        and(
          eq(stokGudang.gudangId, defaultGudangId),
          eq(stokGudang.barangId, barang1Id)
        )
      );
    await db
      .update(stokGudang)
      .set({ lokasiId: lokasiA1Id })
      .where(
        and(
          eq(stokGudang.gudangId, defaultGudangId),
          eq(stokGudang.barangId, barang3Id)
        )
      );
  });

  afterAll(async () => {
    await closePool();
    if (prevDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDatabaseUrl;
    }
    await testDb.cleanup();
  });

  it("creates a DRAFT with immutable OPN Nomor Dokumen, scopes by Zona Gudang & Kategori, allows live Mutasi Stok without freeze, and saves draft counts", async () => {
    // Viewer (no stok_opname:create) is forbidden from creating
    const forbiddenRes = await createStokOpname(
      authedRequest("http://localhost/api/stok-opname", viewerToken, {
        method: "POST",
        body: JSON.stringify({ gudangId: defaultGudangId }),
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // Staff creates DRAFT scoped to Zona A + Kategori Elektronik -> only barang1Id matches (and archivedBarangId is excluded)
    const scopedRes = await createStokOpname(
      authedRequest("http://localhost/api/stok-opname", staffToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: defaultGudangId,
          zonaId: zonaAId,
          kategoriId: kategoriElektronikId,
          notes: "Opname Zona A Elektronik",
        }),
      })
    );
    expect(scopedRes.status).toBe(201);
    const scopedBody = await scopedRes.json();
    expect(scopedBody.item.documentNumber).toMatch(/^OPN-/);
    expect(scopedBody.item.status).toBe("DRAFT");
    expect(scopedBody.item.zonaId).toBe(zonaAId);
    expect(scopedBody.item.kategoriId).toBe(kategoriElektronikId);
    expect(scopedBody.item.items).toHaveLength(1);
    expect(scopedBody.item.items[0].barangId).toBe(barang1Id);
    expect(scopedBody.item.items[0].systemStokSnapshot).toBe("50.00");
    expect(scopedBody.item.items[0].snapshotLastMutasiId).toBeGreaterThan(0);

    // Warehouse is NOT frozen while DRAFT is open: normal MASUK mutation on barang3Id in same gudang succeeds
    const db = getDb();
    const liveMut = await recordStockMutation(db, {
      barangId: barang3Id,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "5",
      note: "Masuk saat opname draft terbuka",
      userId: adminUserId,
    });
    expect(liveMut.mutasi.resultingBalance).toBe("25.00");

    // List endpoint returns the created DRAFT
    const listRes = await listStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname?gudangId=${defaultGudangId}&status=DRAFT`,
        staffToken
      )
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.items.some((i: { id: number }) => i.id === scopedBody.item.id)).toBe(
      true
    );

    // Staff rejects negative countedStok
    const badPatchRes = await patchStokOpnameDraft(
      authedRequest(
        `http://localhost/api/stok-opname/${scopedBody.item.id}`,
        staffToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            items: [{ barangId: barang1Id, countedStok: "-1" }],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(scopedBody.item.id) }) }
    );
    expect(badPatchRes.status).toBe(400);

    // Staff saves valid countedStok and per-line note in DRAFT
    const patchRes = await patchStokOpnameDraft(
      authedRequest(
        `http://localhost/api/stok-opname/${scopedBody.item.id}`,
        staffToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            notes: "Catatan diperbarui",
            items: [
              {
                barangId: barang1Id,
                countedStok: "48",
                notes: "2 pcs rusak",
              },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(scopedBody.item.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    expect(patchBody.item.notes).toBe("Catatan diperbarui");
    expect(patchBody.item.items[0].countedStok).toBe("48.00");
    expect(patchBody.item.items[0].variance).toBe("-2.00");
    expect(patchBody.item.items[0].notes).toBe("2 pcs rusak");

    // GET detail confirms persisted values and that archived barang was not included
    const detailRes = await getStokOpnameDetail(
      authedRequest(
        `http://localhost/api/stok-opname/${scopedBody.item.id}`,
        staffToken
      ),
      { params: Promise.resolve({ id: String(scopedBody.item.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json();
    expect(detailBody.item.id).toBe(scopedBody.item.id);
    expect(
      detailBody.item.items.some(
        (i: { barangId: number }) => i.barangId === archivedBarangId
      )
    ).toBe(false);

    // Ensure no OPNAME mutasi_stok rows exist yet while DRAFT
    const opnameRows = await db
      .select()
      .from(mutasiStok)
      .where(eq(mutasiStok.documentId, scopedBody.item.id));
    expect(opnameRows).toHaveLength(0);

    // Cancel that DRAFT session -> DIBATALKAN with no ledger impact and no OPN number reuse
    const cancelRes = await cancelStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${scopedBody.item.id}/cancel`,
        staffToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(scopedBody.item.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelBody = await cancelRes.json();
    expect(cancelBody.item.status).toBe("DIBATALKAN");
  });

  it("enforces stok_opname:finalize RBAC, persists zero-variance lines without posting OPNAME rows, and syncs stok_gudang & barang.sisa_stok", async () => {
    const db = getDb();

    // Create full-warehouse DRAFT in Gudang Utama (covers B1=50, B2=30, B3=25)
    const createRes = await createStokOpname(
      authedRequest("http://localhost/api/stok-opname", staffToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: defaultGudangId,
          notes: "Opname Bulanan Gudang Utama",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.items).toHaveLength(3);

    // Staff enters counts: B1: 50 -> 53 (+3), B2: 30 -> 30 (0 variance!), B3: 25 -> 20 (-5)
    const patchRes = await patchStokOpnameDraft(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}`,
        staffToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            items: [
              { barangId: barang1Id, countedStok: "53", notes: "Lebih 3 pcs" },
              { barangId: barang2Id, countedStok: "30", notes: "Sesuai fisik" },
              { barangId: barang3Id, countedStok: "20", notes: "Kurang 5 pcs" },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchRes.status).toBe(200);

    // Staf Gudang (only stok_opname:create) receives 403 on /finalize
    const staffFinalizeRes = await finalizeStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}/finalize`,
        staffToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(staffFinalizeRes.status).toBe(403);

    // Manajer Gudang (stok_opname:finalize) finalizes cleanly
    const finRes = await finalizeStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}/finalize`,
        managerToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(finRes.status).toBe(200);
    const finBody = await finRes.json();
    expect(finBody.item.status).toBe("SELESAI");
    expect(finBody.postedMutationsCount).toBe(2);

    // All 3 lines are persisted on stok_opname_items, including zero-variance B2
    const itemB1 = finBody.item.items.find(
      (i: { barangId: number }) => i.barangId === barang1Id
    );
    const itemB2 = finBody.item.items.find(
      (i: { barangId: number }) => i.barangId === barang2Id
    );
    const itemB3 = finBody.item.items.find(
      (i: { barangId: number }) => i.barangId === barang3Id
    );
    expect(itemB1.variance).toBe("3.00");
    expect(itemB1.mutasiStokId).toBeGreaterThan(0);
    expect(itemB2.countedStok).toBe("30.00");
    expect(itemB2.variance).toBe("0.00");
    expect(itemB2.mutasiStokId).toBeNull();
    expect(itemB3.variance).toBe("-5.00");
    expect(itemB3.mutasiStokId).toBeGreaterThan(0);

    // Strictly 2 OPNAME rows posted in mutasi_stok with OPN document number
    const postedMutasi = await db
      .select()
      .from(mutasiStok)
      .where(
        and(
          eq(mutasiStok.documentType, "OPN"),
          eq(mutasiStok.documentId, created.id)
        )
      );
    expect(postedMutasi).toHaveLength(2);
    expect(postedMutasi.every((m) => m.type === "OPNAME")).toBe(true);
    expect(
      postedMutasi.every((m) => m.documentNumber === created.documentNumber)
    ).toBe(true);
    expect(postedMutasi.some((m) => m.barangId === barang2Id)).toBe(false);

    // Verify stok_gudang and global barang.sisa_stok sync (B1 has 53 in Utama + 15 in Timur = 68)
    const [b1Row] = await db
      .select()
      .from(barang)
      .where(eq(barang.id, barang1Id));
    expect(b1Row!.sisaStok).toBe("68.00");

    const [b3Row] = await db
      .select()
      .from(barang)
      .where(eq(barang.id, barang3Id));
    expect(b3Row!.sisaStok).toBe("20.00");
  });

  it("detects snapshot conflicts with HTTP 409 on finalization without mutating ledger, then allows /refresh + re-confirm + finalize", async () => {
    const db = getDb();

    // Create DRAFT for B1 (53) and B2 (30) in Gudang Utama
    const createRes = await createStokOpname(
      authedRequest("http://localhost/api/stok-opname", staffToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: defaultGudangId,
          barangIds: [barang1Id, barang2Id],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;

    // Staff counts B1=55, B2=29
    const patchRes = await patchStokOpnameDraft(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}`,
        staffToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            items: [
              { barangId: barang1Id, countedStok: "55" },
              { barangId: barang2Id, countedStok: "29" },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchRes.status).toBe(200);

    // Concurrent live mutation occurs on B1 in Gudang Utama (+4 -> 57) before finalization!
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: defaultGudangId,
      type: "MASUK",
      quantity: "4",
      note: "Penerimaan mendadak saat opname berjalan",
      userId: adminUserId,
    });

    // Finalize must reject with HTTP 409 listing B1 as conflict and leave ledger unchanged
    const conflictRes = await finalizeStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}/finalize`,
        managerToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(conflictRes.status).toBe(409);
    const conflictBody = await conflictRes.json();
    expect(conflictBody.conflicts).toHaveLength(1);
    expect(conflictBody.conflicts[0].barangId).toBe(barang1Id);
    expect(conflictBody.conflicts[0].snapshotSystemStok).toBe("53.00");
    expect(conflictBody.conflicts[0].latestSystemStok).toBe("57.00");

    // Verify zero OPNAME rows posted and B2 was NOT touched (atomic rollback)
    const afterConflictMut = await db
      .select()
      .from(mutasiStok)
      .where(
        and(
          eq(mutasiStok.documentType, "OPN"),
          eq(mutasiStok.documentId, created.id)
        )
      );
    expect(afterConflictMut).toHaveLength(0);

    // Call /refresh to update snapshot to latest (B1=57, B2=30)
    const refreshRes = await refreshStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}/refresh`,
        staffToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(refreshRes.status).toBe(200);
    const refreshBody = await refreshRes.json();
    expect(refreshBody.changedBarangIds).toEqual([barang1Id]);
    const refreshedB1 = refreshBody.item.items.find(
      (i: { barangId: number }) => i.barangId === barang1Id
    );
    expect(refreshedB1.systemStokSnapshot).toBe("57.00");

    // Operator re-confirms B1 physical count as 56 (-1) and keeps B2=29 (-1)
    const reconfirmRes = await patchStokOpnameDraft(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}`,
        staffToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            items: [{ barangId: barang1Id, countedStok: "56" }],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(reconfirmRes.status).toBe(200);

    // Finalize now succeeds cleanly!
    const finRes = await finalizeStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${created.id}/finalize`,
        managerToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(finRes.status).toBe(200);
    const finBody = await finRes.json();
    expect(finBody.item.status).toBe("SELESAI");
    expect(finBody.postedMutationsCount).toBe(2);
  });

  it("enforces mutasi_stok:void RBAC & voidNote, rejects atomic VOID when reversal would go negative, and reverses all OPNAME rows atomically when valid", async () => {
    const db = getDb();

    // Create and finalize an opname in Gudang Timur where B1 currently has 15.00
    // Count B1 as 25.00 (+10 OPNAME) and B2 (0.00) as 5.00 (+5 OPNAME)
    const createRes = await createStokOpname(
      authedRequest("http://localhost/api/stok-opname", adminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: secondGudangId,
          barangIds: [barang1Id, barang2Id],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const opnameId = (await createRes.json()).item.id;

    await patchStokOpnameDraft(
      authedRequest(
        `http://localhost/api/stok-opname/${opnameId}`,
        adminToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            items: [
              { barangId: barang1Id, countedStok: "25" },
              { barangId: barang2Id, countedStok: "5" },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(opnameId) }) }
    );

    const finRes = await finalizeStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${opnameId}/finalize`,
        adminToken,
        { method: "POST" }
      ),
      { params: Promise.resolve({ id: String(opnameId) }) }
    );
    expect(finRes.status).toBe(200);

    // Manajer Gudang does not have mutasi_stok:void -> 403
    const forbiddenVoidRes = await voidStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${opnameId}/void`,
        managerToken,
        {
          method: "POST",
          body: JSON.stringify({ voidNote: "Salah hitung" }),
        }
      ),
      { params: Promise.resolve({ id: String(opnameId) }) }
    );
    expect(forbiddenVoidRes.status).toBe(403);

    // Missing/empty voidNote -> 400
    const badNoteRes = await voidStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${opnameId}/void`,
        adminToken,
        {
          method: "POST",
          body: JSON.stringify({ voidNote: "   " }),
        }
      ),
      { params: Promise.resolve({ id: String(opnameId) }) }
    );
    expect(badNoteRes.status).toBe(400);

    // Issue KELUAR of 4 units on B2 in Gudang Timur (leaving 1.00 < 5.00 needed to reverse +5 OPNAME)
    await recordStockMutation(db, {
      barangId: barang2Id,
      gudangId: secondGudangId,
      type: "KELUAR",
      quantity: "4",
      note: "Keluar sebelum void",
      userId: adminUserId,
    });

    // VOID must fail atomically with 409 because B2 would become 1 - 5 = -4
    const negVoidRes = await voidStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${opnameId}/void`,
        adminToken,
        {
          method: "POST",
          body: JSON.stringify({ voidNote: "Coba void saat stok kurang" }),
        }
      ),
      { params: Promise.resolve({ id: String(opnameId) }) }
    );
    expect(negVoidRes.status).toBe(409);

    // Confirm B1 in Gudang Timur was NOT reversed (atomic rollback) and opname stays SELESAI
    const [b1TimurAfterFail] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, secondGudangId),
          eq(stokGudang.barangId, barang1Id)
        )
      );
    expect(b1TimurAfterFail!.sisaStok).toBe("25.00");

    // Replenish 4 units of B2 in Gudang Timur (back to 5.00), now VOID succeeds atomically!
    await recordStockMutation(db, {
      barangId: barang2Id,
      gudangId: secondGudangId,
      type: "MASUK",
      quantity: "4",
      note: "Kembalikan stok B2",
      userId: adminUserId,
    });

    const okVoidRes = await voidStokOpname(
      authedRequest(
        `http://localhost/api/stok-opname/${opnameId}/void`,
        adminToken,
        {
          method: "POST",
          body: JSON.stringify({ voidNote: "Salah gudang opname" }),
        }
      ),
      { params: Promise.resolve({ id: String(opnameId) }) }
    );
    expect(okVoidRes.status).toBe(200);
    const okVoidBody = await okVoidRes.json();
    expect(okVoidBody.item.status).toBe("VOID");
    expect(okVoidBody.item.voidNote).toBe("Salah gudang opname");
    expect(okVoidBody.voidMutationsCount).toBe(2);

    // Verify B1 Timur restored to 15.00 and B2 Timur restored to 0.00
    const [b1TimurFinal] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, secondGudangId),
          eq(stokGudang.barangId, barang1Id)
        )
      );
    const [b2TimurFinal] = await db
      .select()
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, secondGudangId),
          eq(stokGudang.barangId, barang2Id)
        )
      );
    expect(b1TimurFinal!.sisaStok).toBe("15.00");
    expect(b2TimurFinal!.sisaStok).toBe("0.00");
  });
});
