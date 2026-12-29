import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closePool } from "@/db";
import { runMigrations } from "@/db/migrate";
import { hashPassword } from "@/lib/password";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { GET as barangGet } from "@/app/api/barang/route";
import { GET as mutasiGet } from "@/app/api/mutasi-stok/route";
import { GET as rolesGet } from "@/app/api/roles/route";
import { GET as umumGet } from "@/app/api/pengaturan/umum/route";
import { GET as profilUsahaGet } from "@/app/api/pengaturan/profil-usaha/route";
import { GET as keamananGet } from "@/app/api/pengaturan/keamanan/route";
import { GET as penomoranGet } from "@/app/api/pengaturan/penomoran-dokumen/route";
import { GET as pengaturanGudangGet } from "@/app/api/pengaturan/gudang/route";
import { GET as pengaturanInventarisGet } from "@/app/api/pengaturan/inventaris/route";
import { GET as merekGet, POST as merekPost } from "@/app/api/merek/route";
import { GET as pemasokGet, POST as pemasokPost } from "@/app/api/pemasok/route";
import { GET as pelangganGet, POST as pelangganPost } from "@/app/api/pelanggan/route";
import { GET as gudangGet, POST as gudangPost } from "@/app/api/gudang/route";
import { GET as stokGudangGet } from "@/app/api/stok-gudang/route";
import { POST as penyesuaianPost } from "@/app/api/penyesuaian-stok/route";
import { POST as penyesuaianPostAction } from "@/app/api/penyesuaian-stok/[id]/post/route";
import { POST as transferPost } from "@/app/api/transfer-stok/route";
import { POST as transferDispatchPost } from "@/app/api/transfer-stok/[id]/dispatch/route";
import { POST as transferReceivePost } from "@/app/api/transfer-stok/[id]/receive/route";
import { POST as opnamePost } from "@/app/api/stok-opname/route";
import { PATCH as opnamePatch } from "@/app/api/stok-opname/[id]/route";
import { POST as opnameFinalizePost } from "@/app/api/stok-opname/[id]/finalize/route";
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

async function verifyPostUpgradeM1AndM2Apis(
  testDb: TestDatabase,
  adminCookie: string,
  expectedBusinessName: string,
  expectedKopiId: number,
  expectedBerasId: number,
  expectedLegacyMutasiCount: number
) {
  // 1. Verify Gudang Utama created automatically & stok_gudang populated verbatim
  const gudangListRes = await gudangGet(
    new Request("http://localhost:3000/api/gudang", {
      headers: { cookie: adminCookie },
    })
  );
  expect(gudangListRes.status).toBe(200);
  const gudangListData = await gudangListRes.json();
  const gudangUtama = gudangListData.items.find(
    (g: { kodeGudang: string; isDefault: boolean }) =>
      g.kodeGudang === "GDG-UTAMA" && g.isDefault
  );
  expect(gudangUtama).toBeDefined();

  const stokGudangRes = await stokGudangGet(
    new Request(`http://localhost:3000/api/stok-gudang?gudangId=${gudangUtama.id}`, {
      headers: { cookie: adminCookie },
    })
  );
  expect(stokGudangRes.status).toBe(200);
  const stokGudangData = await stokGudangRes.json();
  const kopiSg = stokGudangData.items.find(
    (s: { barangId: number }) => s.barangId === expectedKopiId
  );
  const berasSg = stokGudangData.items.find(
    (s: { barangId: number }) => s.barangId === expectedBerasId
  );
  expect(Number(kopiSg.sisaStok)).toBe(18.5);
  expect(Number(kopiSg.stokMinimum)).toBe(5);
  expect(Number(berasSg.sisaStok)).toBe(2);
  expect(Number(berasSg.stokMinimum)).toBe(5);

  // 2. Verify legacy mutasi_stok rows backfilled to Gudang Utama with document_number = null
  const legacyMutasiRows = await testDb.pool.query<{
    gudang_id: number;
    document_number: string | null;
  }>(`SELECT gudang_id, document_number FROM mutasi_stok ORDER BY id`);
  expect(legacyMutasiRows.rows).toHaveLength(expectedLegacyMutasiCount);
  for (const row of legacyMutasiRows.rows) {
    expect(row.gudang_id).toBe(gudangUtama.id);
    expect(row.document_number).toBeNull();
  }

  // 3. Verify M1 APIs remain intact
  const [dashRes, barangRes, mutasiRes, rolesRes, profilRes, umumRes, keamananRes] =
    await Promise.all([
      dashboardGet(
        new Request("http://localhost:3000/api/dashboard", {
          headers: { cookie: adminCookie },
        })
      ),
      barangGet(
        new Request("http://localhost:3000/api/barang", {
          headers: { cookie: adminCookie },
        })
      ),
      mutasiGet(
        new Request("http://localhost:3000/api/mutasi-stok", {
          headers: { cookie: adminCookie },
        })
      ),
      rolesGet(
        new Request("http://localhost:3000/api/roles", {
          headers: { cookie: adminCookie },
        })
      ),
      profilUsahaGet(
        new Request("http://localhost:3000/api/pengaturan/profil-usaha", {
          headers: { cookie: adminCookie },
        })
      ),
      umumGet(
        new Request("http://localhost:3000/api/pengaturan/umum", {
          headers: { cookie: adminCookie },
        })
      ),
      keamananGet(
        new Request("http://localhost:3000/api/pengaturan/keamanan", {
          headers: { cookie: adminCookie },
        })
      ),
    ]);

  expect(dashRes.status).toBe(200);
  expect((await dashRes.json()).metrics.totalActiveBarang).toBe(2);
  expect(barangRes.status).toBe(200);
  expect((await barangRes.json()).items).toHaveLength(2);
  expect(mutasiRes.status).toBe(200);
  expect((await mutasiRes.json()).items).toHaveLength(expectedLegacyMutasiCount);
  expect(rolesRes.status).toBe(200);
  expect((await rolesRes.json()).roles).toHaveLength(6);
  expect(profilRes.status).toBe(200);
  expect((await profilRes.json()).businessName).toBe(expectedBusinessName);
  expect(umumRes.status).toBe(200);
  expect(keamananRes.status).toBe(200);

  // 4. Verify M2 Settings APIs
  const [numRes, gdgSetRes, invSetRes] = await Promise.all([
    penomoranGet(
      new Request("http://localhost:3000/api/pengaturan/penomoran-dokumen", {
        headers: { cookie: adminCookie },
      })
    ),
    pengaturanGudangGet(
      new Request("http://localhost:3000/api/pengaturan/gudang", {
        headers: { cookie: adminCookie },
      })
    ),
    pengaturanInventarisGet(
      new Request("http://localhost:3000/api/pengaturan/inventaris", {
        headers: { cookie: adminCookie },
      })
    ),
  ]);
  expect(numRes.status).toBe(200);
  expect((await numRes.json()).items.length).toBe(10);
  expect(gdgSetRes.status).toBe(200);
  expect(invSetRes.status).toBe(200);
  const invSetData = await invSetRes.json();
  const reasonId: number = invSetData.items[0].id;
  expect(reasonId).toBeGreaterThan(0);

  // Disable M4.1 default-ON ADJ/OPN approval toggles so M2 direct-post drill assertions run directly
  await testDb.pool.query(
    `UPDATE system_settings SET value = '{"requireAdjApproval":false,"requireOpnameApproval":false,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb WHERE key = 'inventaris'`
  );

  // 5. Exercise M2 Master Data APIs (Merek, Pemasok, Pelanggan, Gudang)
  const mrkRes = await merekPost(
    new Request("http://localhost:3000/api/merek", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ name: "Merek Drill M2" }),
    })
  );
  expect(mrkRes.status).toBe(201);
  expect(
    (
      await merekGet(
        new Request("http://localhost:3000/api/merek", {
          headers: { cookie: adminCookie },
        })
      )
    ).status
  ).toBe(200);

  const supRes = await pemasokPost(
    new Request("http://localhost:3000/api/pemasok", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ namaPemasok: "PT Pemasok Drill M2" }),
    })
  );
  expect(supRes.status).toBe(201);
  expect(
    (
      await pemasokGet(
        new Request("http://localhost:3000/api/pemasok", {
          headers: { cookie: adminCookie },
        })
      )
    ).status
  ).toBe(200);

  const cusRes = await pelangganPost(
    new Request("http://localhost:3000/api/pelanggan", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        namaPelanggan: "CV Pelanggan Drill M2",
        tipePelanggan: "GROSIR",
      }),
    })
  );
  expect(cusRes.status).toBe(201);
  expect(
    (
      await pelangganGet(
        new Request("http://localhost:3000/api/pelanggan", {
          headers: { cookie: adminCookie },
        })
      )
    ).status
  ).toBe(200);

  const gdg2Res = await gudangPost(
    new Request("http://localhost:3000/api/gudang", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        kodeGudang: "GDG-DRILL",
        namaGudang: "Gudang Cabang Drill",
      }),
    })
  );
  expect(gdg2Res.status).toBe(201);
  const gudangCabang = (await gdg2Res.json()).item;

  // 6. Exercise Penyesuaian Stok (ADJ): +1.50 on Kopi (18.50 -> 20.00)
  const adjCreateRes = await penyesuaianPost(
    new Request("http://localhost:3000/api/penyesuaian-stok", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangUtama.id,
        reasonId,
        note: "Penyesuaian drill M2",
        items: [{ barangId: expectedKopiId, quantityDelta: "1.50" }],
      }),
    })
  );
  expect(adjCreateRes.status).toBe(201);
  const adjDoc = (await adjCreateRes.json()).item;
  expect(adjDoc.documentNumber).toMatch(/^ADJ-/);

  const adjPostRes = await penyesuaianPostAction(
    new Request(`http://localhost:3000/api/penyesuaian-stok/${adjDoc.id}/post`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(adjDoc.id) }) }
  );
  expect(adjPostRes.status).toBe(200);

  // 7. Exercise Transfer Stok (TRF): move 5.00 Kopi from Gudang Utama -> Gudang Cabang Drill
  const trfCreateRes = await transferPost(
    new Request("http://localhost:3000/api/transfer-stok", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        sourceGudangId: gudangUtama.id,
        destGudangId: gudangCabang.id,
        mode: "DUA_TAHAP",
        notes: "Transfer drill M2",
        items: [{ barangId: expectedKopiId, quantity: "5.00" }],
      }),
    })
  );
  expect(trfCreateRes.status).toBe(201);
  const trfDoc = (await trfCreateRes.json()).item;
  expect(trfDoc.documentNumber).toMatch(/^TRF-/);

  const trfDispatchRes = await transferDispatchPost(
    new Request(`http://localhost:3000/api/transfer-stok/${trfDoc.id}/dispatch`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(trfDoc.id) }) }
  );
  expect(trfDispatchRes.status).toBe(200);

  const trfReceiveRes = await transferReceivePost(
    new Request(`http://localhost:3000/api/transfer-stok/${trfDoc.id}/receive`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(trfDoc.id) }) }
  );
  expect(trfReceiveRes.status).toBe(200);

  // 8. Exercise Stok Opname (OPN) on Gudang Cabang Drill: count Kopi = 6.00 (+1.00 variance)
  const opnCreateRes = await opnamePost(
    new Request("http://localhost:3000/api/stok-opname", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        gudangId: gudangCabang.id,
        notes: "Opname drill M2",
      }),
    })
  );
  expect(opnCreateRes.status).toBe(201);
  const opnDoc = (await opnCreateRes.json()).item;
  expect(opnDoc.documentNumber).toMatch(/^OPN-/);

  const kopiOpnLine = opnDoc.items.find(
    (i: { barangId: number }) => i.barangId === expectedKopiId
  );
  expect(kopiOpnLine).toBeDefined();

  const opnPatchRes = await opnamePatch(
    new Request(`http://localhost:3000/api/stok-opname/${opnDoc.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({
        items: [{ barangId: kopiOpnLine.barangId, countedStok: "6.00" }],
      }),
    }),
    { params: Promise.resolve({ id: String(opnDoc.id) }) }
  );
  expect(opnPatchRes.status).toBe(200);

  const opnFinalizeRes = await opnameFinalizePost(
    new Request(`http://localhost:3000/api/stok-opname/${opnDoc.id}/finalize`, {
      method: "POST",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: String(opnDoc.id) }) }
  );
  expect(opnFinalizeRes.status).toBe(200);

  // 9. Verify global cache sync invariant: barang.sisa_stok === SUM(stok_gudang.sisa_stok)
  // Kopi: 18.50 + 1.50 (ADJ) - 5.00 (TRF out) + 5.00 (TRF in) + 1.00 (OPN) = 21.00 (15 in Utama, 6 in Cabang)
  const syncCheck = await testDb.pool.query<{
    kode_sku: string;
    global_stok: string;
    sum_stok: string;
  }>(`
    SELECT
      b.kode_sku,
      b.sisa_stok::text AS global_stok,
      COALESCE(SUM(sg.sisa_stok), 0)::numeric(12,2)::text AS sum_stok
    FROM barang b
    LEFT JOIN stok_gudang sg ON sg.barang_id = b.id
    GROUP BY b.id
    ORDER BY b.id
  `);
  for (const row of syncCheck.rows) {
    expect(row.global_stok).toBe(row.sum_stok);
  }
  expect(Number(syncCheck.rows[0].global_stok)).toBe(21);

  // 10. Verify Global Search finds M2 entities and newly created ADJ/TRF/OPN documents
  const searchRes = await searchGet(
    new Request("http://localhost:3000/api/search?q=Drill", {
      headers: { cookie: adminCookie },
    })
  );
  expect(searchRes.status).toBe(200);
  const searchData = await searchRes.json();
  const groupIds = searchData.groups.map((g: { id: string }) => g.id);
  expect(groupIds).toEqual(
    expect.arrayContaining([
      "merek",
      "pemasok",
      "pelanggan",
      "gudang",
      "penyesuaian_stok",
      "transfer_stok",
      "stok_opname",
    ])
  );
}

describe("Milestone 2 Release Gate: End-to-End Upgrade Migration Drills (#51)", () => {
  let activeDb: TestDatabase | null = null;

  afterEach(async () => {
    await closePool();
    delete process.env.DATABASE_URL;
    if (activeDb) {
      await activeDb.cleanup();
      activeDb = null;
    }
  });

  it("upgrades a populated v1 (0000..0004) Client Instance directly to Milestone 2 with zero data loss", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m2-v1-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 4);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, setup_completed_at)
       VALUES ('Toko Grosir v1 ke M2', '/api/uploads/v1-m2.png', 'Jl. Merdeka No. 1, Jakarta', NOW())`
    );

    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role, is_active)
       VALUES ('v1_admin', 'v1-admin@drill.id', $1, 'ADMIN', true)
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
       VALUES ('V1-KOPI-01', 'Kopi Bubuk v1', $1, $2, '18.50', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );
    const berasRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('V1-BERAS-02', 'Beras Premium v1', $1, $2, '2.00', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satDus.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES
         ($1, 'MASUK', '20.00', '20.00', 'Masuk awal v1', $3),
         ($1, 'OPNAME', '-1.50', '18.50', 'Opname v1', $3),
         ($2, 'MASUK', '2.00', '2.00', 'Masuk beras v1', $3)`,
      [kopiRes.rows[0].id, berasRes.rows[0].id, adminId]
    );

    // Run full M2 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "v1_admin", password: "admin123" }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyPostUpgradeM1AndM2Apis(
      activeDb,
      adminCookie,
      "Toko Grosir v1 ke M2",
      kopiRes.rows[0].id,
      berasRes.rows[0].id,
      3
    );
  });

  it("upgrades a populated M1 (0000..0006) Client Instance to Milestone 2 with zero data loss", async () => {
    activeDb = await startTestDatabase();
    process.env.DATABASE_URL = activeDb.connectionString;
    process.env.AUTH_SECRET = "m2-m1-upgrade-drill-secret";

    await applyMigrationsUpTo(activeDb, 6);

    await activeDb.pool.query(
      `INSERT INTO store_settings (business_name, logo_path, address_contact, npwp, setup_completed_at)
       VALUES ('PT Distribusi M1 ke M2', '/api/uploads/m1-m2.png', 'Jl. Ahmad Yani No. 9, Bandung', '01.234.567.8-901.000', NOW())`
    );

    const superRole = await activeDb.pool.query<{ id: number }>(
      `SELECT id FROM roles WHERE slug = 'super_admin'`
    );
    const adminRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
       VALUES ('m1_super', 'm1-super@drill.id', 'Super M1', $1, $2, true)
       RETURNING id`,
      [hashPassword("SuperSandi123!"), superRole.rows[0].id]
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
       VALUES ('M1-KOPI-01', 'Kopi Arabika M1', $1, $2, '18.50', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satPcs.rows[0].id]
    );
    const berasRes = await activeDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, kategori_id, satuan_id, sisa_stok, stok_minimum, is_archived)
       VALUES ('M1-BERAS-02', 'Beras Pandan M1', $1, $2, '2.00', '5.00', false)
       RETURNING id`,
      [katMinuman.rows[0].id, satDus.rows[0].id]
    );

    await activeDb.pool.query(
      `INSERT INTO mutasi_stok (barang_id, type, quantity_delta, resulting_balance, note, dibuat_oleh)
       VALUES
         ($1, 'MASUK', '20.00', '20.00', 'Masuk M1', $3),
         ($1, 'KELUAR', '-1.50', '18.50', 'Keluar M1', $3),
         ($2, 'MASUK', '2.00', '2.00', 'Masuk beras M1', $3)`,
      [kopiRes.rows[0].id, berasRes.rows[0].id, adminId]
    );

    // Run full M2 migration twice (upgrade + idempotency)
    await runMigrations(activeDb.connectionString);
    await runMigrations(activeDb.connectionString);

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "m1_super", password: "SuperSandi123!" }),
      })
    );
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes);

    await verifyPostUpgradeM1AndM2Apis(
      activeDb,
      adminCookie,
      "PT Distribusi M1 ke M2",
      kopiRes.rows[0].id,
      berasRes.rows[0].id,
      3
    );
  });
});
