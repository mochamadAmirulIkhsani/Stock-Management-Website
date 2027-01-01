import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { postWarehouseMutationsInTx } from "@/lib/mutasi-stok";
import { createApprovalRequestInTx } from "@/lib/persetujuan-core";
import { rejectPersetujuan } from "@/lib/persetujuan";
import { createTransferStok } from "@/lib/transfer-stok";
import { resetNotificationMaintenanceThrottle } from "@/lib/notifications";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { GET as getNotifikasi } from "@/app/api/notifikasi/route";
import { GET as getUnreadCount } from "@/app/api/notifikasi/unread-count/route";
import { PATCH as patchMarkRead } from "@/app/api/notifikasi/[id]/read/route";
import { POST as postReadAll } from "@/app/api/notifikasi/read-all/route";
import {
  GET as getNotifikasiSettingsRoute,
  PUT as putNotifikasiSettingsRoute,
} from "@/app/api/pengaturan/notifikasi/route";
import {
  GET as getAkunNotifikasiRoute,
  PUT as putAkunNotifikasiRoute,
} from "@/app/api/akun/notifikasi/route";
import { POST as postResetPassword } from "@/app/api/admin/users/[id]/reset-password/route";
import { PATCH as patchAdminUser } from "@/app/api/admin/users/[id]/route";

function makeReq(
  url: string,
  cookie: string,
  init: { method?: string; body?: unknown } = {}
): Request {
  const headers: Record<string, string> = { cookie };
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

describe("M5.5 — Notifikasi In-App: 4 Pemicu Terdeduplikasi, Polling, & Pengaturan (#71)", () => {
  let testDb: TestDatabase;
  let superAdminId: number;
  let managerId: number;
  let staffId: number;
  let purchasingId: number;
  let customLimitedId: number;
  let inactiveManagerId: number;

  let superAdminCookie: string;
  let managerCookie: string;
  let staffCookie: string;
  let purchasingCookie: string;
  let customLimitedCookie: string;

  let roleIds: Awaited<ReturnType<typeof getSystemRoleIds>>;
  let gudang1Id: number;
  let gudang2Id: number;
  let satuanId: number;
  let barangId: number;
  let pemasokId: number;

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-m5-5-notifications";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    resetNotificationMaintenanceThrottle();
    await testDb.pool.query(
      "TRUNCATE TABLE notifications, notification_alert_states, user_notification_preferences, audit_log, persetujuan_history, persetujuan_requests, pesanan_pembelian_items, pesanan_pembelian, transfer_stok_items, transfer_stok, penyesuaian_stok_items, penyesuaian_stok, mutasi_stok, stok_gudang, lokasi_gudang, zona_gudang, gudang, pemasok, barang, kategori, merek, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );
    await testDb.pool.query(`DELETE FROM roles WHERE is_system = false`);
    await testDb.pool.query(`
      INSERT INTO system_settings ("key", "value") VALUES
        ('notifikasi', '{"lowStock":true,"approval":true,"operational":true,"security":true}'::jsonb),
        ('pembelian', '{"defaultPpnPercent":11,"defaultPaymentTermsDays":30,"requirePrApproval":true,"requirePoApproval":true,"poApprovalThresholdIdr":0,"overduePoGraceDays":2}'::jsonb),
        ('inventaris', '{"requireAdjApproval":true,"requireOpnameApproval":true,"requireTransferApproval":false,"requireOutboundApproval":false,"outboundApprovalThresholdIdr":0}'::jsonb),
        ('gudang', '{"defaultTransferMode":"DUA_TAHAP"}'::jsonb)
      ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = NOW(), "updated_by" = NULL
    `);

    roleIds = await getSystemRoleIds();
    const pwHash = hashPassword("SandiKuat123!");

    // Custom role with ONLY beranda:view to prove dynamic Hak Akses targeting
    const customRoleRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO roles (slug, name, description, is_system)
       VALUES ('custom_beranda_only', 'Khusus Beranda', 'Hanya beranda:view', false)
       RETURNING id`
    );
    const customRoleId = customRoleRes.rows[0].id;
    await testDb.pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions WHERE code = 'beranda:view'`,
      [customRoleId]
    );

    const insertUser = async (
      username: string,
      roleId: number,
      isActive = true
    ) => {
      const res = await testDb.pool.query<{ id: number }>(
        `INSERT INTO users (username, email, nama_lengkap, password_hash, role_id, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [username, `${username}@toko.id`, username, pwHash, roleId, isActive]
      );
      return res.rows[0].id;
    };

    superAdminId = await insertUser("super_m55", roleIds.super_admin);
    managerId = await insertUser("manajer_m55", roleIds.warehouse_manager);
    staffId = await insertUser("staf_m55", roleIds.warehouse_staff);
    purchasingId = await insertUser("pembelian_m55", roleIds.purchasing_staff);
    customLimitedId = await insertUser("terbatas_m55", customRoleId);
    inactiveManagerId = await insertUser(
      "nonaktif_m55",
      roleIds.warehouse_manager,
      false
    );

    superAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(superAdminId, 1)}`;
    managerCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(managerId, 1)}`;
    staffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staffId, 1)}`;
    purchasingCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(purchasingId, 1)}`;
    customLimitedCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(customLimitedId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, setup_completed_at)
       VALUES ('Toko Uji M5.5', 'Jl. Notifikasi No. 71', NOW())`
    );

    const satRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO satuan (name) VALUES ('pcs') RETURNING id`
    );
    satuanId = satRes.rows[0].id;

    const g1Res = await testDb.pool.query<{ id: number }>(
      `INSERT INTO gudang (kode_gudang, nama_gudang, is_default)
       VALUES ('GDG-1', 'Gudang Utama', true) RETURNING id`
    );
    gudang1Id = g1Res.rows[0].id;

    const g2Res = await testDb.pool.query<{ id: number }>(
      `INSERT INTO gudang (kode_gudang, nama_gudang, is_default)
       VALUES ('GDG-2', 'Gudang Cabang', false) RETURNING id`
    );
    gudang2Id = g2Res.rows[0].id;

    const brgRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO barang (kode_sku, nama_barang, satuan_id, sisa_stok, stok_minimum)
       VALUES ('SKU-001', 'Kabel Listrik 10m', $1, 0, 10) RETURNING id`,
      [satuanId]
    );
    barangId = brgRes.rows[0].id;

    await testDb.pool.query(
      `INSERT INTO stok_gudang (gudang_id, barang_id, sisa_stok, stok_minimum)
       VALUES ($1, $2, 0, 5)`,
      [gudang1Id, barangId]
    );

    const pemRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO pemasok (kode_pemasok, nama_pemasok)
       VALUES ('SUP-01', 'PT Sumber Listrik') RETURNING id`
    );
    pemasokId = pemRes.rows[0].id;
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
  });

  it("triggers per-Gudang & global low/out-of-stock once, deduplicates further decreases, re-arms strictly above threshold, and targets stok:view/gudang:view", async () => {
    const db = getDb();

    // Seed initial 20 pcs in Gudang 1
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "MASUK",
            quantityDeltaCents: 2000,
            note: "Stok awal",
          },
        ],
      });
    });

    // Drop by 12 -> 8 pcs (Global <= 10 triggered; per-Gudang > 5 not triggered)
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "KELUAR",
            quantityDeltaCents: -1200,
            note: "Pengeluaran 1",
          },
        ],
      });
    });

    const mgrRes1 = await getNotifikasi(
      makeReq("http://localhost/api/notifikasi", managerCookie)
    );
    const mgrJson1 = await mgrRes1.json();
    expect(mgrRes1.status).toBe(200);
    expect(mgrJson1.total).toBe(1);
    expect(mgrJson1.items[0].groupCode).toBe("LOW_STOCK");
    expect(mgrJson1.items[0].title).toContain("Global");

    // User without stok:view or gudang:view gets 0
    const limitedRes = await getNotifikasi(
      makeReq("http://localhost/api/notifikasi", customLimitedCookie)
    );
    expect((await limitedRes.json()).total).toBe(0);

    // Inactive manager gets 0
    const inactiveCount = await testDb.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE recipient_user_id = $1`,
      [inactiveManagerId]
    );
    expect(inactiveCount.rows[0].count).toBe(0);

    // Drop by 4 -> 4 pcs (per-Gudang <= 5 triggered; global already active -> deduplicated)
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "KELUAR",
            quantityDeltaCents: -400,
            note: "Pengeluaran 2",
          },
        ],
      });
    });

    const mgrRes2 = await getNotifikasi(
      makeReq("http://localhost/api/notifikasi", managerCookie)
    );
    expect((await mgrRes2.json()).total).toBe(2);

    // Drop remaining 4 -> 0 pcs (both already active -> no spam!)
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "KELUAR",
            quantityDeltaCents: -400,
            note: "Habis",
          },
        ],
      });
    });
    const mgrRes3 = await getNotifikasi(
      makeReq("http://localhost/api/notifikasi", managerCookie)
    );
    expect((await mgrRes3.json()).total).toBe(2);

    // Partial recovery to 5 pcs (equal to per-Gudang threshold, NOT strictly above -> still armed/active)
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "MASUK",
            quantityDeltaCents: 500,
            note: "Masuk parsial",
          },
        ],
      });
    });
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "KELUAR",
            quantityDeltaCents: -100,
            note: "Turun lagi sebelum pulih",
          },
        ],
      });
    });
    const mgrRes4 = await getNotifikasi(
      makeReq("http://localhost/api/notifikasi", managerCookie)
    );
    expect((await mgrRes4.json()).total).toBe(2);

    // Full recovery to 15 pcs (strictly above 5 and 10 -> re-arms both alerts!)
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "MASUK",
            quantityDeltaCents: 1100,
            note: "Restok penuh",
          },
        ],
      });
    });

    // Drop again to 4 pcs -> both per-Gudang and global fire again!
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "KELUAR",
            quantityDeltaCents: -1100,
            note: "Turun setelah pulih",
          },
        ],
      });
    });

    const mgrRes5 = await getNotifikasi(
      makeReq("http://localhost/api/notifikasi", managerCookie)
    );
    expect((await mgrRes5.json()).total).toBe(4);
  });

  it("delivers Persetujuan submission to domain approvers (excluding submitter, ignoring personal mute) and decision to submitter", async () => {
    const db = getDb();

    // Manager mutes all optional personal preferences; APPROVAL must remain mandatory
    const prefRes = await putAkunNotifikasiRoute(
      makeReq("http://localhost/api/akun/notifikasi", managerCookie, {
        method: "PUT",
        body: {
          lowStockEnabled: false,
          operationalEnabled: false,
          securityEnabled: false,
        },
      })
    );
    const prefJson = await prefRes.json();
    expect(prefRes.status).toBe(200);
    expect(prefJson.approvalEnabled).toBe(true);
    expect(prefJson.approvalMandatory).toBe(true);

    // Create a Penyesuaian Stok doc in MENUNGGU_PERSETUJUAN and submit approval request
    const reasonRes = await testDb.pool.query<{ id: number }>(
      `SELECT id FROM adjustment_reasons LIMIT 1`
    );
    const reasonId = reasonRes.rows[0].id;
    const adjRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO penyesuaian_stok (document_number, gudang_id, reason_id, note, status, created_by, submitted_by, submitted_at)
       VALUES ('ADJ-2026-0001', $1, $2, 'Uji persetujuan notifikasi', 'MENUNGGU_PERSETUJUAN', $3, $3, NOW())
       RETURNING id`,
      [gudang1Id, reasonId, staffId]
    );
    const adjId = adjRes.rows[0].id;

    const createdReq = await db.transaction(async (tx) => {
      return createApprovalRequestInTx(tx, {
        documentType: "ADJ",
        documentId: adjId,
        documentNumber: "ADJ-2026-0001",
        submittedBy: staffId,
        gudangId: gudang1Id,
      });
    });

    // Manager (has persetujuan_inventaris:approve) receives submission notification
    const mgrNotifs = await (
      await getNotifikasi(
        makeReq("http://localhost/api/notifikasi?group=APPROVAL", managerCookie)
      )
    ).json();
    expect(mgrNotifs.total).toBe(1);
    expect(mgrNotifs.items[0].eventType).toBe("APPROVAL_SUBMITTED");
    expect(mgrNotifs.items[0].documentNumber).toBe("ADJ-2026-0001");

    // Submitter (staff) does NOT receive submission notification
    const staffNotifsBefore = await (
      await getNotifikasi(
        makeReq("http://localhost/api/notifikasi?group=APPROVAL", staffCookie)
      )
    ).json();
    expect(staffNotifsBefore.total).toBe(0);

    // Purchasing staff (lacks persetujuan_inventaris:approve) does NOT receive it
    const purchNotifs = await (
      await getNotifikasi(
        makeReq(
          "http://localhost/api/notifikasi?group=APPROVAL",
          purchasingCookie
        )
      )
    ).json();
    expect(purchNotifs.total).toBe(0);

    // Reject the request -> submitter receives DITOLAK notification with document href
    await rejectPersetujuan(
      createdReq.id,
      "Jumlah selisih perlu verifikasi ulang",
      {
        id: managerId,
        username: "manajer_m55",
        roleSlug: "warehouse_manager",
        isSuperAdmin: false,
        permissions: ["persetujuan:view", "persetujuan_inventaris:approve"],
      },
      db
    );

    const staffNotifsAfter = await (
      await getNotifikasi(
        makeReq("http://localhost/api/notifikasi?group=APPROVAL", staffCookie)
      )
    ).json();
    expect(staffNotifsAfter.total).toBe(1);
    expect(staffNotifsAfter.items[0].eventType).toBe("APPROVAL_REJECTED");
    expect(staffNotifsAfter.items[0].documentNumber).toBe("ADJ-2026-0001");
    expect(staffNotifsAfter.items[0].href).toBe(`/inventaris/penyesuaian/${adjId}`);
  });

  it("delivers Transfer Stok Dalam Perjalanan to transfer_stok:receive and overdue POs (1x per PO respecting overduePoGraceDays) to pesanan_pembelian:view", async () => {
    const db = getDb();

    // Seed stock so transfer can dispatch
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "MASUK",
            quantityDeltaCents: 3000,
            note: "Stok transfer",
          },
        ],
      });
    });

    // Manager mutes OPERATIONAL; staff keeps it enabled
    await putAkunNotifikasiRoute(
      makeReq("http://localhost/api/akun/notifikasi", managerCookie, {
        method: "PUT",
        body: {
          lowStockEnabled: true,
          operationalEnabled: false,
          securityEnabled: true,
        },
      })
    );

    // Dispatch Transfer Stok (DUA_TAHAP -> DALAM_PERJALANAN)
    const trf = await createTransferStok(
      db,
      {
        sourceGudangId: gudang1Id,
        destGudangId: gudang2Id,
        mode: "DUA_TAHAP",
        action: "DISPATCH",
        notes: null,
        items: [{ barangId, quantity: "5.00", notes: null }],
      },
      { id: superAdminId, username: "super_m55" }
    );
    expect(trf.status).toBe("DALAM_PERJALANAN");

    // Staff (has transfer_stok:receive and operationalEnabled=true) gets notification
    const staffTrf = await (
      await getNotifikasi(
        makeReq(
          "http://localhost/api/notifikasi?group=OPERATIONAL",
          staffCookie
        )
      )
    ).json();
    expect(staffTrf.total).toBe(1);
    expect(staffTrf.items[0].eventType).toBe("TRANSFER_IN_TRANSIT");
    expect(staffTrf.items[0].documentNumber).toBe(trf.documentNumber);

    // Manager muted OPERATIONAL -> gets 0
    const mgrTrf = await (
      await getNotifikasi(
        makeReq(
          "http://localhost/api/notifikasi?group=OPERATIONAL",
          managerCookie
        )
      )
    ).json();
    expect(mgrTrf.total).toBe(0);

    // Overdue PO test (overduePoGraceDays = 2)
    // PO-1: expected 5 days ago, DITERBITKAN -> OVERDUE
    const po1 = await testDb.pool.query<{ id: number }>(
      `INSERT INTO pesanan_pembelian (document_number, pemasok_id, gudang_id, expected_date, status, created_by)
       VALUES ('PO-2026-0001', $1, $2, NOW() - INTERVAL '5 days', 'DITERBITKAN', $3)
       RETURNING id`,
      [pemasokId, gudang1Id, purchasingId]
    );
    // PO-2: expected 1 day ago, DITERBITKAN -> within 2-day grace -> NOT overdue
    await testDb.pool.query(
      `INSERT INTO pesanan_pembelian (document_number, pemasok_id, gudang_id, expected_date, status, created_by)
       VALUES ('PO-2026-0002', $1, $2, NOW() - INTERVAL '1 day', 'DITERBITKAN', $3)`,
      [pemasokId, gudang1Id, purchasingId]
    );
    // PO-3: expected 10 days ago, SELESAI -> NOT overdue
    await testDb.pool.query(
      `INSERT INTO pesanan_pembelian (document_number, pemasok_id, gudang_id, expected_date, status, created_by)
       VALUES ('PO-2026-0003', $1, $2, NOW() - INTERVAL '10 days', 'SELESAI', $3)`,
      [pemasokId, gudang1Id, purchasingId]
    );

    // Poll unread-count twice -> PO-1 triggers exactly once!
    const poll1 = await getUnreadCount(
      makeReq(
        "http://localhost/api/notifikasi/unread-count",
        purchasingCookie
      )
    );
    expect(poll1.status).toBe(200);
    expect((await poll1.json()).unreadCount).toBe(1);

    const poll2 = await getUnreadCount(
      makeReq(
        "http://localhost/api/notifikasi/unread-count",
        purchasingCookie
      )
    );
    expect((await poll2.json()).unreadCount).toBe(1);

    const purchPo = await (
      await getNotifikasi(
        makeReq(
          "http://localhost/api/notifikasi?group=OPERATIONAL",
          purchasingCookie
        )
      )
    ).json();
    expect(purchPo.total).toBe(1);
    expect(purchPo.items[0].eventType).toBe("PO_OVERDUE");
    expect(purchPo.items[0].documentNumber).toBe("PO-2026-0001");
    expect(purchPo.items[0].href).toBe(`/pembelian/pesanan/${po1.rows[0].id}`);

    // Custom limited user (lacks pesanan_pembelian:view) gets 0
    const limitedPo = await (
      await getNotifikasi(
        makeReq("http://localhost/api/notifikasi", customLimitedCookie)
      )
    ).json();
    expect(limitedPo.total).toBe(0);
  });

  it("delivers personal SECURITY notifications on Super Admin password reset and Peran change", async () => {
    const resetRes = await postResetPassword(
      makeReq(
        `http://localhost/api/admin/users/${staffId}/reset-password`,
        superAdminCookie,
        {
          method: "POST",
          body: { password: "SandiBaru123!" },
        }
      ),
      { params: Promise.resolve({ id: String(staffId) }) }
    );
    expect(resetRes.status).toBe(200);

    const roleRes = await patchAdminUser(
      makeReq(
        `http://localhost/api/admin/users/${staffId}`,
        superAdminCookie,
        {
          method: "PATCH",
          body: { roleId: roleIds.viewer },
        }
      ),
      { params: Promise.resolve({ id: String(staffId) }) }
    );
    expect(roleRes.status).toBe(200);

    // Note: password reset incremented session_version to 2
    const freshStaffCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(staffId, 2)}`;
    const secNotifs = await (
      await getNotifikasi(
        makeReq(
          "http://localhost/api/notifikasi?group=SECURITY",
          freshStaffCookie
        )
      )
    ).json();
    expect(secNotifs.total).toBe(2);
    const eventTypes = secNotifs.items.map(
      (i: { eventType: string }) => i.eventType
    );
    expect(eventTypes).toContain("SECURITY_PASSWORD_RESET");
    expect(eventTypes).toContain("SECURITY_ROLE_CHANGED");
  });

  it("enforces global /api/pengaturan/notifikasi toggles (logged to Log Sistem), read/read-all lifecycle, and 90-day read-only cleanup without touching audit_log", async () => {
    // Non-admin blocked with 403
    const forbiddenRes = await putNotifikasiSettingsRoute(
      makeReq("http://localhost/api/pengaturan/notifikasi", staffCookie, {
        method: "PUT",
        body: {
          lowStock: false,
          approval: true,
          operational: true,
          security: true,
        },
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // Super Admin disables LOW_STOCK globally
    const saveRes = await putNotifikasiSettingsRoute(
      makeReq("http://localhost/api/pengaturan/notifikasi", superAdminCookie, {
        method: "PUT",
        body: {
          lowStock: false,
          approval: true,
          operational: true,
          security: true,
        },
      })
    );
    expect(saveRes.status).toBe(200);
    expect((await saveRes.json()).lowStock).toBe(false);

    // Verify GET returns updated settings
    const getRes = await getNotifikasiSettingsRoute(
      makeReq("http://localhost/api/pengaturan/notifikasi", superAdminCookie)
    );
    expect((await getRes.json()).lowStock).toBe(false);

    // Verify logged to Log Sistem (audit_log stream = 'SYSTEM')
    const auditRows = await testDb.pool.query<{
      stream: string;
      action: string;
      entity_id: string;
    }>(
      `SELECT stream, action, entity_id FROM audit_log WHERE action = 'SETTINGS_UPDATE' AND entity_id = 'notifikasi'`
    );
    expect(auditRows.rows.length).toBe(1);
    expect(auditRows.rows[0].stream).toBe("SYSTEM");

    // Low-stock drop while globally disabled produces 0 notifications
    const db = getDb();
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "MASUK",
            quantityDeltaCents: 1500,
            note: "Seed",
          },
        ],
      });
    });
    await db.transaction(async (tx) => {
      await postWarehouseMutationsInTx(tx, {
        userId: superAdminId,
        lines: [
          {
            gudangId: gudang1Id,
            barangId,
            type: "KELUAR",
            quantityDeltaCents: -1300,
            note: "Drop while disabled",
          },
        ],
      });
    });
    const mgrNotifs = await (
      await getNotifikasi(
        makeReq("http://localhost/api/notifikasi", managerCookie)
      )
    ).json();
    expect(mgrNotifs.total).toBe(0);

    // Verify read, cross-user 404 isolation, mark-all-read, and 90-day cleanup
    const insRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO notifications (recipient_user_id, group_code, event_type, title, message, is_read, read_at, created_at)
       VALUES
         ($1, 'SECURITY', 'SECURITY_PASSWORD_RESET', 'Old Read', 'Should be purged', true, NOW() - INTERVAL '95 days', NOW() - INTERVAL '95 days'),
         ($1, 'SECURITY', 'SECURITY_PASSWORD_RESET', 'Old Unread', 'Must stay', false, NULL, NOW() - INTERVAL '95 days'),
         ($1, 'SECURITY', 'SECURITY_ROLE_CHANGED', 'Recent Unread 1', 'Mark single', false, NULL, NOW()),
         ($1, 'SECURITY', 'SECURITY_ROLE_CHANGED', 'Recent Unread 2', 'Mark all', false, NULL, NOW())
       RETURNING id`,
      [staffId]
    );
    const [oldReadId, oldUnreadId, recent1Id] = insRes.rows.map((r) => r.id);

    // Backdate audit_log row to 95 days ago to verify cleanup NEVER touches audit_log
    await testDb.pool.query(
      `UPDATE audit_log SET created_at = NOW() - INTERVAL '95 days' WHERE entity_id = 'notifikasi'`
    );

    // Polling unread-count triggers 90-day cleanup of old READ notifications only
    const pollRes = await getUnreadCount(
      makeReq("http://localhost/api/notifikasi/unread-count", staffCookie)
    );
    expect((await pollRes.json()).unreadCount).toBe(3);

    const remainingIds = (
      await testDb.pool.query<{ id: number }>(
        `SELECT id FROM notifications WHERE recipient_user_id = $1`,
        [staffId]
      )
    ).rows.map((r) => r.id);
    expect(remainingIds).not.toContain(oldReadId);
    expect(remainingIds).toContain(oldUnreadId);

    // audit_log row must remain untouched
    const auditAfter = await testDb.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_log WHERE entity_id = 'notifikasi'`
    );
    expect(auditAfter.rows[0].count).toBe(1);

    // Cross-user mark-read must return 404
    const crossUserRes = await patchMarkRead(
      makeReq(
        `http://localhost/api/notifikasi/${recent1Id}/read`,
        managerCookie,
        { method: "PATCH" }
      ),
      { params: Promise.resolve({ id: String(recent1Id) }) }
    );
    expect(crossUserRes.status).toBe(404);

    // Owner marks single notification read
    const singleReadRes = await patchMarkRead(
      makeReq(
        `http://localhost/api/notifikasi/${recent1Id}/read`,
        staffCookie,
        { method: "PATCH" }
      ),
      { params: Promise.resolve({ id: String(recent1Id) }) }
    );
    const singleReadJson = await singleReadRes.json();
    expect(singleReadRes.status).toBe(200);
    expect(singleReadJson.unreadCount).toBe(2);

    // Owner marks all remaining notifications read
    const readAllRes = await postReadAll(
      makeReq("http://localhost/api/notifikasi/read-all", staffCookie, {
        method: "POST",
      })
    );
    const readAllJson = await readAllRes.json();
    expect(readAllRes.status).toBe(200);
    expect(readAllJson.updatedCount).toBe(2);
    expect(readAllJson.unreadCount).toBe(0);

    // Verify GET /api/akun/notifikasi returns defaults + mandatory approval
    const akunGet = await getAkunNotifikasiRoute(
      makeReq("http://localhost/api/akun/notifikasi", staffCookie)
    );
    expect(akunGet.status).toBe(200);
    expect(await akunGet.json()).toEqual({
      lowStockEnabled: true,
      approvalEnabled: true,
      operationalEnabled: true,
      securityEnabled: true,
      approvalMandatory: true,
    });

    // Fractional page/pageSize must be floored cleanly without 500 PG error
    const fracRes = await getNotifikasi(
      makeReq(
        "http://localhost/api/notifikasi?page=1.5&pageSize=10.5",
        staffCookie
      )
    );
    expect(fracRes.status).toBe(200);
    const fracJson = await fracRes.json();
    expect(fracJson.page).toBe(1);
    expect(fracJson.pageSize).toBe(10);
  });
});
