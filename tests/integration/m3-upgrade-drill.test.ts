import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  barang,
  gudang,
  kategori,
  pelanggan,
  pemasok,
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
import { POST as pelangganPost } from "@/app/api/pelanggan/route";
import { GET as valuasiGet } from "@/app/api/valuasi-stok/route";
import { POST as revaluasiPost } from "@/app/api/valuasi-stok/revaluasi/route";
import { POST as barangMasukPost } from "@/app/api/barang-masuk/route";
import { POST as barangMasukPostAction } from "@/app/api/barang-masuk/[id]/post/route";
import { GET as riwayatMasukGet } from "@/app/api/barang-masuk/riwayat/route";
import { POST as barangKeluarPost } from "@/app/api/barang-keluar/route";
import { POST as barangKeluarPostAction } from "@/app/api/barang-keluar/[id]/post/route";
import { GET as riwayatKeluarGet } from "@/app/api/barang-keluar/riwayat/route";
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

async function verifyPostUpgradeM3Invariants(
  testDb: TestDatabase,
  adminCookie: string,
  expectedKopiId: number,
  expectedBerasId: number,
  expectedLegacyCount: number
) {
  // 1. All legacy mutasi_stok rows MUST keep the 4 valuation snapshot columns NULL
  const legacyMutasi = await testDb.pool.query<{
    id: number;
    type: string;
    unit_cost: string | null;
    total_cost_delta: string | null;
    resulting_unit_cost: string | null;
    resulting_total_value: string | null;
    document_number: string | null;
  }>(`
    SELECT
      id,
      type,
      unit_cost::text,
      total_cost_delta::text,
      resulting_unit_cost::text,
      resulting_total_value::text,
      document_number
    FROM mutasi_stok
    ORDER BY id
  `);
  expect(legacyMutasi.rows).toHaveLength(expectedLegacyCount);
  for (const row of legacyMutasi.rows) {
    expect(row.unit_cost).toBeNull();
    expect(row.total_cost_delta).toBeNull();
    expect(row.resulting_unit_cost).toBeNull();
    expect(row.resulting_total_value).toBeNull();
    expect(row.document_number).toBeNull();
  }

  // 2. Legacy MASUK rows appear as Legacy v1 in /api/barang-masuk/riwayat
  const riwayatInRes = await riwayatMasukGet(
    new Request("http://localhost:3000/api/barang-masuk/riwayat", {
      headers: { cookie: adminCookie },
    })
  );
  expect(riwayatInRes.status).toBe(200);
  const riwayatInData = await riwayatInRes.json();
  expect(riwayatInData.items.length).toBeGreaterThanOrEqual(2);
  for (const row of riwayatInData.items) {
    expect(row.isLegacyV1).toBe(true);
    expect(row.documentNumber).toBeNull();
  }

  // 3. Legacy KELUAR rows appear as Legacy v1 in /api/barang-keluar/riwayat
  const riwayatOutRes = await riwayatKeluarGet(
    new Request("http://localhost:3000/api/barang-keluar/riwayat", {
      headers: { cookie: adminCookie },
    })
  );
  expect(riwayatOutRes.status).toBe(200);
  const riwayatOutData = await riwayatOutRes.json();
  expect(riwayatOutData.items.length).toBeGreaterThanOrEqual(1);
  for (const row of riwayatOutData.items) {
    expect(row.isLegacyV1).toBe(true);
    expect(row.documentNumber).toBeNull();
  }

  // 4. Active stok_gudang rows initialize to biaya_rata_rata = 0.0000, nilai_persediaan = 0.00
  const sgRows = await testDb.pool.query<{
    barang_id: number;
    sisa_stok: string;
    biaya_rata_rata: string;
    nilai_persediaan: string;
  }>(`
    SELECT
      barang_id,
      sisa_stok::text,
      biaya_rata_rata::text,
      nilai_persediaan::text
    FROM stok_gudang
    WHERE sisa_stok > 0
  `);
  expect(sgRows.rows.length).toBeGreaterThanOrEqual(2);
  for (const sg of sgRows.rows) {
    expect(sg.biaya_rata_rata).toBe("0.0000");
    expect(sg.nilai_persediaan).toBe("0.00");
  }

  // 5. /api/valuasi-stok reports "Biaya Belum Diatur" (isCostUnset: true) for active zero-cost stock
  const valRes = await valuasiGet(
    new Request("http://localhost:3000/api/valuasi-stok", {
      headers: { cookie: adminCookie },
    })
  );
  expect(valRes.status).toBe(200);
  const valData = await valRes.json();
  expect(valData.summary.totalNilaiPersediaan).toBe("0.00");
  expect(valData.summary.totalBiayaBelumDiatur).toBeGreaterThanOrEqual(2);
  const kopiVal = valData.items.find(
    (item: { barangId: number }) => item.barangId === expectedKopiId
  );
  const berasVal = valData.items.find(
    (item: { barangId: number }) => item.barangId === expectedBerasId
  );
  expect(kopiVal?.isCostUnset).toBe(true);
  expect(kopiVal?.biayaRataRata).toBe("0.0000");
  expect(berasVal?.isCostUnset).toBe(true);
  expect(berasVal?.biayaRataRata).toBe("0.0000");

  // 6. Exercise post-upgrade M3 operations: Revaluasi Biaya, INB, OUT, and Global Search
  const gudangRes = await gudangGet(
    new Request("http://localhost:3000/api/gudang", {
      headers: { cookie: adminCookie },
    })
  );
  const gudangUtama = (await gudangRes.json()).items.find(
    (g: { isDefault: boolean }) => g.isDefault
  );
  expect(gudangUtama).toBeDefined();

  // Revalue Kopi in Gudang Utama to Rp 20.000
  const revalRes = await revaluasiPost(
    new Request("http://localhost:3000/api/valuasi-stok/revaluasi", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        barangId: expectedKopiId,
        newUnitCost: "20000",
        note: "Penetapan biaya awal pasca upgrade M3",
      }),
    })
  );
  expect(revalRes.status).toBe(201);

  // Create Pemasok & Pelanggan, then create + post INB and OUT documents
  const supRes = await pemasokPost(
    new Request("http://localhost:3000/api/pemasok", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ namaPemasok: "PT Pemasok Upgrade M3" }),
    })
  );
  expect(supRes.status).toBe(201);
  const supId = (await supRes.json()).item.id;

  const cusRes = await pelangganPost(
    new Request("http://localhost:3000/api/pelanggan", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        namaPelanggan: "CV Pelanggan Upgrade M3",
        tipePelanggan: "GROSIR",
      }),
    })
  );
  expect(cusRes.status).toBe(201);
  const cusId = (await cusRes.json()).item.id;

  const inbCreateRes = await barangMasukPost(
    new Request("http://localhost:3000/api/barang-masuk", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        pemasokId: supId,
        notes: "Penerimaan M3 pasca upgrade",
        items: [
          {
            barangId: expectedKopiId,
            quantity: "10.00",
            hargaBeliSatuan: "25000",
          },
        ],
      }),
    })
  );
  expect(inbCreateRes.status).toBe(201);
  const inbDoc = (await inbCreateRes.json()).item;
  expect(inbDoc.documentNumber).toMatch(/^INB-/);

  const inbPostRes = await barangMasukPostAction(
    new Request(`http://localhost:3000/api/barang-masuk/${inbDoc.id}/post`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(inbDoc.id) }) }
  );
  expect(inbPostRes.status).toBe(200);

  const outCreateRes = await barangKeluarPost(
    new Request("http://localhost:3000/api/barang-keluar", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        reason: "PENJUALAN",
        pelangganId: cusId,
        notes: "Pengeluaran M3 pasca upgrade",
        items: [
          {
            barangId: expectedKopiId,
            quantity: "5.00",
            hargaJualSatuan: "35000",
          },
        ],
      }),
    })
  );
  expect(outCreateRes.status).toBe(201);
  const outDoc = (await outCreateRes.json()).item;
  expect(outDoc.documentNumber).toMatch(/^OUT-/);

  const outPostRes = await barangKeluarPostAction(
    new Request(`http://localhost:3000/api/barang-keluar/${outDoc.id}/post`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(outDoc.id) }) }
  );
  expect(outPostRes.status).toBe(200);

  // Verify Global Search finds both newly posted INB and OUT documents
  const searchInb = await searchGet(
    new Request(
      `http://localhost:3000/api/search?q=${encodeURIComponent(inbDoc.documentNumber)}`,
      { headers: { cookie: adminCookie } }
    )
  );
  expect(searchInb.status).toBe(200);
  const inbGroups = (await searchInb.json()).groups;
  expect(
    inbGroups.find((g: { id: string }) => g.id === "barang_masuk")?.items[0]?.href
  ).toBe(`/barang-masuk/${inbDoc.id}`);

  const searchOut = await searchGet(
    new Request(
      `http://localhost:3000/api/search?q=${encodeURIComponent(outDoc.documentNumber)}`,
      { headers: { cookie: adminCookie } }
    )
  );
  expect(searchOut.status).toBe(200);
  const outGroups = (await searchOut.json()).groups;
  expect(
    outGroups.find((g: { id: string }) => g.id === "barang_keluar")?.items[0]?.href
  ).toBe(`/barang-keluar/${outDoc.id}`);
}

describe("Milestone 3 Release Gate: Upgrade Drills (v1 -> M3, M2 -> M3) & INB/OUT Concurrency (#56)", () => {
  let activeDb: TestDatabase | null = null;

  afterEach(async () => {
    await closePool();
    delete process.env.DATABASE_URL;
    if (activeDb) {
      await activeDb.cleanup();
      activeDb = null;
    }
  });

  it("upgrades a populated v1 (0000..0004) Client Instance directly to M3 (0000..0015) with zero data loss and idempotency", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m3-v1-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 4);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, setup_completed_at)
       VALUES ('Toko Grosir v1 ke M3', '/api/uploads/v1-m3.png', 'Jl. Merdeka No. 1, Jakarta', NOW())`
    );

    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_m3_admin', 'v1-m3@drill.id', $1, 'ADMIN', true)
       RETURNING id`,
      [hashPassword("admin123")]
    );
    const adminId = adminRes.rows[0].id;

    const satPcs = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    const satDus = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('dus') RETURNING id`
    );
    const katMinuman = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );

    const kopiRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-M3-KOPI', 'Kopi Bubuk v1 M3', $1, $2, '18.50', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );
    const berasRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-M3-BERAS', 'Beras Premium v1 M3', $1, $2, '4.00', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satDus.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES
         ($1, 'MASUK', '20.00', '20.00', 'Masuk awal v1', $3),
         ($1, 'KELUAR', '-1.50', '18.50', 'Keluar awal v1', $3),
         ($2, 'MASUK', '4.00', '4.00', 'Masuk beras v1', $3)`,
      [kopiRes.rows[0].id, berasRes.rows[0].id, adminId]
    );

    // Run full M3 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_m3_admin", password: "admin123" }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyPostUpgradeM3Invariants(
      activeDb,
      adminCookie,
      kopiRes.rows[0].id,
      berasRes.rows[0].id,
      3
    );
  });

  it("upgrades a populated M2 (0000..0012) Client Instance to M3 (0000..0015) with zero data loss and idempotency", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m3-m2-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 12);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, npwp, setup_completed_at)
       VALUES ('PT Distribusi M2 ke M3', '/api/uploads/m2-m3.png', 'Jl. Sudirman No. 12, Surabaya', '01.234.567.8-901.000', NOW())`
    );

    const superRole = await activeDb.pool.query<{ id: number }>(
      `SELECT id FROM roles WHERE slug = 'super_admin'`
    );
    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
       VALUES ('m2_m3_super', 'm2-m3@drill.id', 'Super M2', $1, $2, true)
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
    const satDus = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('dus') RETURNING id`
    );
    const katMinuman = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO kategori (name) VALUES ('Minuman') RETURNING id`
    );

    const kopiRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('M2-M3-KOPI', 'Kopi Arabika M2', $1, $2, '18.50', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );
    const berasRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('M2-M3-BERAS', 'Beras Pandan M2', $1, $2, '6.00', '2.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satDus.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO stok_gudang (gudang_id, barang_id, sisa_stok, stok_minimum)
       VALUES
         ($1, $2, '18.50', '5.00'),
         ($1, $3, '6.00', '2.00')`,
      [gudangUtamaId, kopiRes.rows[0].id, berasRes.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (gudang_id, barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES
         ($1, $2, 'MASUK', '20.00', '20.00', 'Masuk M2 legacy', $4),
         ($1, $2, 'KELUAR', '-1.50', '18.50', 'Keluar M2 legacy', $4),
         ($1, $3, 'MASUK', '6.00', '6.00', 'Masuk beras M2 legacy', $4)`,
      [gudangUtamaId, kopiRes.rows[0].id, berasRes.rows[0].id, adminId]
    );

    // Run full M3 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identifier: "m2_m3_super",
          password: "SuperSandi123!",
        }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyPostUpgradeM3Invariants(
      activeDb,
      adminCookie,
      kopiRes.rows[0].id,
      berasRes.rows[0].id,
      3
    );
  });

  it("handles parallel INB and OUT posting on the same (gudang_id, barang_id) without deadlocks or negative balances", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m3-concurrency-drill-secret";
    await runMigrations(activeDb.connectionString);

    const db = getDb();
    await db.insert(storeSettings).values({
      businessName: "Toko Concurrency M3",
      setupCompletedAt: new Date(),
    });

    const [superRole] = await db.select().from(roles).limit(10);
    const superAdminRole = (await db.select().from(roles)).find(
      (r) => r.slug === "super_admin"
    )!;
    expect(superRole).toBeDefined();

    const [admin] = await db
      .insert(users)
      .values({
        username: "conc_admin",
        email: "conc@drill.id",
        namaLengkap: "Admin Concurrency",
        passwordHash: hashPassword("SuperSandi123!"),
        roleId: superAdminRole.id,
        isActive: true,
      })
      .returning();

    const adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(admin.id, admin.sessionVersion)}`;

    const [satPcs] = await db.insert(satuan).values({ name: "pcs" }).returning();
    const [kat] = await db.insert(kategori).values({ name: "Umum" }).returning();
    const [item] = await db
      .insert(barang)
      .values({
        kodeSku: "CONC-001",
        namaBarang: "Barang Uji Konkurensi",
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
      .values({ kodePemasok: "SUP-CONC", namaPemasok: "Pemasok Concurrency" })
      .returning();
    const [cus] = await db
      .insert(pelanggan)
      .values({
        kodePelanggan: "CUS-CONC",
        namaPelanggan: "Pelanggan Concurrency",
        tipePelanggan: "GROSIR",
      })
      .returning();

    // Seed initial stock: 50.00 pcs @ Rp 10.000 via posted INB
    const initInbRes = await barangMasukPost(
      new Request("http://localhost:3000/api/barang-masuk", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: adminCookie },
        body: JSON.stringify({
          gudangId: gdgUtama.id,
          pemasokId: sup.id,
          items: [
            { barangId: item.id, quantity: "50.00", hargaBeliSatuan: "10000" },
          ],
        }),
      })
    );
    expect(initInbRes.status).toBe(201);
    const initInb = (await initInbRes.json()).item;
    const initPostRes = await barangMasukPostAction(
      new Request(`http://localhost:3000/api/barang-masuk/${initInb.id}/post`, {
        method: "POST",
        headers: { cookie: adminCookie },
      }),
      { params: Promise.resolve({ id: String(initInb.id) }) }
    );
    expect(initPostRes.status).toBe(200);

    // Prepare 4 DRAFT INB (+10 each = +40) and 7 DRAFT OUT (-15 each = -105, exceeds max 90)
    const inbDraftIds: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await barangMasukPost(
        new Request("http://localhost:3000/api/barang-masuk", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: adminCookie },
          body: JSON.stringify({
            gudangId: gdgUtama.id,
            pemasokId: sup.id,
            notes: `Concurrent INB #${i + 1}`,
            items: [
              { barangId: item.id, quantity: "10.00", hargaBeliSatuan: "12000" },
            ],
          }),
        })
      );
      expect(res.status).toBe(201);
      inbDraftIds.push((await res.json()).item.id);
    }

    const outDraftIds: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await barangKeluarPost(
        new Request("http://localhost:3000/api/barang-keluar", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: adminCookie },
          body: JSON.stringify({
            gudangId: gdgUtama.id,
            reason: "PENJUALAN",
            pelangganId: cus.id,
            notes: `Concurrent OUT #${i + 1}`,
            items: [
              { barangId: item.id, quantity: "15.00", hargaJualSatuan: "20000" },
            ],
          }),
        })
      );
      expect(res.status).toBe(201);
      outDraftIds.push((await res.json()).item.id);
    }

    // Fire all 11 postings in parallel on the exact same (gudang_id, barang_id)
    const tasks: Array<Promise<{ kind: "INB" | "OUT"; status: number }>> = [
      ...inbDraftIds.map((id) =>
        barangMasukPostAction(
          new Request(`http://localhost:3000/api/barang-masuk/${id}/post`, {
            method: "POST",
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(id) }) }
        ).then((r) => ({ kind: "INB" as const, status: r.status }))
      ),
      ...outDraftIds.map((id) =>
        barangKeluarPostAction(
          new Request(`http://localhost:3000/api/barang-keluar/${id}/post`, {
            method: "POST",
            headers: { cookie: adminCookie },
          }),
          { params: Promise.resolve({ id: String(id) }) }
        ).then((r) => ({ kind: "OUT" as const, status: r.status }))
      ),
    ];

    const results = await Promise.all(tasks);

    // Zero 500s / deadlocks
    for (const r of results) {
      expect(r.status).not.toBe(500);
    }

    const inbSucceeded = results.filter(
      (r) => r.kind === "INB" && r.status === 200
    ).length;
    const outSucceeded = results.filter(
      (r) => r.kind === "OUT" && r.status === 200
    ).length;
    const outRejected = results.filter(
      (r) => r.kind === "OUT" && (r.status === 409 || r.status === 400)
    ).length;

    // All 4 INB posts must succeed; OUT posts are either 200 or 409/400 (at least 1 rejected because 7*15=105 > 90)
    expect(inbSucceeded).toBe(4);
    expect(outSucceeded + outRejected).toBe(7);
    expect(outSucceeded).toBeGreaterThanOrEqual(3);
    expect(outRejected).toBeGreaterThanOrEqual(1);

    const expectedFinalStok = 50 + inbSucceeded * 10 - outSucceeded * 15;
    expect(expectedFinalStok).toBeGreaterThanOrEqual(0);

    // Verify stok_gudang & global barang.sisa_stok match exact final stock
    const [sgFinal] = await db.select().from(stokGudang);
    expect(Number(sgFinal.sisaStok)).toBe(expectedFinalStok);
    if (expectedFinalStok === 0) {
      expect(Number(sgFinal.biayaRataRata)).toBe(0);
      expect(Number(sgFinal.nilaiPersediaan)).toBe(0);
    } else {
      expect(Number(sgFinal.biayaRataRata)).toBeGreaterThan(0);
      expect(Number(sgFinal.nilaiPersediaan)).toBeGreaterThan(0);
    }

    const syncCheck = await activeDb.pool.query<{
      global_stok: string;
      sum_stok: string;
    }>(`
      SELECT
        b.sisa_stok::text AS global_stok,
        COALESCE(SUM(sg.sisa_stok), 0)::numeric(12,2)::text AS sum_stok
      FROM barang b
      LEFT JOIN stok_gudang sg ON sg.barang_id = b.id
      WHERE b.id = $1
      GROUP BY b.id
    `, [item.id]);
    expect(Number(syncCheck.rows[0].global_stok)).toBe(expectedFinalStok);
    expect(syncCheck.rows[0].global_stok).toBe(syncCheck.rows[0].sum_stok);

    // Zero negative resulting_balance anywhere in mutasi_stok
    const negCheck = await activeDb.pool.query<{ count: string }>(`
      SELECT COUNT(*)::text AS count
      FROM mutasi_stok
      WHERE barang_id = $1 AND resulting_balance < 0
    `, [item.id]);
    expect(Number(negCheck.rows[0].count)).toBe(0);
  });
});
