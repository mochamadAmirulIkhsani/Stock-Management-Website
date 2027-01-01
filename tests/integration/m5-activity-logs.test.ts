import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { sanitizeAuditMetadata } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import { buildCsvResponse } from "@/lib/reports";
import { resetAdminPassword } from "@/lib/admin-recovery";
import {
  cleanupExpiredAuditLogs,
  resetRetentionCleanupThrottleForTest,
} from "@/lib/activity-logs";
import { createTransferStok, cancelTransferStok } from "@/lib/transfer-stok";
import { createStokOpnameDraft, cancelStokOpnameDraft } from "@/lib/stok-opname";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import * as logAktivitasRoute from "@/app/api/log-aktivitas/route";
import * as logAktivitasExportRoute from "@/app/api/log-aktivitas/export/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { POST as postLogout } from "@/app/api/auth/logout/route";
import { POST as postKategori } from "@/app/api/kategori/route";
import { POST as postMerek } from "@/app/api/merek/route";
import { POST as postSatuan } from "@/app/api/satuan/route";
import { POST as postBarang } from "@/app/api/barang/route";
import { PATCH as patchBarang } from "@/app/api/barang/[id]/route";
import { POST as postGudang } from "@/app/api/gudang/route";
import { POST as postZona } from "@/app/api/gudang/[id]/zona/route";
import { POST as postLokasi } from "@/app/api/gudang/[id]/lokasi/route";
import {
  GET as getKeamanan,
  PATCH as patchKeamanan,
} from "@/app/api/pengaturan/keamanan/route";
import { PATCH as patchUmum } from "@/app/api/pengaturan/umum/route";

describe("M5.4 — 4-Stream Log Aktivitas, Migration 0020 Backfill, Export, & Retention (#70)", () => {
  let testDb: TestDatabase;
  let superAdminId: number;
  let stafId: number;
  let superAdminCookie: string;
  let stafCookie: string;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-m5-4-activity-logs";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    resetRetentionCleanupThrottleForTest();
    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, transfer_stok_items, transfer_stok, stok_opname_items, stok_opname, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, barang, kategori, merek, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    await testDb.pool.query(`
      INSERT INTO system_settings ("key", "value") VALUES
        ('umum', '{"currency":"IDR","timezone":"Asia/Jakarta","dateFormat":"DD/MM/YYYY","supportContact":null}'::jsonb),
        ('keamanan', '{"passwordMinLength":8,"passwordRequireAlphanumeric":true,"passwordRequireSymbols":false,"lockoutMaxAttempts":5,"lockoutWindowMinutes":15,"lockoutDurationMinutes":15,"sessionTtlDays":7,"idleTimeoutMinutes":480,"auditRetention":"PERMANENT"}'::jsonb)
      ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = NOW(), "updated_by" = NULL
    `);

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");

    const saRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
       VALUES ('super_m54', 'super_m54@toko.id', 'Super Admin M54', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    superAdminId = saRes.rows[0].id;

    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
       VALUES ('staf_m54', 'staf_m54@toko.id', 'Staf Gudang M54', $1, $2, true)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    stafId = stafRes.rows[0].id;

    superAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(superAdminId, 1)}`;
    stafCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(stafId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('Toko Uji M5.4', 'Jl. Audit No. 70', NULL, NOW())`
    );
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("backfills pre-0020 v1–M4 audit_log rows into canonical streams idempotently with zero data loss", async () => {
    const isolatedDb = await startTestDatabase();
    try {
      const drizzleDir = path.resolve(process.cwd(), "drizzle");
      const journalRaw = await fs.readFile(
        path.join(drizzleDir, "meta", "_journal.json"),
        "utf8"
      );
      const journal = JSON.parse(journalRaw) as {
        entries: Array<{ idx: number; tag: string }>;
      };

      // Reset isolated DB schema to blank so we replay 0000..0019 cleanly
      await isolatedDb.pool.query(
        `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`
      );

      // Run migrations 0000 through 0019 (pre-0020 snapshot)
      for (const entry of journal.entries.filter((e) => e.idx < 20)) {
        const sqlContent = await fs.readFile(
          path.join(drizzleDir, `${entry.tag}.sql`),
          "utf8"
        );
        const statements = sqlContent
          .split("--> statement-breakpoint")
          .map((s) => s.trim())
          .filter(Boolean);
        for (const stmt of statements) {
          await isolatedDb.pool.query(stmt);
        }
      }

      // Insert legacy v1–M4 rows before 0020 exists
      await isolatedDb.pool.query(`
        INSERT INTO audit_log (actor_user_id, actor_username, action, details) VALUES
          (NULL, 'admin_legacy', 'USER_CREATE', 'Buat user lama'),
          (NULL, 'admin_legacy', 'PASSWORD_RESET', 'Reset web'),
          (NULL, 'CLI (admin:reset-password)', 'PASSWORD_RESET', 'Reset CLI'),
          (NULL, 'admin_legacy', 'STOK_OPNAME', 'Opname final'),
          (NULL, 'admin_legacy', 'MUTASI_VOID', 'Void mutasi'),
          (NULL, 'admin_legacy', 'BARANG_MASUK_POST', 'Posting INB'),
          (NULL, 'admin_legacy', 'PO_CREATE', 'Buat PO'),
          (NULL, 'admin_legacy', 'SETTINGS_UPDATE', 'Ubah pengaturan'),
          (NULL, 'admin_legacy', 'BACKUP_DOWNLOAD', 'Unduh backup')
      `);

      // Execute 0020 twice to verify idempotency
      const m0020 = await fs.readFile(
        path.join(drizzleDir, "0020_m5_audit_log_streams.sql"),
        "utf8"
      );
      const m0020Statements = m0020
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean);

      for (let run = 0; run < 2; run++) {
        for (const stmt of m0020Statements) {
          await isolatedDb.pool.query(stmt);
        }
      }

      const rows = await isolatedDb.pool.query<{
        actor_username: string;
        action: string;
        stream: string;
      }>(`SELECT actor_username, action, stream FROM audit_log ORDER BY id ASC`);

      expect(rows.rows).toHaveLength(9);
      expect(rows.rows).toEqual([
        { actor_username: "admin_legacy", action: "USER_CREATE", stream: "USER_ACTIVITY" },
        { actor_username: "admin_legacy", action: "PASSWORD_RESET", stream: "USER_ACTIVITY" },
        { actor_username: "CLI (admin:reset-password)", action: "PASSWORD_RESET", stream: "SYSTEM" },
        { actor_username: "admin_legacy", action: "STOK_OPNAME", stream: "INVENTORY_CHANGE" },
        { actor_username: "admin_legacy", action: "MUTASI_VOID", stream: "INVENTORY_CHANGE" },
        { actor_username: "admin_legacy", action: "BARANG_MASUK_POST", stream: "OPERATIONAL_DOCUMENT" },
        { actor_username: "admin_legacy", action: "PO_CREATE", stream: "OPERATIONAL_DOCUMENT" },
        { actor_username: "admin_legacy", action: "SETTINGS_UPDATE", stream: "SYSTEM" },
        { actor_username: "admin_legacy", action: "BACKUP_DOWNLOAD", stream: "SYSTEM" },
      ]);

      const keamananRow = await isolatedDb.pool.query<{
        value: Record<string, unknown>;
      }>(`SELECT value FROM system_settings WHERE key = 'keamanan'`);
      expect(keamananRow.rows[0]?.value?.auditRetention).toBe("PERMANENT");
    } finally {
      await isolatedDb.cleanup();
    }
  });

  it("records events across all 4 streams (auth, master data, TRF/OPN documents, settings diffs & CLI)", async () => {
    // 1. USER_ACTIVITY: failed login, successful login, logout
    const badLoginRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify({ identifier: "super_m54", password: "SalahPassword!" }),
      })
    );
    expect(badLoginRes.status).toBe(401);

    const okLoginRes = await postLogin(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.11",
        },
        body: JSON.stringify({ identifier: "super_m54", password: "SandiKuat123!" }),
      })
    );
    expect(okLoginRes.status).toBe(200);

    const logoutRes = await postLogout(
      new Request("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { cookie: superAdminCookie, "x-forwarded-for": "203.0.113.11" },
      })
    );
    expect(logoutRes.status).toBe(200);

    // 2. INVENTORY_CHANGE: Master data CRUD
    const katRes = await postKategori(
      new Request("http://localhost/api/kategori", {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "Elektronik M54" }),
      })
    );
    expect(katRes.status).toBe(201);
    const katId = (await katRes.json()).item.id as number;

    const mrkRes = await postMerek(
      new Request("http://localhost/api/merek", {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "Merek M54" }),
      })
    );
    expect(mrkRes.status).toBe(201);
    const mrkId = (await mrkRes.json()).item.id as number;

    const satRes = await postSatuan(
      new Request("http://localhost/api/satuan", {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "pcs" }),
      })
    );
    expect(satRes.status).toBe(201);
    const satId = (await satRes.json()).item.id as number;

    const brgRes = await postBarang(
      new Request("http://localhost/api/barang", {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          kodeSku: "SKU-M54-01",
          namaBarang: "Kabel USB M54",
          kategoriId: katId,
          merekId: mrkId,
          satuanId: satId,
          stokMinimum: "5",
        }),
      })
    );
    expect(brgRes.status).toBe(201);
    const brgId = (await brgRes.json()).item.id as number;

    const brgPatchRes = await patchBarang(
      new Request(`http://localhost/api/barang/${brgId}`, {
        method: "PATCH",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({ namaBarang: "Kabel USB-C M54" }),
      }),
      { params: Promise.resolve({ id: String(brgId) }) }
    );
    expect(brgPatchRes.status).toBe(200);

    const gdg1Res = await postGudang(
      new Request("http://localhost/api/gudang", {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          kodeGudang: "GDG-A",
          namaGudang: "Gudang A",
          isDefault: true,
        }),
      })
    );
    expect(gdg1Res.status).toBe(201);
    const gdg1Id = (await gdg1Res.json()).item.id as number;

    const gdg2Res = await postGudang(
      new Request("http://localhost/api/gudang", {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          kodeGudang: "GDG-B",
          namaGudang: "Gudang B",
        }),
      })
    );
    expect(gdg2Res.status).toBe(201);
    const gdg2Id = (await gdg2Res.json()).item.id as number;

    const zonaRes = await postZona(
      new Request(`http://localhost/api/gudang/${gdg1Id}/zona`, {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({ kodeZona: "Z-A1", namaZona: "Zona A1" }),
      }),
      { params: Promise.resolve({ id: String(gdg1Id) }) }
    );
    expect(zonaRes.status).toBe(201);
    const zonaId = (await zonaRes.json()).item.id as number;

    const lokRes = await postLokasi(
      new Request(`http://localhost/api/gudang/${gdg1Id}/lokasi`, {
        method: "POST",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          zonaId,
          kodeLokasi: "RAK-01",
          namaLokasi: "Rak 01",
        }),
      }),
      { params: Promise.resolve({ id: String(gdg1Id) }) }
    );
    expect(lokRes.status).toBe(201);

    // 3. OPERATIONAL_DOCUMENT: TRF + OPN lifecycle
    const db = getDb();
    const trf = await createTransferStok(
      db,
      {
        sourceGudangId: gdg1Id,
        destGudangId: gdg2Id,
        mode: "DUA_TAHAP",
        action: "DRAFT",
        notes: "Uji TRF M54",
        items: [{ barangId: brgId, quantity: "2.00", notes: null }],
      },
      { id: superAdminId, username: "super_m54" }
    );
    await cancelTransferStok(
      db,
      trf.id,
      "Batal uji",
      { id: superAdminId, username: "super_m54" }
    );

    const opn = await createStokOpnameDraft(
      {
        gudangId: gdg1Id,
        barangIds: [brgId],
        notes: "Uji OPN M54",
      },
      { id: superAdminId, username: "super_m54" },
      db
    );
    await cancelStokOpnameDraft(
      opn.id,
      { id: superAdminId, username: "super_m54" },
      db
    );

    // 4. SYSTEM: Settings update with structured before/after metadata + CLI admin:reset-password
    const umumRes = await patchUmum(
      new Request("http://localhost/api/pengaturan/umum", {
        method: "PATCH",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          currency: "IDR",
          timezone: "Asia/Makassar",
          dateFormat: "YYYY-MM-DD",
          supportContact: "help@toko.id",
        }),
      })
    );
    expect(umumRes.status).toBe(200);

    await resetAdminPassword("super_m54", "SandiBaru999!");
    // resetAdminPassword increments session_version from 1 -> 2
    const freshAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(superAdminId, 2)}`;

    // Verify all 4 streams via GET /api/log-aktivitas
    const userLogsRes = await logAktivitasRoute.GET(
      new Request("http://localhost/api/log-aktivitas?stream=USER_ACTIVITY", {
        headers: { cookie: freshAdminCookie },
      })
    );
    expect(userLogsRes.status).toBe(200);
    const userLogs = (await userLogsRes.json()).items as Array<{
      action: string;
      ipAddress: string | null;
    }>;
    expect(userLogs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["LOGIN_FAILED", "LOGIN_SUCCESS", "LOGOUT"])
    );
    expect(userLogs.find((l) => l.action === "LOGIN_SUCCESS")?.ipAddress).toBe(
      "203.0.113.11"
    );

    const invLogsRes = await logAktivitasRoute.GET(
      new Request("http://localhost/api/log-aktivitas?stream=INVENTORY_CHANGE", {
        headers: { cookie: freshAdminCookie },
      })
    );
    expect(invLogsRes.status).toBe(200);
    const invLogs = (await invLogsRes.json()).items as Array<{ action: string }>;
    expect(invLogs.map((l) => l.action)).toEqual(
      expect.arrayContaining([
        "KATEGORI_CREATE",
        "MEREK_CREATE",
        "SATUAN_CREATE",
        "BARANG_CREATE",
        "BARANG_UPDATE",
        "GUDANG_CREATE",
        "ZONA_GUDANG_CREATE",
        "LOKASI_GUDANG_CREATE",
      ])
    );

    const docLogsRes = await logAktivitasRoute.GET(
      new Request(
        `http://localhost/api/log-aktivitas?stream=OPERATIONAL_DOCUMENT&q=${encodeURIComponent(trf.documentNumber)}`,
        { headers: { cookie: freshAdminCookie } }
      )
    );
    expect(docLogsRes.status).toBe(200);
    const docLogs = (await docLogsRes.json()).items as Array<{
      action: string;
      documentNumber: string | null;
    }>;
    expect(docLogs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["TRANSFER_CREATE", "TRANSFER_CANCEL"])
    );
    expect(docLogs.every((l) => l.documentNumber === trf.documentNumber)).toBe(true);

    const sysLogsRes = await logAktivitasRoute.GET(
      new Request("http://localhost/api/log-aktivitas?stream=SYSTEM", {
        headers: { cookie: freshAdminCookie },
      })
    );
    expect(sysLogsRes.status).toBe(200);
    const sysLogs = (await sysLogsRes.json()).items as Array<{
      action: string;
      metadata: Record<string, unknown> | null;
      actorUsername: string;
    }>;
    const settingsLog = sysLogs.find((l) => l.action === "SETTINGS_UPDATE");
    expect(settingsLog?.metadata).toMatchObject({
      section: "umum",
      before: { timezone: "Asia/Jakarta", dateFormat: "DD/MM/YYYY" },
      after: { timezone: "Asia/Makassar", dateFormat: "YYYY-MM-DD" },
    });
    expect(JSON.stringify(settingsLog?.metadata ?? {})).not.toMatch(
      /password|secret|token/i
    );
    expect(
      sysLogs.some(
        (l) =>
          l.action === "PASSWORD_RESET" &&
          l.actorUsername === "CLI (admin:reset-password)"
      )
    ).toBe(true);
  });

  it("enforces log_aktivitas:view RBAC, append-only API, pagination, WIB date filtering, and CSV/XLSX exports", async () => {
    // Strictly append-only route exports
    expect(Object.keys(logAktivitasRoute)).toEqual(["GET"]);
    expect(Object.keys(logAktivitasExportRoute)).toEqual(["GET"]);

    // Unauthorized staff gets 403 on list & export
    expect(
      (
        await logAktivitasRoute.GET(
          new Request("http://localhost/api/log-aktivitas", {
            headers: { cookie: stafCookie },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await logAktivitasExportRoute.GET(
          new Request("http://localhost/api/log-aktivitas/export?format=csv", {
            headers: { cookie: stafCookie },
          })
        )
      ).status
    ).toBe(403);

    // Seed 3 logs across two WIB days
    await testDb.pool.query(
      `INSERT INTO audit_log (stream, actor_user_id, actor_username, action, document_number, details, created_at) VALUES
        ('OPERATIONAL_DOCUMENT', $1, 'super_m54', 'BARANG_MASUK_POST', 'INB-202604-0001', 'Posting INB hari 1', '2026-04-10T02:00:00+07:00'),
        ('OPERATIONAL_DOCUMENT', $1, 'super_m54', 'BARANG_MASUK_POST', 'INB-202604-0002', 'Posting INB hari 2', '2026-04-11T10:00:00+07:00'),
        ('OPERATIONAL_DOCUMENT', $2, 'staf_m54', 'BARANG_KELUAR_POST', 'OUT-202604-0003', 'Posting OUT hari 2', '2026-04-11T15:00:00+07:00')`,
      [superAdminId, stafId]
    );

    // WIB date filter + pagination
    const page1Res = await logAktivitasRoute.GET(
      new Request(
        "http://localhost/api/log-aktivitas?stream=dokumen&from=2026-04-11&to=2026-04-11&page=1&pageSize=1",
        { headers: { cookie: superAdminCookie } }
      )
    );
    expect(page1Res.status).toBe(200);
    const page1Body = await page1Res.json();
    expect(page1Body.pagination).toEqual({
      page: 1,
      pageSize: 1,
      total: 2,
      totalPages: 2,
    });
    expect(page1Body.items[0].documentNumber).toBe("OUT-202604-0003");

    // Invalid actorUserId returns 400 on export (matching list route)
    const badActorExportRes = await logAktivitasExportRoute.GET(
      new Request(
        "http://localhost/api/log-aktivitas/export?format=csv&actorUserId=abc",
        { headers: { cookie: superAdminCookie } }
      )
    );
    expect(badActorExportRes.status).toBe(400);

    // sanitizeAuditMetadata strips secret-named keys recursively inside arrays
    expect(
      sanitizeAuditMetadata({
        items: [{ label: "safe", apiKey: "secret-123", nested: { password: "pw" } }],
      })
    ).toEqual({
      items: [{ label: "safe", nested: {} }],
    });

    // buildCsvResponse neutralizes formula-leading strings while keeping raw numbers numeric
    const formulaCsvRes = buildCsvResponse(
      ["Text", "Trimmed", "Num"],
      [["=SUM(A1:A2)", " +1+1", -42.5]],
      "test.csv"
    );
    const formulaCsv = await formulaCsvRes.text();
    expect(formulaCsv).toContain("'=SUM(A1:A2),' +1+1,-42.5");

    // CSV export
    const csvRes = await logAktivitasExportRoute.GET(
      new Request(
        "http://localhost/api/log-aktivitas/export?format=csv&stream=OPERATIONAL_DOCUMENT&from=2026-04-11&to=2026-04-11",
        { headers: { cookie: superAdminCookie } }
      )
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    expect([csvBytes[0], csvBytes[1], csvBytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder("utf-8").decode(csvBytes);
    expect(csvText).toContain("Nomor Dokumen");
    expect(csvText).toContain("INB-202604-0002");
    expect(csvText).toContain("OUT-202604-0003");
    expect(csvText).not.toContain("INB-202604-0001");

    // XLSX export
    const xlsxRes = await logAktivitasExportRoute.GET(
      new Request(
        "http://localhost/api/log-aktivitas/export?format=xlsx&stream=OPERATIONAL_DOCUMENT&q=INB-202604-0002",
        { headers: { cookie: superAdminCookie } }
      )
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await xlsxRes.arrayBuffer());
    const ws = wb.getWorksheet("Log Aktivitas");
    expect(ws).toBeDefined();
    let foundDoc = false;
    ws!.eachRow((row) => {
      const vals = Array.isArray(row.values) ? row.values : [];
      if (vals.some((v) => String(v ?? "").includes("INB-202604-0002"))) {
        foundDoc = true;
      }
    });
    expect(foundDoc).toBe(true);
  });

  it("persists auditRetention in Pengaturan Keamanan and cleans up expired logs only under finite retention", async () => {
    // Default is PERMANENT
    const initRes = await getKeamanan(
      new Request("http://localhost/api/pengaturan/keamanan", {
        headers: { cookie: superAdminCookie },
      })
    );
    expect(initRes.status).toBe(200);
    const initSettings = await initRes.json();
    expect(initSettings.auditRetention).toBe("PERMANENT");

    // Seed an old (3 years ago) and a recent log
    await testDb.pool.query(
      `INSERT INTO audit_log (stream, actor_user_id, actor_username, action, details, created_at) VALUES
        ('SYSTEM', $1, 'super_m54', 'SYSTEM_INIT', 'Log sangat lama (3 tahun)', NOW() - INTERVAL '3 years'),
        ('SYSTEM', $1, 'super_m54', 'BACKUP_DOWNLOAD', 'Log terbaru', NOW() - INTERVAL '10 days')`,
      [superAdminId]
    );

    // Under PERMANENT, cleanup NEVER deletes anything
    const permCleanup = await cleanupExpiredAuditLogs({ force: true });
    expect(permCleanup).toEqual({
      deletedCount: 0,
      retention: "PERMANENT",
      skipped: false,
    });
    const countAfterPerm = await testDb.pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log`
    );
    expect(countAfterPerm.rows[0].cnt).toBe(2);

    // Switch retention to 1_YEAR via PATCH /api/pengaturan/keamanan
    const patchRes = await patchKeamanan(
      new Request("http://localhost/api/pengaturan/keamanan", {
        method: "PATCH",
        headers: { cookie: superAdminCookie, "content-type": "application/json" },
        body: JSON.stringify({
          ...initSettings,
          auditRetention: "1_YEAR",
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const savedSettings = await patchRes.json();
    expect(savedSettings.auditRetention).toBe("1_YEAR");

    // Old 3-year log is deleted, recent log + the SETTINGS_UPDATE log remain
    const remaining = await testDb.pool.query<{ details: string }>(
      `SELECT details FROM audit_log ORDER BY id ASC`
    );
    expect(remaining.rows.some((r) => r.details.includes("3 tahun"))).toBe(false);
    expect(remaining.rows.some((r) => r.details.includes("Log terbaru"))).toBe(
      true
    );
    expect(
      remaining.rows.some((r) => r.details.includes("Retensi log aktivitas"))
    ).toBe(true);
  });
});
