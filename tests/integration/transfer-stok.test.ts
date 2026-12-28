import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  mutasiStok,
  permissions,
  rolePermissions,
  roles,
  satuan,
  stokGudang,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { recordStockMutation } from "@/lib/mutasi-stok";
import { PATCH as updateGudang } from "@/app/api/gudang/[id]/route";
import {
  GET as listTransfers,
  POST as createTransfer,
} from "@/app/api/transfer-stok/route";
import {
  GET as getTransferDetail,
  PATCH as updateTransfer,
} from "@/app/api/transfer-stok/[id]/route";
import { POST as dispatchTransfer } from "@/app/api/transfer-stok/[id]/dispatch/route";
import { POST as receiveTransfer } from "@/app/api/transfer-stok/[id]/receive/route";
import { POST as cancelTransfer } from "@/app/api/transfer-stok/[id]/cancel/route";
import { POST as voidTransfer } from "@/app/api/transfer-stok/[id]/void/route";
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

describe("M2.6 Transfer Stok (TRF) — Draft, Two-Step, Terima Langsung, Cancel & Paired Atomic VOID", () => {
  let testDb: TestDatabase;
  let prevDatabaseUrl: string | undefined;

  let adminUserId: number;
  let adminToken: string;
  let viewerToken: string;
  let createOnlyToken: string;
  let receiveOnlyToken: string;

  let gudangAId: number;
  let gudangBId: number;
  let gudangCId: number;
  let archivedGudangId: number;
  let barang1Id: number;
  let barang2Id: number;

  async function getWarehouseStock(gId: number, bId: number): Promise<string> {
    const db = getDb();
    const [row] = await db
      .select({ sisaStok: stokGudang.sisaStok })
      .from(stokGudang)
      .where(and(eq(stokGudang.gudangId, gId), eq(stokGudang.barangId, bId)))
      .limit(1);
    return row ? String(row.sisaStok) : "0.00";
  }

  async function getGlobalStock(bId: number): Promise<string> {
    const db = getDb();
    const [row] = await db
      .select({ sisaStok: barang.sisaStok })
      .from(barang)
      .where(eq(barang.id, bId))
      .limit(1);
    return row ? String(row.sisaStok) : "0.00";
  }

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
        username: "admin_trf",
        email: "admin_trf@example.com",
        passwordHash: pw,
        roleId: roleIds.super_admin,
      })
      .returning();
    adminUserId = admin!.id;
    adminToken = createSessionToken(admin!.id, 1);

    const [viewer] = await db
      .insert(users)
      .values({
        username: "viewer_trf",
        email: "viewer_trf@example.com",
        passwordHash: pw,
        roleId: roleIds.viewer,
      })
      .returning();
    viewerToken = createSessionToken(viewer!.id, 1);

    // Custom role with transfer_stok:view + transfer_stok:create (NO transfer_stok:receive)
    const [createOnlyRole] = await db
      .insert(roles)
      .values({
        slug: "trf_creator_only",
        name: "Pembuat Transfer Saja",
      })
      .returning();
    const [receiveOnlyRole] = await db
      .insert(roles)
      .values({
        slug: "trf_receiver_only",
        name: "Penerima Transfer Saja",
      })
      .returning();

    const permRows = await db.select().from(permissions);
    const permIdByCode = new Map(permRows.map((p) => [p.code, p.id]));

    await db.insert(rolePermissions).values([
      {
        roleId: createOnlyRole!.id,
        permissionId: permIdByCode.get("transfer_stok:view")!,
      },
      {
        roleId: createOnlyRole!.id,
        permissionId: permIdByCode.get("transfer_stok:create")!,
      },
      {
        roleId: receiveOnlyRole!.id,
        permissionId: permIdByCode.get("transfer_stok:view")!,
      },
      {
        roleId: receiveOnlyRole!.id,
        permissionId: permIdByCode.get("transfer_stok:receive")!,
      },
    ]);

    const [createOnlyUser] = await db
      .insert(users)
      .values({
        username: "creator_trf",
        email: "creator_trf@example.com",
        passwordHash: pw,
        roleId: createOnlyRole!.id,
      })
      .returning();
    createOnlyToken = createSessionToken(createOnlyUser!.id, 1);

    const [receiveOnlyUser] = await db
      .insert(users)
      .values({
        username: "receiver_trf",
        email: "receiver_trf@example.com",
        passwordHash: pw,
        roleId: receiveOnlyRole!.id,
      })
      .returning();
    receiveOnlyToken = createSessionToken(receiveOnlyUser!.id, 1);

    // Warehouses: Gudang Utama (A), Gudang Cabang (B), Gudang Arsip
    const [gdgA] = await db
      .select()
      .from(gudang)
      .where(eq(gudang.isDefault, true))
      .limit(1);
    gudangAId = gdgA!.id;

    const [gdgB] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-B",
        namaGudang: "Gudang Cabang B",
      })
      .returning();
    gudangBId = gdgB!.id;

    const [gdgC] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-C",
        namaGudang: "Gudang Cabang C",
      })
      .returning();
    gudangCId = gdgC!.id;

    const [gdgArchived] = await db
      .insert(gudang)
      .values({
        kodeGudang: "GDG-ARSIP",
        namaGudang: "Gudang Arsip",
        isArchived: true,
      })
      .returning();
    archivedGudangId = gdgArchived!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [b1] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-TRF-001",
        namaBarang: "Kabel NYM 2x1.5",
        satuanId: pcs!.id,
      })
      .returning();
    barang1Id = b1!.id;

    const [b2] = await db
      .insert(barang)
      .values({
        kodeSku: "SKU-TRF-002",
        namaBarang: "Saklar Tunggal",
        satuanId: pcs!.id,
      })
      .returning();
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

  it("enforces RBAC, validates inputs, assigns immutable TRF Nomor Dokumen, and edits Draft", async () => {
    // Viewer lacks transfer_stok:view -> 403
    const viewerRes = await listTransfers(
      authedRequest("http://localhost/api/transfer-stok", viewerToken)
    );
    expect(viewerRes.status).toBe(403);

    // Receiver-only lacks transfer_stok:create -> 403 on POST
    const recvCreateRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", receiveOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          items: [{ barangId: barang1Id, quantity: "5.00" }],
        }),
      })
    );
    expect(recvCreateRes.status).toBe(403);

    // Reject identical source and destination Gudang -> 400
    const sameGdgRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangAId,
          items: [{ barangId: barang1Id, quantity: "5.00" }],
        }),
      })
    );
    expect(sameGdgRes.status).toBe(400);

    // Reject archived Gudang -> 409
    const archivedGdgRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: archivedGudangId,
          items: [{ barangId: barang1Id, quantity: "5.00" }],
        }),
      })
    );
    expect(archivedGdgRes.status).toBe(409);

    // Reject non-positive quantity -> 400
    const nonPosRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          items: [{ barangId: barang1Id, quantity: "0" }],
        }),
      })
    );
    expect(nonPosRes.status).toBe(400);

    // Create valid DRAFT Transfer Stok
    const createRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          notes: "Transfer awal",
          items: [{ barangId: barang1Id, quantity: "10.00", notes: "Dus 1" }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.item.documentNumber).toMatch(/^TRF-/);
    expect(created.item.status).toBe("DRAFT");
    expect(created.item.mode).toBe("DUA_TAHAP");
    expect(created.item.items).toHaveLength(1);
    const originalDocNum = created.item.documentNumber;

    // Edit DRAFT: Nomor Dokumen stays immutable, lines updated
    const patchRes = await updateTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${created.item.id}`,
        createOnlyToken,
        {
          method: "PATCH",
          body: JSON.stringify({
            sourceGudangId: gudangAId,
            destGudangId: gudangBId,
            notes: "Transfer diubah",
            items: [
              { barangId: barang1Id, quantity: "12.50" },
              { barangId: barang2Id, quantity: "4.00" },
            ],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(created.item.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.item.documentNumber).toBe(originalDocNum);
    expect(patched.item.notes).toBe("Transfer diubah");
    expect(patched.item.items).toHaveLength(2);

    // Detail GET works for transfer_stok:view
    const detailRes = await getTransferDetail(
      authedRequest(
        `http://localhost/api/transfer-stok/${created.item.id}`,
        receiveOnlyToken
      ),
      { params: Promise.resolve({ id: String(created.item.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.item.documentNumber).toBe(originalDocNum);
  });

  it("executes two-step dispatch -> receive, blocks insufficient stock atomically, blocks archiving Gudang while in transit, and enforces full receipt", async () => {
    const db = getDb();
    // Seed initial stock in Gudang A: barang1 = 20, barang2 = 5
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: gudangAId,
      type: "MASUK",
      quantity: "20.00",
      note: "Stok awal TRF test",
      userId: adminUserId,
    });
    await recordStockMutation(db, {
      barangId: barang2Id,
      gudangId: gudangAId,
      type: "MASUK",
      quantity: "5.00",
      note: "Stok awal TRF test",
      userId: adminUserId,
    });

    // 1. Atomic rejection when one line exceeds source stock (barang1=10 ok, barang2=10 > 5)
    const insufficientCreate = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          items: [
            { barangId: barang1Id, quantity: "10.00" },
            { barangId: barang2Id, quantity: "10.00" },
          ],
        }),
      })
    );
    expect(insufficientCreate.status).toBe(201);
    const insufficientDoc = (await insufficientCreate.json()).item;

    const failDispatch = await dispatchTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${insufficientDoc.id}/dispatch`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(insufficientDoc.id) }) }
    );
    expect(failDispatch.status).toBe(409);
    // Neither line was deducted
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("20.00");
    expect(await getWarehouseStock(gudangAId, barang2Id)).toBe("5.00");

    // 2. Valid two-step transfer from Gudang A -> Gudang C (so Gudang C has 0 stock while in transit!)
    const createRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangCId,
          mode: "DUA_TAHAP",
          items: [
            { barangId: barang1Id, quantity: "8.00" },
            { barangId: barang2Id, quantity: "2.00" },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const doc = (await createRes.json()).item;

    const dispatchRes = await dispatchTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/dispatch`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(dispatchRes.status).toBe(200);
    const dispatched = (await dispatchRes.json()).item;
    expect(dispatched.status).toBe("DALAM_PERJALANAN");
    expect(dispatched.items[0].mutasiKeluarId).toBeTypeOf("number");
    expect(dispatched.items[0].mutasiMasukId).toBeNull();

    // While in transit: source reduced, dest still 0, global barang.sisa_stok === SUM(stok_gudang)
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("12.00");
    expect(await getWarehouseStock(gudangCId, barang1Id)).toBe("0.00");
    expect(await getGlobalStock(barang1Id)).toBe("12.00");
    expect(await getWarehouseStock(gudangAId, barang2Id)).toBe("3.00");
    expect(await getGlobalStock(barang2Id)).toBe("3.00");

    // 3. Warehouse archive guardrail: Gudang C has 0 stock and is NOT default,
    // yet archiving it MUST be rejected with 409 because it is destination of a DALAM_PERJALANAN transfer!
    const archiveDestRes = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${gudangCId}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isArchived: true }),
      }),
      { params: Promise.resolve({ id: String(gudangCId) }) }
    );
    expect(archiveDestRes.status).toBe(409);
    expect((await archiveDestRes.json()).error).toMatch(/Dalam Perjalanan/i);

    // Also verify archiving a SOURCE Gudang with 0 remaining stock while its transfer is DALAM_PERJALANAN -> 409
    const [gdgD] = await db
      .insert(gudang)
      .values({ kodeGudang: "GDG-D", namaGudang: "Gudang Sumber Sementara" })
      .returning();
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: gdgD!.id,
      type: "MASUK",
      quantity: "3.00",
      note: "Stok sementara gudang D",
      userId: adminUserId,
    });
    const srcTransitRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gdgD!.id,
          destGudangId: gudangBId,
          action: "DISPATCH",
          items: [{ barangId: barang1Id, quantity: "3.00" }],
        }),
      })
    );
    expect(srcTransitRes.status).toBe(201);
    const srcTransitDoc = (await srcTransitRes.json()).item;
    expect(await getWarehouseStock(gdgD!.id, barang1Id)).toBe("0.00");

    const archiveSrcRes = await updateGudang(
      authedRequest(`http://localhost/api/gudang/${gdgD!.id}`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ isArchived: true }),
      }),
      { params: Promise.resolve({ id: String(gdgD!.id) }) }
    );
    expect(archiveSrcRes.status).toBe(409);
    expect((await archiveSrcRes.json()).error).toMatch(/Dalam Perjalanan/i);

    // Clean up gdgD transit by receiving & draining so subsequent balance assertions stay exact
    await receiveTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${srcTransitDoc.id}/receive`,
        receiveOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(srcTransitDoc.id) }) }
    );
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: gudangBId,
      type: "KELUAR",
      quantity: "3.00",
      note: "Bersihkan stok sementara",
      userId: adminUserId,
    });

    // 4. Receiving requires transfer_stok:receive -> createOnlyToken gets 403
    const forbiddenReceive = await receiveTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/receive`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(forbiddenReceive.status).toBe(403);

    // Partial/short receipt attempt rejected with 400
    const partialReceive = await receiveTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/receive`,
        receiveOnlyToken,
        {
          method: "POST",
          body: JSON.stringify({
            items: [{ barangId: barang1Id, quantity: "4.00" }],
          }),
        }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(partialReceive.status).toBe(400);

    // Full receipt succeeds
    const receiveRes = await receiveTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/receive`,
        receiveOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(receiveRes.status).toBe(200);
    const received = (await receiveRes.json()).item;
    expect(received.status).toBe("DITERIMA");
    expect(received.items[0].mutasiMasukId).toBeTypeOf("number");

    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("12.00");
    expect(await getWarehouseStock(gudangCId, barang1Id)).toBe("8.00");
    expect(await getGlobalStock(barang1Id)).toBe("20.00");
    expect(await getWarehouseStock(gudangCId, barang2Id)).toBe("2.00");
    expect(await getGlobalStock(barang2Id)).toBe("5.00");
  });

  it("enforces both create+receive permissions for Terima Langsung and completes concurrent opposite-direction transfers with zero deadlocks", async () => {
    // Creator-only lacks transfer_stok:receive -> 403 on Terima Langsung
    const forbiddenTL = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          mode: "TERIMA_LANGSUNG",
          action: "TERIMA_LANGSUNG",
          items: [{ barangId: barang1Id, quantity: "2.00" }],
        }),
      })
    );
    expect(forbiddenTL.status).toBe(403);

    // Admin has both transfer_stok:create and transfer_stok:receive -> 201 DITERIMA in 1 transaction
    const okTL = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          mode: "TERIMA_LANGSUNG",
          action: "TERIMA_LANGSUNG",
          items: [{ barangId: barang1Id, quantity: "6.00" }],
        }),
      })
    );
    expect(okTL.status).toBe(201);
    const tlDoc = (await okTL.json()).item;
    expect(tlDoc.status).toBe("DITERIMA");
    expect(tlDoc.mode).toBe("TERIMA_LANGSUNG");
    expect(tlDoc.items[0].mutasiKeluarId).toBeTypeOf("number");
    expect(tlDoc.items[0].mutasiMasukId).toBeTypeOf("number");

    // Current barang1 balances: Gudang A = 6.00, Gudang B = 6.00, Gudang C = 8.00 (global = 20.00)
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("6.00");
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("6.00");
    expect(await getGlobalStock(barang1Id)).toBe("20.00");

    // Concurrent opposite-direction transfers: 5 x (A -> B qty 1.00) AND 5 x (B -> A qty 1.00)
    // Net change should be 0, zero deadlocks, exact final balances!
    const concurrentOps: Promise<Response>[] = [];
    for (let i = 0; i < 5; i++) {
      concurrentOps.push(
        createTransfer(
          authedRequest("http://localhost/api/transfer-stok", adminToken, {
            method: "POST",
            body: JSON.stringify({
              sourceGudangId: gudangAId,
              destGudangId: gudangBId,
              mode: "TERIMA_LANGSUNG",
              action: "TERIMA_LANGSUNG",
              items: [{ barangId: barang1Id, quantity: "1.00" }],
            }),
          })
        )
      );
      concurrentOps.push(
        createTransfer(
          authedRequest("http://localhost/api/transfer-stok", adminToken, {
            method: "POST",
            body: JSON.stringify({
              sourceGudangId: gudangBId,
              destGudangId: gudangAId,
              mode: "TERIMA_LANGSUNG",
              action: "TERIMA_LANGSUNG",
              items: [{ barangId: barang1Id, quantity: "1.00" }],
            }),
          })
        )
      );
    }

    const responses = await Promise.all(concurrentOps);
    for (const res of responses) {
      expect(res.status).toBe(201);
    }

    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("6.00");
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("6.00");
    expect(await getGlobalStock(barang1Id)).toBe("20.00");
  });

  it("handles cancellation per state (DRAFT & DALAM_PERJALANAN) and atomic paired VOID on DITERIMA", async () => {
    const db = getDb();

    // 1. Cancel DRAFT directly (no ledger rows)
    const draftRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          items: [{ barangId: barang1Id, quantity: "2.00" }],
        }),
      })
    );
    const draftDoc = (await draftRes.json()).item;
    const cancelDraftRes = await cancelTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${draftDoc.id}/cancel`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(draftDoc.id) }) }
    );
    expect(cancelDraftRes.status).toBe(200);
    expect((await cancelDraftRes.json()).item.status).toBe("DIBATALKAN");
    const draftMutasi = await db
      .select()
      .from(mutasiStok)
      .where(
        and(
          eq(mutasiStok.documentType, "TRF"),
          eq(mutasiStok.documentId, draftDoc.id)
        )
      );
    expect(draftMutasi).toHaveLength(0);

    // 2. Cancel DALAM_PERJALANAN requires mandatory note and restores source stock via VOID
    const inTransitRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          action: "DISPATCH",
          items: [{ barangId: barang1Id, quantity: "4.00" }],
        }),
      })
    );
    expect(inTransitRes.status).toBe(201);
    const inTransitDoc = (await inTransitRes.json()).item;
    expect(inTransitDoc.status).toBe("DALAM_PERJALANAN");
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("2.00");

    // Empty note rejected -> 400
    const cancelNoNote = await cancelTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${inTransitDoc.id}/cancel`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({ note: "   " }) }
      ),
      { params: Promise.resolve({ id: String(inTransitDoc.id) }) }
    );
    expect(cancelNoNote.status).toBe(400);

    // Cancel with note restores Gudang A from 2.00 back to 6.00
    const cancelInTransit = await cancelTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${inTransitDoc.id}/cancel`,
        createOnlyToken,
        {
          method: "POST",
          body: JSON.stringify({ note: "Salah pilih gudang tujuan" }),
        }
      ),
      { params: Promise.resolve({ id: String(inTransitDoc.id) }) }
    );
    expect(cancelInTransit.status).toBe(200);
    const cancelledInTransit = (await cancelInTransit.json()).item;
    expect(cancelledInTransit.status).toBe("DIBATALKAN");
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("6.00");
    expect(await getGlobalStock(barang1Id)).toBe("20.00");

    // 3. Atomic paired VOID on DITERIMA
    const completedRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", adminToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          mode: "TERIMA_LANGSUNG",
          action: "TERIMA_LANGSUNG",
          items: [{ barangId: barang1Id, quantity: "5.00" }],
        }),
      })
    );
    expect(completedRes.status).toBe(201);
    const completedDoc = (await completedRes.json()).item;
    // Balances now: Gudang A = 1.00, Gudang B = 11.00
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("1.00");
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("11.00");

    // Creator-only lacks mutasi_stok:void -> 403
    const forbiddenVoid = await voidTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${completedDoc.id}/void`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({ note: "Coba void" }) }
      ),
      { params: Promise.resolve({ id: String(completedDoc.id) }) }
    );
    expect(forbiddenVoid.status).toBe(403);

    // Drain Gudang B by 8.00 so Gudang B only has 3.00 (< 5.00 needed to reverse TRANSFER_MASUK)
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: gudangBId,
      type: "KELUAR",
      quantity: "8.00",
      note: "Keluar sebelum void test",
      userId: adminUserId,
    });
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("3.00");

    // VOID must fail atomically with 409 (neither TRANSFER_MASUK nor TRANSFER_KELUAR reversed!)
    const failVoidRes = await voidTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${completedDoc.id}/void`,
        adminToken,
        { method: "POST", body: JSON.stringify({ note: "Koreksi dokumen" }) }
      ),
      { params: Promise.resolve({ id: String(completedDoc.id) }) }
    );
    expect(failVoidRes.status).toBe(409);
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("1.00");
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("3.00");

    // Replenish Gudang B (+4.00 -> 7.00 >= 5.00) so atomic paired VOID succeeds
    await recordStockMutation(db, {
      barangId: barang1Id,
      gudangId: gudangBId,
      type: "MASUK",
      quantity: "4.00",
      note: "Tambah stok agar bisa void",
      userId: adminUserId,
    });
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("7.00");

    const okVoidRes = await voidTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${completedDoc.id}/void`,
        adminToken,
        {
          method: "POST",
          body: JSON.stringify({ note: "Pembatalan dokumen salah input" }),
        }
      ),
      { params: Promise.resolve({ id: String(completedDoc.id) }) }
    );
    expect(okVoidRes.status).toBe(200);
    const voidedDoc = (await okVoidRes.json()).item;
    expect(voidedDoc.status).toBe("VOID");
    // Gudang A restored +5 -> 6.00; Gudang B reversed -5 -> 2.00; Gudang C = 8.00; Global = 16.00
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("6.00");
    expect(await getWarehouseStock(gudangBId, barang1Id)).toBe("2.00");
    expect(await getGlobalStock(barang1Id)).toBe("16.00");
  });

  it("enforces state-aware cancel RBAC: mutasi_stok:void alone cannot cancel DRAFT (403) but can cancel DALAM_PERJALANAN (200)", async () => {
    const db = getDb();
    const [voidPerm] = await db
      .select({ id: permissions.id })
      .from(permissions)
      .where(eq(permissions.code, "mutasi_stok:void"))
      .limit(1);
    const [voidOnlyRole] = await db
      .insert(roles)
      .values({
        name: "Void Only TRF",
        slug: "void_only_trf_cancel_test",
        description: "Only mutasi_stok:void without transfer_stok:create",
      })
      .returning();
    await db.insert(rolePermissions).values({
      roleId: voidOnlyRole!.id,
      permissionId: voidPerm!.id,
    });
    const [voidOnlyUser] = await db
      .insert(users)
      .values({
        username: "void_only_trf",
        email: "void_only_trf@example.com",
        passwordHash: "hashed",
        roleId: voidOnlyRole!.id,
      })
      .returning();
    const voidOnlyToken = createSessionToken(voidOnlyUser!.id, 1);

    // Create a DRAFT transfer
    const draftRes = await createTransfer(
      authedRequest("http://localhost/api/transfer-stok", createOnlyToken, {
        method: "POST",
        body: JSON.stringify({
          sourceGudangId: gudangAId,
          destGudangId: gudangBId,
          items: [{ barangId: barang1Id, quantity: "2.00" }],
        }),
      })
    );
    expect(draftRes.status).toBe(201);
    const doc = (await draftRes.json()).item;

    // mutasi_stok:void without transfer_stok:create CANNOT cancel DRAFT -> 403
    const forbiddenDraftCancel = await cancelTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/cancel`,
        voidOnlyToken,
        { method: "POST", body: JSON.stringify({ note: "Coba batal draft" }) }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(forbiddenDraftCancel.status).toBe(403);

    // Dispatch to DALAM_PERJALANAN
    const dispatchRes = await dispatchTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/dispatch`,
        createOnlyToken,
        { method: "POST", body: JSON.stringify({}) }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(dispatchRes.status).toBe(200);
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("4.00");

    // mutasi_stok:void CAN cancel DALAM_PERJALANAN -> 200 and restores Gudang A to 6.00
    const okInTransitCancel = await cancelTransfer(
      authedRequest(
        `http://localhost/api/transfer-stok/${doc.id}/cancel`,
        voidOnlyToken,
        {
          method: "POST",
          body: JSON.stringify({ note: "Dibatalkan oleh supervisor void" }),
        }
      ),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(okInTransitCancel.status).toBe(200);
    expect((await okInTransitCancel.json()).item.status).toBe("DIBATALKAN");
    expect(await getWarehouseStock(gudangAId, barang1Id)).toBe("6.00");
  });
});
