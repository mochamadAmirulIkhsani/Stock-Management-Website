import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  kategori,
  mutasiStok,
  pemasok,
  persetujuanHistory,
  persetujuanRequests,
  pesananPembelian,
  pesananPembelianItems,
  roles,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as gudangGet } from "@/app/api/gudang/route";
import { POST as pemasokPost } from "@/app/api/pemasok/route";
import { GET as pembelianSettingsGet } from "@/app/api/pengaturan/pembelian/route";
import { GET as inventarisSettingsGet } from "@/app/api/pengaturan/inventaris/route";
import { POST as prPost } from "@/app/api/permintaan-pembelian/route";
import { POST as prSubmitPost } from "@/app/api/permintaan-pembelian/[id]/submit/route";
import { POST as poPost } from "@/app/api/pesanan-pembelian/route";
import { POST as poSubmitPost } from "@/app/api/pesanan-pembelian/[id]/submit/route";
import { POST as approvePost } from "@/app/api/persetujuan/[id]/approve/route";
import { POST as barangMasukPost } from "@/app/api/barang-masuk/route";
import { POST as barangMasukPostAction } from "@/app/api/barang-masuk/[id]/post/route";
import { POST as returPost } from "@/app/api/retur-pembelian/route";
import { POST as returPostAction } from "@/app/api/retur-pembelian/[id]/post/route";
import { GET as searchGet } from "@/app/api/search/route";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";

async function applyMigrationsUpTo(testDb: TestDatabase, maxIdx: number) {
  const drizzleDir = path.resolve(process.cwd(), "drizzle");
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8")
  ) as { entries: Array<{ idx: number; tag: string; when: number }> };

  await testDb.pool.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await testDb.pool.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const entries = journal.entries.filter((entry) => entry.idx <= maxIdx);
  for (const entry of entries) {
    const sqlPath = path.join(drizzleDir, `${entry.tag}.sql`);
    const content = fs.readFileSync(sqlPath, "utf8");
    const statements = content
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await testDb.pool.query(stmt);
    }
    await testDb.pool.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
      [entry.tag, entry.when]
    );
  }
}

function extractCookiePair(res: Response): string {
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0] ?? "";
}

async function verifyPostUpgradeM4Invariants(
  testDb: TestDatabase,
  adminCookie: string,
  expectedBarangId: number,
  existingPemasokId?: number
) {
  // 1. Verify RETUR_PEMBELIAN enum exists on mutasi_type
  const enumRes = await testDb.pool.query<{ enumlabel: string }>(`
    SELECT e.enumlabel
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'mutasi_type'
  `);
  const enumLabels = enumRes.rows.map((r) => r.enumlabel);
  expect(enumLabels).toContain("RETUR_PEMBELIAN");

  // 2. Verify default purchasing & inventory approval settings seeded idempotently
  const pembRes = await pembelianSettingsGet(
    new Request("http://localhost:3000/api/pengaturan/pembelian", {
      headers: { cookie: adminCookie },
    })
  );
  expect(pembRes.status).toBe(200);
  const pembSettings = await pembRes.json();
  expect(pembSettings).toMatchObject({
    defaultPpnPercent: 11,
    defaultPaymentTermsDays: 30,
    requirePrApproval: true,
    requirePoApproval: true,
    poApprovalThresholdIdr: 0,
    overduePoGraceDays: 0,
  });

  const invRes = await inventarisSettingsGet(
    new Request("http://localhost:3000/api/pengaturan/inventaris", {
      headers: { cookie: adminCookie },
    })
  );
  expect(invRes.status).toBe(200);
  const invSettings = (await invRes.json()).settings;
  expect(invSettings).toMatchObject({
    requireAdjApproval: true,
    requireOpnameApproval: true,
    requireTransferApproval: false,
    requireOutboundApproval: false,
    outboundApprovalThresholdIdr: 0,
  });

  // 3. Exercise full post-upgrade M4 cycle: PR -> Approve -> PO -> Approve -> PO-linked INB -> RET -> Global Search
  const gudangRes = await gudangGet(
    new Request("http://localhost:3000/api/gudang", {
      headers: { cookie: adminCookie },
    })
  );
  const gudangUtama = (await gudangRes.json()).items.find(
    (g: { isDefault: boolean }) => g.isDefault
  );
  expect(gudangUtama).toBeDefined();

  let pemasokId = existingPemasokId;
  if (!pemasokId) {
    const supRes = await pemasokPost(
      new Request("http://localhost:3000/api/pemasok", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({ namaPemasok: "PT Pemasok Upgrade M4" }),
      })
    );
    expect(supRes.status).toBe(201);
    pemasokId = (await supRes.json()).item.id;
  }

  // Create & submit PR
  const prCreateRes = await prPost(
    new Request("http://localhost:3000/api/permintaan-pembelian", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        suggestedPemasokId: pemasokId,
        notes: "PR pasca upgrade M4",
        items: [
          {
            barangId: expectedBarangId,
            quantityRequested: "10.00",
            estimatedUnitPrice: "20000",
          },
        ],
      }),
    })
  );
  expect(prCreateRes.status).toBe(201);
  const prDoc = (await prCreateRes.json()).item;
  expect(prDoc.documentNumber).toMatch(/^PR-/);
  const prItemId = prDoc.items[0].id;

  const prSubmitRes = await prSubmitPost(
    new Request(
      `http://localhost:3000/api/permintaan-pembelian/${prDoc.id}/submit`,
      { method: "POST", headers: { cookie: adminCookie } }
    ),
    { params: Promise.resolve({ id: String(prDoc.id) }) }
  );
  expect(prSubmitRes.status).toBe(200);
  const db = getDb();
  const [prReq] = await db
    .select()
    .from(persetujuanRequests)
    .where(eq(persetujuanRequests.documentNumber, prDoc.documentNumber));
  expect(prReq).toBeDefined();

  // Approve PR
  const prApproveRes = await approvePost(
    new Request(`http://localhost:3000/api/persetujuan/${prReq.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ note: "Disetujui pasca upgrade M4" }),
    }),
    { params: Promise.resolve({ id: String(prReq.id) }) }
  );
  expect(prApproveRes.status).toBe(200);

  // Convert PR -> PO, submit & approve PO
  const poCreateRes = await poPost(
    new Request("http://localhost:3000/api/pesanan-pembelian", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        pemasokId,
        gudangId: gudangUtama.id,
        expectedDate: "2026-12-31",
        paymentTermsDays: 30,
        ppnPercent: "11",
        notes: "PO pasca upgrade M4",
        items: [
          {
            barangId: expectedBarangId,
            quantityOrdered: "10.00",
            unitPrice: "20000",
            prConversions: [{ prItemId, quantity: "10.00" }],
          },
        ],
      }),
    })
  );
  expect(poCreateRes.status).toBe(201);
  const poDoc = (await poCreateRes.json()).item;
  expect(poDoc.documentNumber).toMatch(/^PO-/);
  const poItemId = poDoc.items[0].id;

  const poSubmitRes = await poSubmitPost(
    new Request(
      `http://localhost:3000/api/pesanan-pembelian/${poDoc.id}/submit`,
      { method: "POST", headers: { cookie: adminCookie } }
    ),
    { params: Promise.resolve({ id: String(poDoc.id) }) }
  );
  expect(poSubmitRes.status).toBe(200);
  const [poReq] = await db
    .select()
    .from(persetujuanRequests)
    .where(eq(persetujuanRequests.documentNumber, poDoc.documentNumber));
  expect(poReq).toBeDefined();

  const poApproveRes = await approvePost(
    new Request(`http://localhost:3000/api/persetujuan/${poReq.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ note: "PO disetujui pasca upgrade" }),
    }),
    { params: Promise.resolve({ id: String(poReq.id) }) }
  );
  expect(poApproveRes.status).toBe(200);

  // Receive 6 pcs via PO-linked INB
  const inbCreateRes = await barangMasukPost(
    new Request("http://localhost:3000/api/barang-masuk", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        sourceType: "PESANAN_PEMBELIAN",
        pesananPembelianId: poDoc.id,
        pemasokId,
        notes: "Penerimaan parsial PO pasca upgrade",
        items: [
          {
            barangId: expectedBarangId,
            pesananPembelianItemId: poItemId,
            quantity: "6.00",
            hargaBeliSatuan: "20000",
          },
        ],
      }),
    })
  );
  expect(inbCreateRes.status).toBe(201);
  const inbDoc = (await inbCreateRes.json()).item;
  const inbItemId = inbDoc.items[0].id;

  const inbPostRes = await barangMasukPostAction(
    new Request(`http://localhost:3000/api/barang-masuk/${inbDoc.id}/post`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(inbDoc.id) }) }
  );
  expect(inbPostRes.status).toBe(200);

  // Create & post RET (2 pcs) referencing INB -> emits RETUR_PEMBELIAN ledger row
  const retCreateRes = await returPost(
    new Request("http://localhost:3000/api/retur-pembelian", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        pemasokId,
        sourceType: "BARANG_MASUK",
        barangMasukId: inbDoc.id,
        reason: "RUSAK_SAAT_TERIMA",
        notes: "Retur pasca upgrade M4",
        items: [
          {
            barangId: expectedBarangId,
            barangMasukItemId: inbItemId,
            quantity: "2.00",
          },
        ],
      }),
    })
  );
  expect(retCreateRes.status).toBe(201);
  const retDoc = (await retCreateRes.json()).item;
  expect(retDoc.documentNumber).toMatch(/^RET-/);

  const retPostRes = await returPostAction(
    new Request(`http://localhost:3000/api/retur-pembelian/${retDoc.id}/post`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(retDoc.id) }) }
  );
  expect(retPostRes.status).toBe(200);

  const retMutasi = await db
    .select()
    .from(mutasiStok)
    .where(eq(mutasiStok.documentNumber, retDoc.documentNumber));
  expect(retMutasi).toHaveLength(1);
  expect(retMutasi[0].type).toBe("RETUR_PEMBELIAN");
  expect(retMutasi[0].quantityDelta).toBe("-2.00");

  // Verify Global Search finds PR, PO, and RET
  for (const [docNum, groupId, expectedHref] of [
    [
      prDoc.documentNumber,
      "permintaan_pembelian",
      `/pembelian/permintaan/${prDoc.id}`,
    ],
    [
      poDoc.documentNumber,
      "pesanan_pembelian",
      `/pembelian/pesanan/${poDoc.id}`,
    ],
    [
      retDoc.documentNumber,
      "retur_pembelian",
      `/pembelian/retur/${retDoc.id}`,
    ],
  ] as const) {
    const searchRes = await searchGet(
      new Request(
        `http://localhost:3000/api/search?q=${encodeURIComponent(docNum)}`,
        { headers: { cookie: adminCookie } }
      )
    );
    expect(searchRes.status).toBe(200);
    const groups = (await searchRes.json()).groups;
    expect(
      groups.find((g: { id: string }) => g.id === groupId)?.items[0]?.href
    ).toBe(expectedHref);
  }
}

describe("Milestone 4 Release Gate: Upgrade Drills (v1 -> M4, M3 -> M4) & Approval/PO Concurrency (#64)", () => {
  let activeDb: TestDatabase | null = null;

  afterEach(async () => {
    await closePool();
    delete process.env.DATABASE_URL;
    if (activeDb) {
      await activeDb.cleanup();
      activeDb = null;
    }
  });

  it("upgrades a populated v1 (0000..0004) Client Instance directly to M4 (0000..0019) with zero data loss and idempotency", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m4-v1-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 4);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, setup_completed_at)
       VALUES ('Toko Grosir v1 ke M4', '/api/uploads/v1-m4.png', 'Jl. Merdeka No. 1, Jakarta', NOW())`
    );

    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_m4_admin', 'v1-m4@drill.id', $1, 'ADMIN', true)
       RETURNING id`,
      [hashPassword("admin123")]
    );
    const adminId = adminRes.rows[0].id;

    const satPcs = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const katMinuman = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );

    const kopiRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-M4-KOPI', 'Kopi Bubuk v1 M4', $1, $2, '15.00', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES
         ($1, 'MASUK', '20.00', '20.00', 'Masuk awal v1', $2),
         ($1, 'KELUAR', '-5.00', '15.00', 'Keluar awal v1', $2)`,
      [kopiRes.rows[0].id, adminId]
    );

    // Run full M4 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    // Verify v1 rows preserved intact
    const histMutasi = await activeDb.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM mutasi_stok WHERE barang_id = $1`,
      [kopiRes.rows[0].id]
    );
    expect(Number(histMutasi.rows[0].count)).toBe(2);

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_m4_admin", password: "admin123" }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyPostUpgradeM4Invariants(
      activeDb,
      adminCookie,
      kopiRes.rows[0].id
    );
  });

  it("upgrades a populated M3 (0000..0015) Client Instance to M4 (0000..0019) with zero data loss and idempotency", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m4-m3-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 15);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, npwp, setup_completed_at)
       VALUES ('PT Distribusi M3 ke M4', '/api/uploads/m3-m4.png', 'Jl. Sudirman No. 12, Surabaya', '01.234.567.8-901.000', NOW())`
    );

    const superRole = await activeDb.pool.query<{ id: number }>(
      `SELECT id FROM roles WHERE slug = 'super_admin'`
    );
    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
       VALUES ('m3_m4_super', 'm3-m4@drill.id', 'Super M3', $1, $2, true)
       RETURNING id`,
      [hashPassword("SuperSandi123!"), superRole.rows[0].id]
    );
    const adminId = adminRes.rows[0].id;

    const defaultGudang = await activeDb.pool.query<{ id: number }>(
      `SELECT id FROM gudang WHERE is_default = true LIMIT 1`
    );
    const gudangUtamaId = defaultGudang.rows[0].id;

    const satPcs = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const katMinuman = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );
    const supRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO pemasok (kode_pemasok, nama_pemasok)
       VALUES ('SUP-M3-01', 'PT Pemasok Historis M3')
       RETURNING id`
    );
    const kopiRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('M3-M4-KOPI', 'Kopi Arabika M3', $1, $2, '10.00', '2.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO stok_gudang (gudang_id, barang_id, sisa_stok, stok_minimum, biaya_rata_rata, nilai_persediaan)
       VALUES ($1, $2, '10.00', '2.00', '18000.0000', '180000.00')`,
      [gudangUtamaId, kopiRes.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO barang_masuk (document_number, gudang_id, source_type, pemasok_id, status, created_by, posted_by, posted_at)
       VALUES ('INB-202611-0001', $1, 'LANGSUNG', $2, 'TERPOSTING', $3, $3, NOW())`,
      [gudangUtamaId, supRes.rows[0].id, adminId]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (gudang_id, barang_id, type, quantity_delta, resulting_balance, unit_cost, total_cost_delta, resulting_unit_cost, resulting_total_value, document_number, note, dibuat_oleh)
       VALUES ($1, $2, 'MASUK', '10.00', '10.00', '18000.0000', '180000.00', '18000.0000', '180000.00', 'INB-202611-0001', 'Historical M3 INB', $3)`,
      [gudangUtamaId, kopiRes.rows[0].id, adminId]
    );

    // Run full M4 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    // Verify M3 historical INB & MWA valuation preserved untouched
    const sgBefore = await activeDb.pool.query<{
      sisa_stok: string;
      biaya_rata_rata: string;
      nilai_persediaan: string;
    }>(
      `SELECT sisa_stok::text, biaya_rata_rata::text, nilai_persediaan::text
       FROM stok_gudang WHERE barang_id = $1`,
      [kopiRes.rows[0].id]
    );
    expect(sgBefore.rows[0]).toEqual({
      sisa_stok: "10.00",
      biaya_rata_rata: "18000.0000",
      nilai_persediaan: "180000.00",
    });

    const inbBefore = await activeDb.pool.query<{
      document_number: string;
      pesanan_pembelian_id: number | null;
    }>(
      `SELECT document_number, pesanan_pembelian_id FROM barang_masuk WHERE document_number = 'INB-202611-0001'`
    );
    expect(inbBefore.rows).toHaveLength(1);
    expect(inbBefore.rows[0].pesanan_pembelian_id).toBeNull();

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identifier: "m3_m4_super",
          password: "SuperSandi123!",
        }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyPostUpgradeM4Invariants(
      activeDb,
      adminCookie,
      kopiRes.rows[0].id,
      supRes.rows[0].id
    );
  });

  it("handles parallel approval decisions and parallel PO-linked receiving without deadlocks, double-approval, or over-receiving", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m4-concurrency-drill-secret";
    await runMigrations(activeDb.connectionString);

    const db = getDb();
    await db.insert(storeSettings).values({
      businessName: "Toko Concurrency M4",
      setupCompletedAt: new Date(),
    });

    const allRoles = await db.select().from(roles);
    const superAdminRole = allRoles.find((r) => r.slug === "super_admin")!;
    const adminRole = allRoles.find((r) => r.slug === "admin")!;
    const purchasingRole = allRoles.find((r) => r.slug === "purchasing_staff")!;

    const [maker, approver1, approver2] = await db
      .insert(users)
      .values([
        {
          username: "conc_maker",
          email: "maker@drill.id",
          namaLengkap: "Maker Pembelian",
          passwordHash: hashPassword("MakerSandi123!"),
          roleId: purchasingRole.id,
          isActive: true,
        },
        {
          username: "conc_approver_1",
          email: "approver1@drill.id",
          namaLengkap: "Approver Satu",
          passwordHash: hashPassword("SuperSandi123!"),
          roleId: superAdminRole.id,
          isActive: true,
        },
        {
          username: "conc_approver_2",
          email: "approver2@drill.id",
          namaLengkap: "Approver Dua",
          passwordHash: hashPassword("AdminSandi123!"),
          roleId: adminRole.id,
          isActive: true,
        },
      ])
      .returning();

    const makerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(maker.id, maker.sessionVersion)}`;
    const cookie1 = `${SESSION_COOKIE_NAME}=${createSessionToken(approver1.id, approver1.sessionVersion)}`;
    const cookie2 = `${SESSION_COOKIE_NAME}=${createSessionToken(approver2.id, approver2.sessionVersion)}`;

    const [satPcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [kat] = await db.insert(kategori).values({ name: "Umum" }).returning();
    const [item] = await db
      .insert(barang)
      .values({
        kodeSku: "CONC-M4-001",
        namaBarang: "Barang Konkurensi M4",
        kategoriId: kat.id,
        satuanId: satPcs.id,
        sisaStok: "0.00",
        stokMinimum: "0.00",
        isArchived: false,
      })
      .returning();

    const [gdgUtama] = await db.select().from(gudang).limit(1);
    const [sup] = await db
      .insert(pemasok)
      .values({ kodePemasok: "SUP-CONC-M4", namaPemasok: "Pemasok Konkurensi M4" })
      .returning();

    // 1. Create & submit a PO for 20 pcs (by maker so both approvers are eligible under maker-checker)
    const poCreateRes = await poPost(
      new Request("http://localhost:3000/api/pesanan-pembelian", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: makerCookie },
        body: JSON.stringify({
          pemasokId: sup.id,
          gudangId: gdgUtama.id,
          expectedDate: "2026-12-31",
          paymentTermsDays: 30,
          ppnPercent: "11",
          notes: "PO uji konkurensi",
          items: [
            {
              barangId: item.id,
              quantityOrdered: "20.00",
              unitPrice: "15000",
            },
          ],
        }),
      })
    );
    expect(poCreateRes.status).toBe(201);
    const poDoc = (await poCreateRes.json()).item;
    const poItemId = poDoc.items[0].id;

    const poSubmitRes = await poSubmitPost(
      new Request(
        `http://localhost:3000/api/pesanan-pembelian/${poDoc.id}/submit`,
        { method: "POST", headers: { cookie: makerCookie } }
      ),
      { params: Promise.resolve({ id: String(poDoc.id) }) }
    );
    expect(poSubmitRes.status).toBe(200);

    const [poReq] = await db
      .select()
      .from(persetujuanRequests)
      .where(eq(persetujuanRequests.documentNumber, poDoc.documentNumber));
    expect(poReq).toBeDefined();

    // Fire 2 simultaneous approval requests from 2 different approvers
    const approvalResults = await Promise.all([
      approvePost(
        new Request(`http://localhost:3000/api/persetujuan/${poReq.id}/approve`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: cookie1 },
          body: JSON.stringify({ note: "Approve oleh approver 1" }),
        }),
        { params: Promise.resolve({ id: String(poReq.id) }) }
      ).then((r) => r.status),
      approvePost(
        new Request(`http://localhost:3000/api/persetujuan/${poReq.id}/approve`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: cookie2 },
          body: JSON.stringify({ note: "Approve oleh approver 2" }),
        }),
        { params: Promise.resolve({ id: String(poReq.id) }) }
      ).then((r) => r.status),
    ]);

    expect(approvalResults).not.toContain(500);
    expect(approvalResults.filter((s) => s === 200)).toHaveLength(1);
    expect(
      approvalResults.filter((s) => s === 409 || s === 400)
    ).toHaveLength(1);

    const historyRows = await db
      .select()
      .from(persetujuanHistory)
      .where(eq(persetujuanHistory.requestId, poReq.id));
    expect(
      historyRows.filter((h) => h.action === "DISETUJUI")
    ).toHaveLength(1);

    const [poAfterApprove] = await db
      .select()
      .from(pesananPembelian)
      .where(eq(pesananPembelian.id, poDoc.id));
    expect(poAfterApprove.status).toBe("DITERBITKAN");

    // 2. Prepare 3 DRAFT PO-linked INBs each for 10 pcs (total 30 > 20 ordered)
    const inbDraftIds: number[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await barangMasukPost(
        new Request("http://localhost:3000/api/barang-masuk", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: cookie1 },
          body: JSON.stringify({
            gudangId: gdgUtama.id,
            sourceType: "PESANAN_PEMBELIAN",
            pesananPembelianId: poDoc.id,
            pemasokId: sup.id,
            notes: `Concurrent PO INB #${i + 1}`,
            items: [
              {
                barangId: item.id,
                pesananPembelianItemId: poItemId,
                quantity: "10.00",
                hargaBeliSatuan: "15000",
              },
            ],
          }),
        })
      );
      expect(res.status).toBe(201);
      inbDraftIds.push((await res.json()).item.id);
    }

    // Fire all 3 PO receiving posts in parallel
    const receiveResults = await Promise.all(
      inbDraftIds.map((id) =>
        barangMasukPostAction(
          new Request(`http://localhost:3000/api/barang-masuk/${id}/post`, {
            method: "POST",
            headers: { cookie: cookie1 },
          }),
          { params: Promise.resolve({ id: String(id) }) }
        ).then((r) => r.status)
      )
    );

    expect(receiveResults).not.toContain(500);
    expect(receiveResults.filter((s) => s === 200)).toHaveLength(2);
    expect(
      receiveResults.filter((s) => s === 409 || s === 400)
    ).toHaveLength(1);

    const [poItemFinal] = await db
      .select()
      .from(pesananPembelianItems)
      .where(eq(pesananPembelianItems.id, poItemId));
    expect(poItemFinal.quantityReceived).toBe("20.00");

    const [poFinal] = await db
      .select()
      .from(pesananPembelian)
      .where(eq(pesananPembelian.id, poDoc.id));
    expect(poFinal.status).toBe("SELESAI");

    const [sgFinal] = await db.select().from(stokGudang);
    expect(sgFinal.sisaStok).toBe("20.00");
  });
});
