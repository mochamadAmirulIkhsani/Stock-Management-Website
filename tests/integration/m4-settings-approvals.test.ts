import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  adjustmentReasons,
  auditLog,
  barang,
  gudang,
  mutasiStok,
  pelanggan,
  persetujuanHistory,
  persetujuanRequests,
  satuan,
  stokGudang,
  storeSettings,
  systemSettings,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { recordStockMutation } from "@/lib/mutasi-stok";
import {
  GET as getPembelianSettingsRoute,
  PUT as putPembelianSettingsRoute,
} from "@/app/api/pengaturan/pembelian/route";
import {
  GET as getInventarisSettingsRoute,
  PUT as putInventarisSettingsRoute,
} from "@/app/api/pengaturan/inventaris/route";
import { GET as listPersetujuanRoute } from "@/app/api/persetujuan/route";
import { GET as getPersetujuanDetailRoute } from "@/app/api/persetujuan/[id]/route";
import { POST as approvePersetujuanRoute } from "@/app/api/persetujuan/[id]/approve/route";
import { POST as rejectPersetujuanRoute } from "@/app/api/persetujuan/[id]/reject/route";
import { POST as withdrawPersetujuanRoute } from "@/app/api/persetujuan/[id]/withdraw/route";
import { POST as createAdjRoute } from "@/app/api/penyesuaian-stok/route";
import { PATCH as patchAdjRoute } from "@/app/api/penyesuaian-stok/[id]/route";
import { POST as submitAdjRoute } from "@/app/api/penyesuaian-stok/[id]/submit/route";
import { POST as withdrawAdjRoute } from "@/app/api/penyesuaian-stok/[id]/withdraw/route";
import { POST as cancelAdjRoute } from "@/app/api/penyesuaian-stok/[id]/cancel/route";
import { POST as createOpnRoute } from "@/app/api/stok-opname/route";
import { PATCH as patchOpnRoute } from "@/app/api/stok-opname/[id]/route";
import { POST as submitOpnRoute } from "@/app/api/stok-opname/[id]/submit/route";
import { POST as createTrfRoute } from "@/app/api/transfer-stok/route";
import { POST as submitTrfRoute } from "@/app/api/transfer-stok/[id]/submit/route";
import { POST as receiveTrfRoute } from "@/app/api/transfer-stok/[id]/receive/route";
import { POST as createOutRoute } from "@/app/api/barang-keluar/route";
import { POST as postOutRoute } from "@/app/api/barang-keluar/[id]/post/route";
import {
  startTestDatabase,
  type TestDatabase,
} from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function authedReq(url: string, token: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Request(url, { ...init, headers });
}

describe("M4.1 Purchasing Settings, Inventory Approval Toggles, & Approval Engine (#59)", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;

  let superAdminId: number;
  let adminId: number;
  let managerId: number;
  let staffId: number;
  let purchasingId: number;
  let viewerId: number;

  let superAdminToken: string;
  let adminToken: string;
  let managerToken: string;
  let staffToken: string;
  let purchasingToken: string;
  let viewerToken: string;

  let gudangUtamaId: number;
  let gudangCabangId: number;
  let barangId: number;
  let reasonId: number;
  let pelangganId: number;

  beforeAll(async () => {
    prevDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-m4-approvals";
    await runMigrations(testDb.connectionString);
    // Verify migration is idempotent when run a second time
    await runMigrations(testDb.connectionString);
    await closePool();
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
    if (prevDatabaseUrl !== undefined) {
      process.env.DATABASE_URL = prevDatabaseUrl;
    } else {
      delete process.env.DATABASE_URL;
    }
  });

  beforeEach(async () => {
    await testDb.pool.query(`
      TRUNCATE TABLE
        persetujuan_history,
        persetujuan_requests,
        audit_log,
        barang_keluar_items,
        barang_keluar,
        penyesuaian_stok_items,
        penyesuaian_stok,
        stok_opname_items,
        stok_opname,
        transfer_stok_items,
        transfer_stok,
        mutasi_stok,
        stok_gudang,
        lokasi_gudang,
        zona_gudang,
        gudang,
        pelanggan,
        barang,
        kategori,
        satuan,
        document_numbering_counters,
        store_settings,
        users
      RESTART IDENTITY CASCADE
    `);

    // Reset pembelian & inventaris system_settings to canonical seeded defaults
    await testDb.pool.query(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES
        ('pembelian', '{"defaultPpnPercent":11,"defaultPaymentTermsDays":30,"requirePrApproval":true,"requirePoApproval":true,"poApprovalThresholdIdr":0,"overduePoGraceDays":0}'::jsonb, now()),
        ('inventaris', '{"requireAdjApproval":true,"requireOpnameApproval":true,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    `);

    const db = getDb();
    const roleIds = await getSystemRoleIds();
    const pw = "hashed-test-pw";

    await db.insert(storeSettings).values({
      businessName: "Toko M4.1 Test",
      setupCompletedAt: new Date(),
    });

    const [superAdmin, admin, manager, staff, purchasing, viewer] = await db
      .insert(users)
      .values([
        {
          username: "super_m4",
          email: "super@m4.id",
          passwordHash: pw,
          roleId: roleIds.super_admin,
          isActive: true,
        },
        {
          username: "admin_m4",
          email: "admin@m4.id",
          passwordHash: pw,
          roleId: roleIds.admin,
          isActive: true,
        },
        {
          username: "manager_m4",
          email: "manager@m4.id",
          passwordHash: pw,
          roleId: roleIds.warehouse_manager,
          isActive: true,
        },
        {
          username: "staff_m4",
          email: "staff@m4.id",
          passwordHash: pw,
          roleId: roleIds.warehouse_staff,
          isActive: true,
        },
        {
          username: "purchasing_m4",
          email: "purchasing@m4.id",
          passwordHash: pw,
          roleId: roleIds.purchasing_staff,
          isActive: true,
        },
        {
          username: "viewer_m4",
          email: "viewer@m4.id",
          passwordHash: pw,
          roleId: roleIds.viewer,
          isActive: true,
        },
      ])
      .returning();

    superAdminId = superAdmin!.id;
    adminId = admin!.id;
    managerId = manager!.id;
    staffId = staff!.id;
    purchasingId = purchasing!.id;
    viewerId = viewer!.id;

    superAdminToken = createSessionToken(superAdminId, 1);
    adminToken = createSessionToken(adminId, 1);
    managerToken = createSessionToken(managerId, 1);
    staffToken = createSessionToken(staffId, 1);
    purchasingToken = createSessionToken(purchasingId, 1);
    viewerToken = createSessionToken(viewerId, 1);

    const [gdg1, gdg2] = await db
      .insert(gudang)
      .values([
        { kodeGudang: "GDG-01", namaGudang: "Gudang Utama", isDefault: true },
        { kodeGudang: "GDG-02", namaGudang: "Gudang Cabang", isDefault: false },
      ])
      .returning();
    gudangUtamaId = gdg1!.id;
    gudangCabangId = gdg2!.id;

    const [sat] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [brg] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-M4-001",
        namaBarang: "Komponen M4",
        satuanId: sat!.id,
      })
      .returning();
    barangId = brg!.id;

    const [pel] = await db
      .insert(pelanggan)
      .values({
        kodePelanggan: "PLG-01",
        namaPelanggan: "PT Pelanggan M4",
      })
      .returning();
    pelangganId = pel!.id;

    const [reason] = await db.select().from(adjustmentReasons).limit(1);
    reasonId = reason!.id;

    // Seed 50 units at Rp 100.000/unit in Gudang Utama
    await recordStockMutation(db, {
      gudangId: gudangUtamaId,
      barangId,
      type: "MASUK",
      quantity: "50.00",
      unitCost: "100000.0000",
      note: "Stok awal M4.1",
      userId: superAdminId,
    });
  });

  it("seeds default pembelian & inventaris settings, validates Zod, enforces RBAC, and logs audit diff", async () => {
    // Default GET pembelian
    const getPembelianRes = await getPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken)
    );
    expect(getPembelianRes.status).toBe(200);
    const pemb = await getPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken)
    ).then((r) => r.json());
    expect(pemb).toEqual({
      defaultPpnPercent: 11,
      defaultPaymentTermsDays: 30,
      requirePrApproval: true,
      requirePoApproval: true,
      poApprovalThresholdIdr: 0,
      overduePoGraceDays: 0,
    });

    // Non-pengaturan role blocked (403)
    const forbiddenRes = await getPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", staffToken)
    );
    expect(forbiddenRes.status).toBe(403);

    // Invalid payload (400)
    const badRes = await putPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          defaultPpnPercent: 150,
          defaultPaymentTermsDays: 30,
          requirePrApproval: true,
          requirePoApproval: true,
          poApprovalThresholdIdr: 0,
          overduePoGraceDays: 0,
        }),
      })
    );
    expect(badRes.status).toBe(400);

    // Valid PUT pembelian + audit log
    const updatePembRes = await putPembelianSettingsRoute(
      authedReq("http://localhost/api/pengaturan/pembelian", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          defaultPpnPercent: 12,
          defaultPaymentTermsDays: 45,
          requirePrApproval: false,
          requirePoApproval: true,
          poApprovalThresholdIdr: 5000000,
          overduePoGraceDays: 3,
        }),
      })
    );
    expect(updatePembRes.status).toBe(200);
    const savedPemb = await updatePembRes.json();
    expect(savedPemb.defaultPpnPercent).toBe(12);
    expect(savedPemb.poApprovalThresholdIdr).toBe(5000000);

    // GET & PUT inventaris approval settings
    const getInvRes = await getInventarisSettingsRoute(
      authedReq("http://localhost/api/pengaturan/inventaris", superAdminToken)
    );
    expect(getInvRes.status).toBe(200);
    const invJson = await getInvRes.json();
    expect(invJson.settings).toEqual({
      requireAdjApproval: true,
      requireOpnameApproval: true,
      requireTransferApproval: false,
      requireOutboundApproval: false,
      outboundApprovalThresholdIdr: 0,
    });

    const putInvRes = await putInventarisSettingsRoute(
      authedReq("http://localhost/api/pengaturan/inventaris", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          requireAdjApproval: true,
          requireOpnameApproval: false,
          requireTransferApproval: true,
          requireOutboundApproval: true,
          outboundApprovalThresholdIdr: 500000,
        }),
      })
    );
    expect(putInvRes.status).toBe(200);

    const db = getDb();
    const logs = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "SETTINGS_UPDATE"));
    expect(logs.length).toBe(2);
    expect(logs.some((l) => l.details?.includes("PPN bawaan (%): 11 -> 12"))).toBe(true);
    expect(
      logs.some((l) =>
        l.details?.includes("Persetujuan Transfer Stok (TRF): Nonaktif -> Aktif")
      )
    ).toBe(true);
  });

  it("handles full ADJ lifecycle: submit -> lock -> withdraw -> re-submit -> reject -> same-number revise -> approve", async () => {
    // 1. Admin creates ADJ draft (-10)
    const createRes = await createAdjRoute(
      authedReq("http://localhost/api/penyesuaian-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Barang rusak gudang",
          items: [{ barangId, quantityDelta: "-10.00" }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { item: adj } = await createRes.json();
    const originalDocNumber = adj.documentNumber;

    // 2. Submit -> enters MENUNGGU_PERSETUJUAN without mutating stock
    const submitRes = await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );
    expect(submitRes.status).toBe(200);
    const { item: pendingAdj } = await submitRes.json();
    expect(pendingAdj.status).toBe("MENUNGGU_PERSETUJUAN");

    const db = getDb();
    const [sgBefore] = await db
      .select()
      .from(stokGudang)
      .where(and(eq(stokGudang.gudangId, gudangUtamaId), eq(stokGudang.barangId, barangId)));
    expect(sgBefore!.sisaStok).toBe("50.00");

    // 3. Direct PATCH while MENUNGGU_PERSETUJUAN is blocked (409)
    const blockedEdit = await patchAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Coba ubah saat menunggu",
          items: [{ barangId, quantityDelta: "-5.00" }],
        }),
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );
    expect(blockedEdit.status).toBe(409);

    // 4. Withdraw returns to DRAFT
    const withdrawRes = await withdrawAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/withdraw`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );
    expect(withdrawRes.status).toBe(200);
    expect((await withdrawRes.json()).item.status).toBe("DRAFT");

    // 5. Re-submit -> Manager rejects (empty note rejected with 400 first)
    await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );

    const queueRes = await listPersetujuanRoute(
      authedReq("http://localhost/api/persetujuan?tab=menunggu", managerToken)
    );
    expect(queueRes.status).toBe(200);
    const queue = await queueRes.json();
    expect(queue.items.length).toBe(1);
    const reqId1 = queue.items[0].id;

    const emptyRejectRes = await rejectPersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${reqId1}/reject`, managerToken, {
        method: "POST",
        body: JSON.stringify({ note: "   " }),
      }),
      { params: Promise.resolve({ id: String(reqId1) }) }
    );
    expect(emptyRejectRes.status).toBe(400);

    const rejectRes = await rejectPersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${reqId1}/reject`, managerToken, {
        method: "POST",
        body: JSON.stringify({ note: "Lampirkan bukti foto kerusakan" }),
      }),
      { params: Promise.resolve({ id: String(reqId1) }) }
    );
    expect(rejectRes.status).toBe(200);

    // 6. Admin revises on the EXACT same Nomor Dokumen and re-submits
    const reviseRes = await patchAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Barang rusak gudang (foto terlampir)",
          items: [{ barangId, quantityDelta: "-8.00" }],
        }),
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );
    expect(reviseRes.status).toBe(200);
    expect((await reviseRes.json()).item.documentNumber).toBe(originalDocNumber);

    const resubmitRes = await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );
    expect(resubmitRes.status).toBe(200);
    const resubmitted = (await resubmitRes.json()).item;
    expect(resubmitted.documentNumber).toBe(originalDocNumber);
    expect(resubmitted.revisionCount).toBe(1);

    // 7. Manager approves cycle #3 -> atomic posting
    const queue2 = await listPersetujuanRoute(
      authedReq("http://localhost/api/persetujuan?tab=menunggu", managerToken)
    ).then((r) => r.json());
    const reqId2 = queue2.items[0].id;

    const approveRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${reqId2}/approve`, managerToken, {
        method: "POST",
        body: JSON.stringify({ note: "Disetujui setelah verifikasi" }),
      }),
      { params: Promise.resolve({ id: String(reqId2) }) }
    );
    expect(approveRes.status).toBe(200);

    // Verify stock deducted to 42.00 and append-only history retains prior rejection reason
    const [sgAfter] = await db
      .select()
      .from(stokGudang)
      .where(and(eq(stokGudang.gudangId, gudangUtamaId), eq(stokGudang.barangId, barangId)));
    expect(sgAfter!.sisaStok).toBe("42.00");

    const hist = await db
      .select()
      .from(persetujuanHistory)
      .where(eq(persetujuanHistory.documentId, adj.id));
    expect(hist.map((h) => h.action)).toEqual([
      "DIAJUKAN",
      "DITARIK_KEMBALI",
      "DIAJUKAN_ULANG",
      "DITOLAK",
      "DIAJUKAN_ULANG",
      "DISETUJUI",
    ]);
    expect(hist.find((h) => h.action === "DITOLAK")?.note).toBe(
      "Lampirkan bukti foto kerusakan"
    );
  });

  it("enforces anti-self-approval (403) and solo-Super Admin escape hatch", async () => {
    // Super Admin creates and submits an ADJ
    const { item: adj } = await createAdjRoute(
      authedReq("http://localhost/api/penyesuaian-stok", superAdminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Tes anti self approval",
          items: [{ barangId, quantityDelta: "5.00" }],
        }),
      })
    ).then((r) => r.json());

    await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/submit`, superAdminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );

    const queue = await listPersetujuanRoute(
      authedReq("http://localhost/api/persetujuan?tab=menunggu", superAdminToken)
    ).then((r) => r.json());
    const reqId = queue.items[0].id;

    // 1. Another active approver (admin_m4 & manager_m4) exists -> Super Admin self-approval MUST return 403
    const blockedRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${reqId}/approve`, superAdminToken, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(reqId) }) }
    );
    expect(blockedRes.status).toBe(403);

    // 2. Deactivate admin_m4 and manager_m4 -> zero other active eligible approvers exist -> solo Super Admin escape hatch succeeds!
    const db = getDb();
    await db.update(users).set({ isActive: false }).where(eq(users.id, adminId));
    await db.update(users).set({ isActive: false }).where(eq(users.id, managerId));

    const soloRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${reqId}/approve`, superAdminToken, {
        method: "POST",
        body: JSON.stringify({ note: "Solo Super Admin escape hatch" }),
      }),
      { params: Promise.resolve({ id: String(reqId) }) }
    );
    expect(soloRes.status).toBe(200);
    const detail = await soloRes.json();
    expect(detail.request.status).toBe("DISETUJUI");
  });

  it("rolls back atomically with HTTP 409 on negative stock or concurrent OPN conflict while keeping request MENUNGGU", async () => {
    // A. Negative stock conflict on ADJ approval
    const { item: adj } = await createAdjRoute(
      authedReq("http://localhost/api/penyesuaian-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Pengurangan melebihi stok",
          items: [{ barangId, quantityDelta: "-999.00" }],
        }),
      })
    ).then((r) => r.json());

    await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );

    const db = getDb();
    const [adjReq] = await db
      .select()
      .from(persetujuanRequests)
      .where(and(eq(persetujuanRequests.documentType, "ADJ"), eq(persetujuanRequests.documentId, adj.id)));

    const conflictAdjRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${adjReq!.id}/approve`, managerToken, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(adjReq!.id) }) }
    );
    expect(conflictAdjRes.status).toBe(409);

    // Verify request stays MENUNGGU and no PENYESUAIAN mutation was written
    const [adjReqAfter] = await db
      .select()
      .from(persetujuanRequests)
      .where(eq(persetujuanRequests.id, adjReq!.id));
    expect(adjReqAfter!.status).toBe("MENUNGGU");

    const adjMutations = await db
      .select()
      .from(mutasiStok)
      .where(and(eq(mutasiStok.documentType, "ADJ"), eq(mutasiStok.documentId, adj.id)));
    expect(adjMutations.length).toBe(0);

    // B. Concurrent Stok Opname conflict on approval
    const { item: opn } = await createOpnRoute(
      authedReq("http://localhost/api/stok-opname", staffToken, {
        method: "POST",
        body: JSON.stringify({ gudangId: gudangUtamaId, barangIds: [barangId] }),
      })
    ).then((r) => r.json());

    await patchOpnRoute(
      authedReq(`http://localhost/api/stok-opname/${opn.id}`, staffToken, {
        method: "PATCH",
        body: JSON.stringify({ items: [{ barangId, countedStok: "48" }] }),
      }),
      { params: Promise.resolve({ id: String(opn.id) }) }
    );

    const submitOpnRes = await submitOpnRoute(
      authedReq(`http://localhost/api/stok-opname/${opn.id}/submit`, staffToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(opn.id) }) }
    );
    expect(submitOpnRes.status).toBe(200);
    expect((await submitOpnRes.json()).item.status).toBe("MENUNGGU_PERSETUJUAN");

    // Mutate stock concurrently after OPN snapshot
    await recordStockMutation(db, {
      gudangId: gudangUtamaId,
      barangId,
      type: "KELUAR",
      quantity: "5.00",
      note: "Mutasi konkuren",
      userId: superAdminId,
    });

    const [opnReq] = await db
      .select()
      .from(persetujuanRequests)
      .where(and(eq(persetujuanRequests.documentType, "OPN"), eq(persetujuanRequests.documentId, opn.id)));

    const conflictOpnRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${opnReq!.id}/approve`, managerToken, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(opnReq!.id) }) }
    );
    expect(conflictOpnRes.status).toBe(409);
    const conflictPayload = await conflictOpnRes.json();
    expect(Array.isArray(conflictPayload.conflicts)).toBe(true);
    expect(conflictPayload.conflicts.length).toBe(1);

    const [opnReqAfter] = await db
      .select()
      .from(persetujuanRequests)
      .where(eq(persetujuanRequests.id, opnReq!.id));
    expect(opnReqAfter!.status).toBe("MENUNGGU");
  });

  it("supports TRF & OUT approval toggles, OUT IDR threshold, and direct posting when toggle is OFF", async () => {
    // Enable TRF approval & OUT approval with threshold Rp 500.000, disable ADJ approval
    await putInventarisSettingsRoute(
      authedReq("http://localhost/api/pengaturan/inventaris", superAdminToken, {
        method: "PUT",
        body: JSON.stringify({
          requireAdjApproval: false,
          requireOpnameApproval: true,
          requireTransferApproval: true,
          requireOutboundApproval: true,
          outboundApprovalThresholdIdr: 500000,
        }),
      })
    );

    // 1. ADJ with toggle OFF posts directly to SELESAI
    const { item: adjDirect } = await createAdjRoute(
      authedReq("http://localhost/api/penyesuaian-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Direct post saat toggle OFF",
          items: [{ barangId, quantityDelta: "2.00" }],
        }),
      })
    ).then((r) => r.json());
    const adjDirectPost = await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adjDirect.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adjDirect.id) }) }
    );
    expect(adjDirectPost.status).toBe(200);
    expect((await adjDirectPost.json()).item.status).toBe("SELESAI");

    // 2. TRF with toggle ON enters MENUNGGU_PERSETUJUAN -> approve executes TRANSFER_KELUAR into DALAM_PERJALANAN -> receive completes DITERIMA
    const { item: trf } = await createTrfRoute(
      authedReq("http://localhost/api/transfer-stok", staffToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangUtamaId,
          destGudangId: gudangCabangId,
          items: [{ barangId, quantity: "5.00" }],
          action: "DRAFT",
        }),
      })
    ).then((r) => r.json());

    const submitTrfRes = await submitTrfRoute(
      authedReq(`http://localhost/api/transfer-stok/${trf.id}/submit`, staffToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(trf.id) }) }
    );
    expect(submitTrfRes.status).toBe(200);
    expect((await submitTrfRes.json()).item.status).toBe("MENUNGGU_PERSETUJUAN");

    const db = getDb();
    const [trfReq] = await db
      .select()
      .from(persetujuanRequests)
      .where(and(eq(persetujuanRequests.documentType, "TRF"), eq(persetujuanRequests.documentId, trf.id)));

    const approveTrfRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${trfReq!.id}/approve`, managerToken, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(trfReq!.id) }) }
    );
    expect(approveTrfRes.status).toBe(200);

    const receiveTrfRes = await receiveTrfRoute(
      authedReq(`http://localhost/api/transfer-stok/${trf.id}/receive`, staffToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(trf.id) }) }
    );
    expect(receiveTrfRes.status).toBe(200);
    expect((await receiveTrfRes.json()).item.status).toBe("DITERIMA");

    // 3. OUT below threshold (2 * Rp 100.000 = Rp 200.000 < Rp 500.000) posts directly
    const outLowRes = await createOutRoute(
      authedReq("http://localhost/api/barang-keluar", staffToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId,
          postImmediately: true,
          items: [{ barangId, quantity: "2.00" }],
        }),
      })
    );
    expect(outLowRes.status).toBe(201);
    expect((await outLowRes.json()).item.status).toBe("TERPOSTING");

    // 4. OUT at/above threshold (6 * Rp 100.000 = Rp 600.000 >= Rp 500.000) enters MENUNGGU_PERSETUJUAN
    const outHighRes = await createOutRoute(
      authedReq("http://localhost/api/barang-keluar", staffToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reason: "PENJUALAN",
          pelangganId,
          postImmediately: true,
          items: [{ barangId, quantity: "6.00" }],
        }),
      })
    );
    expect(outHighRes.status).toBe(201);
    const { item: outHigh } = await outHighRes.json();
    expect(outHigh.status).toBe("MENUNGGU_PERSETUJUAN");

    const [outReq] = await db
      .select()
      .from(persetujuanRequests)
      .where(and(eq(persetujuanRequests.documentType, "OUT"), eq(persetujuanRequests.documentId, outHigh.id)));
    expect(outReq!.summaryAmountIdr).toBe("600000.00");

    // Purchasing staff cannot approve INVENTARIS request (403)
    const wrongDomainRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${outReq!.id}/approve`, purchasingToken, {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: String(outReq!.id) }) }
    );
    expect(wrongDomainRes.status).toBe(403);

    // Manager approves OUT -> TERPOSTING
    const approveOutRes = await approvePersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${outReq!.id}/approve`, managerToken, {
        method: "POST",
        body: JSON.stringify({ note: "OK kirim" }),
      }),
      { params: Promise.resolve({ id: String(outReq!.id) }) }
    );
    expect(approveOutRes.status).toBe(200);
  });

  it("enforces RBAC on /api/persetujuan and supports cancel from DITOLAK", async () => {
    // Viewer & Staf Gudang have no persetujuan:view -> 403
    expect(
      (
        await listPersetujuanRoute(
          authedReq("http://localhost/api/persetujuan?tab=menunggu", viewerToken)
        )
      ).status
    ).toBe(403);
    expect(
      (
        await listPersetujuanRoute(
          authedReq("http://localhost/api/persetujuan?tab=menunggu", staffToken)
        )
      ).status
    ).toBe(403);

    // Create ADJ, submit, reject, then cancel from DITOLAK
    const { item: adj } = await createAdjRoute(
      authedReq("http://localhost/api/penyesuaian-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Akan ditolak lalu dibatalkan",
          items: [{ barangId, quantityDelta: "3.00" }],
        }),
      })
    ).then((r) => r.json());

    await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );

    const db = getDb();
    const [reqRow] = await db
      .select()
      .from(persetujuanRequests)
      .where(and(eq(persetujuanRequests.documentType, "ADJ"), eq(persetujuanRequests.documentId, adj.id)));

    // Detail endpoint works for manager
    const detailRes = await getPersetujuanDetailRoute(
      authedReq(`http://localhost/api/persetujuan/${reqRow!.id}`, managerToken),
      { params: Promise.resolve({ id: String(reqRow!.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.preview.documentNumber).toBe(adj.documentNumber);
    expect(detailJson.permissions.canApprove).toBe(true);

    // Reject
    await rejectPersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${reqRow!.id}/reject`, managerToken, {
        method: "POST",
        body: JSON.stringify({ note: "Tidak diperlukan" }),
      }),
      { params: Promise.resolve({ id: String(reqRow!.id) }) }
    );

    // Cancel from DITOLAK
    const cancelRes = await cancelAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj.id}/cancel`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).item.status).toBe("DIBATALKAN");

    // Withdraw via /api/persetujuan/[id]/withdraw works on another pending request
    const { item: adj2 } = await createAdjRoute(
      authedReq("http://localhost/api/penyesuaian-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId,
          note: "Tes withdraw via persetujuan endpoint",
          items: [{ barangId, quantityDelta: "1.00" }],
        }),
      })
    ).then((r) => r.json());
    await submitAdjRoute(
      authedReq(`http://localhost/api/penyesuaian-stok/${adj2.id}/submit`, adminToken, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: String(adj2.id) }) }
    );
    const [req2] = await db
      .select()
      .from(persetujuanRequests)
      .where(and(eq(persetujuanRequests.documentType, "ADJ"), eq(persetujuanRequests.documentId, adj2.id)));
    const wRes = await withdrawPersetujuanRoute(
      authedReq(`http://localhost/api/persetujuan/${req2!.id}/withdraw`, adminToken, {
        method: "POST",
        body: JSON.stringify({ note: "Salah input" }),
      }),
      { params: Promise.resolve({ id: String(req2!.id) }) }
    );
    expect(wRes.status).toBe(200);
    expect((await wRes.json()).request.status).toBe("DITARIK_KEMBALI");

    // Check riwayat tab returns chronological entries
    const riwayatRes = await listPersetujuanRoute(
      authedReq("http://localhost/api/persetujuan?tab=riwayat", managerToken)
    );
    expect(riwayatRes.status).toBe(200);
    const riwayat = await riwayatRes.json();
    expect(riwayat.items.length).toBeGreaterThanOrEqual(4);

    // Filter riwayat by submittedBy (adminId) and decidedBy (managerId)
    const bySubRes = await listPersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan?tab=riwayat&submittedBy=${adminId}`,
        managerToken
      )
    );
    expect(bySubRes.status).toBe(200);
    const bySub = await bySubRes.json();
    expect(bySub.items.length).toBeGreaterThanOrEqual(4);

    const byWrongSubRes = await listPersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan?tab=riwayat&submittedBy=${managerId}`,
        managerToken
      )
    );
    expect(byWrongSubRes.status).toBe(200);
    expect((await byWrongSubRes.json()).items).toHaveLength(0);

    const byDecidedRes = await listPersetujuanRoute(
      authedReq(
        `http://localhost/api/persetujuan?tab=riwayat&decidedBy=${managerId}`,
        managerToken
      )
    );
    expect(byDecidedRes.status).toBe(200);
    const byDecided = await byDecidedRes.json();
    expect(byDecided.items.length).toBeGreaterThanOrEqual(2);
    // All entries belong to requests decided by managerId (the rejected adj, not the withdrawn adj2)
    expect(
      byDecided.items.every(
        (item: { requestId: number }) => item.requestId === reqRow!.id
      )
    ).toBe(true);

    // Silence unused imports warning if any
    expect(typeof postOutRoute).toBe("function");
    expect(typeof systemSettings).toBe("object");
  });
});
