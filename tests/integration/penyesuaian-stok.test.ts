import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  adjustmentReasons,
  barang,
  gudang,
  mutasiStok,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { POST as postLogin } from "@/app/api/auth/login/route";
import {
  GET as getPenyesuaianList,
  POST as postPenyesuaianCreate,
} from "@/app/api/penyesuaian-stok/route";
import {
  GET as getPenyesuaianDetail,
  PATCH as patchPenyesuaianDraft,
} from "@/app/api/penyesuaian-stok/[id]/route";
import { POST as postPenyesuaianPost } from "@/app/api/penyesuaian-stok/[id]/post/route";
import { POST as postPenyesuaianCancel } from "@/app/api/penyesuaian-stok/[id]/cancel/route";
import { POST as postPenyesuaianVoid } from "@/app/api/penyesuaian-stok/[id]/void/route";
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

describe("Penyesuaian Stok (ADJ) Multi-Line Document & Atomic VOID (#48)", () => {
  let testDb: TestDatabase;
  let adminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let viewerCookie: string;
  let gudangUtamaId: number;
  let gudangCabangId: number;
  let gudangArsipId: number;
  let barangAId: number;
  let barangBId: number;
  let activeReasonId: number;
  let inactiveReasonId: number;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-penyesuaian-stok";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, penyesuaian_stok_items, penyesuaian_stok, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, barang, kategori, satuan, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    // Disable ADJ approval toggle for M2 direct-post tests (M4.1 approval flow is tested in m4-settings-approvals.test.ts)
    await testDb.pool.query(
      `INSERT INTO system_settings (key, value, updated_at) VALUES ('inventaris', '{"requireAdjApproval":false,"requireOpnameApproval":false,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
    );
    const db = getDb();
    const roleIds = await getSystemRoleIds();

    await db.insert(storeSettings).values({
      businessName: "Toko Penyesuaian Test",
      setupCompletedAt: new Date(),
    });

    await db.insert(users).values([
      {
        username: "admin_adj",
        email: "admin@adj.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleIds.admin,
        isActive: true,
      },
      {
        username: "manajer_adj",
        email: "manajer@adj.id",
        passwordHash: hashPassword("ManajerSandi123!"),
        roleId: roleIds.warehouse_manager,
        isActive: true,
      },
      {
        username: "staf_adj",
        email: "staf@adj.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
      {
        username: "viewer_adj",
        email: "viewer@adj.id",
        passwordHash: hashPassword("ViewerSandi123!"),
        roleId: roleIds.viewer,
        isActive: true,
      },
    ]);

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
          namaGudang: "Gudang Cabang",
          isDefault: false,
          isArchived: false,
        },
        {
          kodeGudang: "GDG-ARSIP",
          namaGudang: "Gudang Arsip",
          isDefault: false,
          isArchived: true,
        },
      ])
      .returning();
    gudangUtamaId = insertedGudang[0]!.id;
    gudangCabangId = insertedGudang[1]!.id;
    gudangArsipId = insertedGudang[2]!.id;

    const [pcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const insertedBarang = await db
      .insert(barang)
      .values([
        {
          kodeSku: "SKU-A",
          namaBarang: "Barang Alpha",
          satuanId: pcs!.id,
          sisaStok: "20.00",
          stokMinimum: "5.00",
          isArchived: false,
        },
        {
          kodeSku: "SKU-B",
          namaBarang: "Barang Beta",
          satuanId: pcs!.id,
          sisaStok: "10.00",
          stokMinimum: "2.00",
          isArchived: false,
        },
      ])
      .returning();
    barangAId = insertedBarang[0]!.id;
    barangBId = insertedBarang[1]!.id;

    await db.insert(stokGudang).values([
      { gudangId: gudangUtamaId, barangId: barangAId, sisaStok: "15.00" },
      { gudangId: gudangCabangId, barangId: barangAId, sisaStok: "5.00" },
      { gudangId: gudangUtamaId, barangId: barangBId, sisaStok: "10.00" },
    ]);

    const reasons = await db.select().from(adjustmentReasons);
    activeReasonId = reasons.find((r) => r.isActive)!.id;

    const existingInactive = reasons.find((r) => !r.isActive);
    if (existingInactive) {
      inactiveReasonId = existingInactive.id;
    } else {
      const [createdInactive] = await db
        .insert(adjustmentReasons)
        .values({
          code: "NONAKTIF_TEST",
          name: "Alasan Nonaktif Test",
          isSystem: false,
          isActive: false,
        })
        .returning();
      inactiveReasonId = createdInactive!.id;
    }

    adminCookie = await signInAs("admin_adj", "AdminSandi123!");
    managerCookie = await signInAs("manajer_adj", "ManajerSandi123!");
    staffCookie = await signInAs("staf_adj", "StafSandi123!");
    viewerCookie = await signInAs("viewer_adj", "ViewerSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("creates a multi-line Draft with immutable ADJ Nomor Dokumen and rejects invalid inputs (HTTP 400)", async () => {
    // Reject empty note
    const emptyNoteRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "   ",
          items: [{ barangId: barangAId, quantityDelta: "5" }],
        }),
      })
    );
    expect(emptyNoteRes.status).toBe(400);

    // Reject zero-delta line
    const zeroDeltaRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Koreksi nol",
          items: [{ barangId: barangAId, quantityDelta: "0" }],
        }),
      })
    );
    expect(zeroDeltaRes.status).toBe(400);

    // Reject duplicate barangId lines
    const dupLineRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Duplikat barang",
          items: [
            { barangId: barangAId, quantityDelta: "2" },
            { barangId: barangAId, quantityDelta: "-1" },
          ],
        }),
      })
    );
    expect(dupLineRes.status).toBe(400);

    // Reject inactive reason
    const inactiveReasonRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: inactiveReasonId,
          note: "Alasan tidak aktif",
          items: [{ barangId: barangAId, quantityDelta: "2" }],
        }),
      })
    );
    expect(inactiveReasonRes.status).toBe(400);

    // Reject archived gudang
    const archivedGudangRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangArsipId,
          reasonId: activeReasonId,
          note: "Gudang arsip",
          items: [{ barangId: barangAId, quantityDelta: "2" }],
        }),
      })
    );
    expect(archivedGudangRes.status).toBe(409);

    // Valid multi-line Draft
    const createRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Penyesuaian temuan & rusak",
          items: [
            { barangId: barangAId, quantityDelta: "3.50", note: "Temuan rak B" },
            { barangId: barangBId, quantityDelta: "-2.00", note: "Kemasan bocor" },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.documentNumber).toMatch(/^ADJ-\d{6}-\d{4}$/);
    expect(created.status).toBe("DRAFT");
    expect(created.items).toHaveLength(2);

    // Editing Draft keeps Nomor Dokumen immutable
    const patchRes = await patchPenyesuaianDraft(
      new Request(`http://localhost/api/penyesuaian-stok/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Penyesuaian revisi draft",
          items: [
            { barangId: barangAId, quantityDelta: "4.00", note: "Revisi rak B" },
            { barangId: barangBId, quantityDelta: "-3.00" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()).item;
    expect(updated.documentNumber).toBe(created.documentNumber);
    expect(updated.note).toBe("Penyesuaian revisi draft");
    expect(updated.items).toHaveLength(2);

    // List & Detail work
    const listRes = await getPenyesuaianList(
      new Request("http://localhost/api/penyesuaian-stok?status=DRAFT", {
        headers: { cookie: managerCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.total).toBe(1);
    expect(listBody.items[0].documentNumber).toBe(created.documentNumber);

    const detailRes = await getPenyesuaianDetail(
      new Request(`http://localhost/api/penyesuaian-stok/${created.id}`, {
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json();
    expect(detailBody.item.id).toBe(created.id);
  });

  it("posts multi-line Penyesuaian Stok atomically, syncing stok_gudang and global barang.sisa_stok", async () => {
    const createRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Koreksi stok gudang utama",
          items: [
            { barangId: barangAId, quantityDelta: "5.00" },
            { barangId: barangBId, quantityDelta: "-4.00" },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const doc = (await createRes.json()).item;

    const postRes = await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/post`, {
        method: "POST",
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(postRes.status).toBe(200);
    const posted = (await postRes.json()).item;
    expect(posted.status).toBe("SELESAI");
    expect(posted.postedAt).toBeTruthy();

    const db = getDb();
    // Verify mutasi_stok entries
    const mutasiRows = await db
      .select()
      .from(mutasiStok)
      .where(eq(mutasiStok.documentNumber, doc.documentNumber));
    expect(mutasiRows).toHaveLength(2);
    expect(mutasiRows.every((m) => m.type === "PENYESUAIAN")).toBe(true);
    expect(mutasiRows.every((m) => m.documentType === "ADJ")).toBe(true);
    expect(mutasiRows.every((m) => m.documentId === doc.id)).toBe(true);

    // Verify stok_gudang & global barang.sisa_stok sync
    // Barang A: Gudang Utama 15 + 5 = 20, Gudang Cabang 5 => global 25.00
    // Barang B: Gudang Utama 10 - 4 = 6 => global 6.00
    const [bA] = await db.select().from(barang).where(eq(barang.id, barangAId));
    const [bB] = await db.select().from(barang).where(eq(barang.id, barangBId));
    expect(bA?.sisaStok).toBe("25.00");
    expect(bB?.sisaStok).toBe("6.00");

    // Re-posting a SELESAI doc fails with 409
    const doublePostRes = await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/post`, {
        method: "POST",
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(doublePostRes.status).toBe(409);
  });

  it("rejects posting atomically if any line would result in negative Sisa Stok", async () => {
    const createRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Tes stok negatif",
          items: [
            { barangId: barangAId, quantityDelta: "5.00" }, // valid
            { barangId: barangBId, quantityDelta: "-12.00" }, // 10 - 12 = -2 -> fail!
          ],
        }),
      })
    );
    const doc = (await createRes.json()).item;

    const postRes = await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/post`, {
        method: "POST",
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(postRes.status).toBe(409);

    // Zero mutasi rows written, stok unchanged, status still DRAFT
    const db = getDb();
    const mutasiRows = await db
      .select()
      .from(mutasiStok)
      .where(eq(mutasiStok.documentNumber, doc.documentNumber));
    expect(mutasiRows).toHaveLength(0);

    const [bA] = await db.select().from(barang).where(eq(barang.id, barangAId));
    const [bB] = await db.select().from(barang).where(eq(barang.id, barangBId));
    expect(bA?.sisaStok).toBe("20.00");
    expect(bB?.sisaStok).toBe("10.00");
  });

  it("cancels a Draft without ledger impact and never reuses its Nomor Dokumen", async () => {
    const res1 = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Draft dibatalkan",
          items: [{ barangId: barangAId, quantityDelta: "2.00" }],
        }),
      })
    );
    const doc1 = (await res1.json()).item;

    const cancelRes = await postPenyesuaianCancel(
      new Request(`http://localhost/api/penyesuaian-stok/${doc1.id}/cancel`, {
        method: "POST",
        headers: { cookie: managerCookie },
      }),
      { params: Promise.resolve({ id: String(doc1.id) }) }
    );
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).item.status).toBe("DIBATALKAN");

    // Next document gets a new sequential Nomor Dokumen
    const res2 = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Draft berikutnya",
          items: [{ barangId: barangAId, quantityDelta: "1.00" }],
        }),
      })
    );
    const doc2 = (await res2.json()).item;
    expect(doc2.documentNumber).not.toBe(doc1.documentNumber);
  });

  it("executes atomic document-level VOID with mandatory voidNote, rejects double VOID, and rejects VOID if balance would go negative", async () => {
    // 1. Create and post a 2-line document (+5 A, -3 B)
    const createRes = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Penyesuaian untuk VOID",
          items: [
            { barangId: barangAId, quantityDelta: "5.00" },
            { barangId: barangBId, quantityDelta: "-3.00" },
          ],
        }),
      })
    );
    const doc = (await createRes.json()).item;
    await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/post`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );

    // Reject VOID without voidNote (400)
    const missingNoteRes = await postPenyesuaianVoid(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ voidNote: "   " }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(missingNoteRes.status).toBe(400);

    // Reject VOID for Manajer Gudang (no mutasi_stok:void permission -> 403)
    const forbiddenVoidRes = await postPenyesuaianVoid(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: managerCookie },
        body: JSON.stringify({ voidNote: "Coba void tanpa izin" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(forbiddenVoidRes.status).toBe(403);

    // Successful VOID by Admin (has mutasi_stok:void)
    const voidRes = await postPenyesuaianVoid(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ voidNote: "Salah pilih gudang" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(voidRes.status).toBe(200);
    const voided = (await voidRes.json()).item;
    expect(voided.status).toBe("VOID");
    expect(voided.voidNote).toBe("Salah pilih gudang");

    // Balances restored to original (A: 20.00 global, B: 10.00 global)
    const db = getDb();
    const [bA] = await db.select().from(barang).where(eq(barang.id, barangAId));
    const [bB] = await db.select().from(barang).where(eq(barang.id, barangBId));
    expect(bA?.sisaStok).toBe("20.00");
    expect(bB?.sisaStok).toBe("10.00");

    // Double VOID rejected (409)
    const doubleVoidRes = await postPenyesuaianVoid(
      new Request(`http://localhost/api/penyesuaian-stok/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ voidNote: "Void kedua" }),
      }),
      { params: Promise.resolve({ id: String(doc.id) }) }
    );
    expect(doubleVoidRes.status).toBe(409);

    // Atomic VOID rejection when reversal would drive stock negative:
    // Post +10 A, then post -22 A (leaving 3 in Gudang Utama), then try VOID on +10 A (-10 would yield -7)
    const docAdd = (
      await (
        await postPenyesuaianCreate(
          new Request("http://localhost/api/penyesuaian-stok", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: adminCookie },
            body: JSON.stringify({
              gudangId: gudangUtamaId,
              reasonId: activeReasonId,
              note: "Tambah 10 A",
              items: [{ barangId: barangAId, quantityDelta: "10.00" }],
            }),
          })
        )
      ).json()
    ).item;
    await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${docAdd.id}/post`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(docAdd.id) }) }
    );

    const docSub = (
      await (
        await postPenyesuaianCreate(
          new Request("http://localhost/api/penyesuaian-stok", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: adminCookie },
            body: JSON.stringify({
              gudangId: gudangUtamaId,
              reasonId: activeReasonId,
              note: "Kurangi 22 A",
              items: [{ barangId: barangAId, quantityDelta: "-22.00" }],
            }),
          })
        )
      ).json()
    ).item;
    await postPenyesuaianPost(
      new Request(`http://localhost/api/penyesuaian-stok/${docSub.id}/post`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(docSub.id) }) }
    );

    const negVoidRes = await postPenyesuaianVoid(
      new Request(`http://localhost/api/penyesuaian-stok/${docAdd.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ voidNote: "Void akan negatif" }),
      }),
      { params: Promise.resolve({ id: String(docAdd.id) }) }
    );
    expect(negVoidRes.status).toBe(409);

    // Status remains SELESAI
    const checkRes = await getPenyesuaianDetail(
      new Request(`http://localhost/api/penyesuaian-stok/${docAdd.id}`, {
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(docAdd.id) }) }
    );
    expect((await checkRes.json()).item.status).toBe("SELESAI");
  });

  it("enforces RBAC permissions for view, create, and void across roles", async () => {
    // Staf Gudang & Pemantau do not have penyesuaian_stok:view or :create -> 403
    const staffList = await getPenyesuaianList(
      new Request("http://localhost/api/penyesuaian-stok", {
        headers: { cookie: staffCookie },
      })
    );
    expect(staffList.status).toBe(403);

    const viewerList = await getPenyesuaianList(
      new Request("http://localhost/api/penyesuaian-stok", {
        headers: { cookie: viewerCookie },
      })
    );
    expect(viewerList.status).toBe(403);

    const staffCreate = await postPenyesuaianCreate(
      new Request("http://localhost/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: staffCookie },
        body: JSON.stringify({
          gudangId: gudangUtamaId,
          reasonId: activeReasonId,
          note: "Staf coba buat",
          items: [{ barangId: barangAId, quantityDelta: "1" }],
        }),
      })
    );
    expect(staffCreate.status).toBe(403);
  });
});
