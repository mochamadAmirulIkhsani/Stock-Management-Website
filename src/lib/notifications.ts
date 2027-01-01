import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  barang,
  gudang,
  notificationAlertStates,
  notifications,
  satuan,
  stokGudang,
  userNotificationPreferences,
  users,
} from "@/db/schema";
import {
  DEFAULT_USER_NOTIFICATION_PREFERENCES,
  NOTIFICATION_GROUPS,
  NOTIFICATION_READ_RETENTION_DAYS,
  type NotificationEventType,
  type NotificationGroup,
  type NotificationItemView,
  type NotifikasiSettings,
  type UserNotificationPreferencesView,
} from "@/lib/notifications-constants";
import {
  APPROVAL_DOC_TYPE_LABELS,
  getApprovalDocumentHref,
  type ApprovalDocumentType,
  type ApprovalDomain,
} from "@/lib/persetujuan-constants";
import { SYSTEM_ROLE_SLUGS, type PermissionCode } from "@/lib/rbac";
import {
  getNotifikasiSettings,
  getPembelianSettings,
} from "@/lib/system-settings";

export type NotificationTx = Pick<
  AppDatabase,
  "select" | "insert" | "update" | "execute"
>;

function parseDecimalToCentsLocal(raw: string): number {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const cents = Number(wholePart) * 100 + Number(paddedFrac);
  return negative ? -cents : cents;
}

function formatQtyDisplay(raw: string): string {
  const num = Number(raw);
  if (Number.isNaN(num)) return raw;
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

function isGroupGloballyEnabled(
  settings: NotifikasiSettings,
  groupCode: NotificationGroup
): boolean {
  switch (groupCode) {
    case "LOW_STOCK":
      return settings.lowStock;
    case "APPROVAL":
      return settings.approval;
    case "OPERATIONAL":
      return settings.operational;
    case "SECURITY":
      return settings.security;
  }
}

async function resolveActiveRecipientsInTx(
  tx: NotificationTx,
  options: {
    groupCode: NotificationGroup;
    requiredPermissions?: readonly PermissionCode[];
    explicitRecipientIds?: readonly number[];
    excludeUserIds?: readonly number[];
  }
): Promise<number[]> {
  const globalSettings = await getNotifikasiSettings(tx);
  if (!isGroupGloballyEnabled(globalSettings, options.groupCode)) {
    return [];
  }

  let candidateIds: number[] = [];

  if (options.explicitRecipientIds && options.explicitRecipientIds.length > 0) {
    const uniqueExplicit = Array.from(new Set(options.explicitRecipientIds));
    const activeRows = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, uniqueExplicit), eq(users.isActive, true)));
    candidateIds = activeRows.map((r) => r.id);
  } else if (
    options.requiredPermissions &&
    options.requiredPermissions.length > 0
  ) {
    const permList = sql.join(
      options.requiredPermissions.map((p) => sql`${p}`),
      sql`, `
    );
    const res = await tx.execute<{ id: number }>(sql`
      SELECT DISTINCT u.id
      FROM users u
      INNER JOIN roles r ON r.id = u.role_id
      LEFT JOIN role_permissions rp ON rp.role_id = r.id
      LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE u.is_active = true
        AND (
          r.slug = ${SYSTEM_ROLE_SLUGS.SUPER_ADMIN}
          OR p.code IN (${permList})
        )
    `);
    candidateIds = res.rows.map((r) => Number(r.id));
  }

  if (options.excludeUserIds && options.excludeUserIds.length > 0) {
    const excluded = new Set(options.excludeUserIds);
    candidateIds = candidateIds.filter((id) => !excluded.has(id));
  }

  if (candidateIds.length === 0) {
    return [];
  }

  // APPROVAL notifications are always mandatory for approvers and cannot be muted.
  if (options.groupCode === "APPROVAL") {
    return candidateIds;
  }

  const prefRows = await tx
    .select()
    .from(userNotificationPreferences)
    .where(inArray(userNotificationPreferences.userId, candidateIds));

  const prefByUser = new Map(prefRows.map((p) => [p.userId, p]));

  return candidateIds.filter((userId) => {
    const pref = prefByUser.get(userId);
    if (!pref) return true;
    switch (options.groupCode) {
      case "LOW_STOCK":
        return pref.lowStockEnabled;
      case "OPERATIONAL":
        return pref.operationalEnabled;
      case "SECURITY":
        return pref.securityEnabled;
    }
  });
}

async function insertNotificationsForUsersInTx(
  tx: NotificationTx,
  recipientIds: readonly number[],
  payload: {
    groupCode: NotificationGroup;
    eventType: NotificationEventType;
    title: string;
    message: string;
    documentType?: string | null;
    documentId?: number | null;
    documentNumber?: string | null;
    href?: string | null;
    dedupKey?: string | null;
  }
): Promise<number> {
  if (recipientIds.length === 0) return 0;

  const now = new Date();
  await tx.insert(notifications).values(
    recipientIds.map((recipientUserId) => ({
      recipientUserId,
      groupCode: payload.groupCode,
      eventType: payload.eventType,
      title: payload.title,
      message: payload.message,
      documentType: payload.documentType ?? null,
      documentId: payload.documentId ?? null,
      documentNumber: payload.documentNumber ?? null,
      href: payload.href ?? null,
      dedupKey: payload.dedupKey ?? null,
      isRead: false,
      readAt: null,
      createdAt: now,
    }))
  );

  return recipientIds.length;
}

export interface LowStockEvaluationInput {
  pairDeltas: ReadonlyMap<string, { gudangId: number; barangId: number; netDeltaCents: number }>;
  barangDeltas: ReadonlyMap<number, number>;
}

/**
 * Evaluates per-Gudang (`stok_gudang.stok_minimum` when set) and global
 * (`barang.stok_minimum`) low/out-of-stock thresholds inside the stock mutation
 * transaction. Deduplicates alerts via `notification_alert_states` until
 * Sisa Stok recovers strictly above threshold.
 */
export async function evaluateLowStockAlertsInTx(
  tx: NotificationTx,
  input: LowStockEvaluationInput
): Promise<void> {
  if (input.pairDeltas.size === 0 && input.barangDeltas.size === 0) {
    return;
  }

  const now = new Date();
  const globalSettings = await getNotifikasiSettings(tx);
  let cachedRecipients: number[] | null = null;

  async function getLowStockRecipients(): Promise<number[]> {
    if (cachedRecipients !== null) return cachedRecipients;
    cachedRecipients = await resolveActiveRecipientsInTx(tx, {
      groupCode: "LOW_STOCK",
      requiredPermissions: ["stok:view", "gudang:view"],
    });
    return cachedRecipients;
  }

  // 1. Per-Gudang threshold evaluation (only when stok_gudang.stok_minimum IS NOT NULL)
  for (const { gudangId, barangId, netDeltaCents } of input.pairDeltas.values()) {
    const [row] = await tx
      .select({
        sisaStok: stokGudang.sisaStok,
        stokMinimum: stokGudang.stokMinimum,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
      })
      .from(stokGudang)
      .innerJoin(gudang, eq(stokGudang.gudangId, gudang.id))
      .innerJoin(barang, eq(stokGudang.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(
        and(eq(stokGudang.gudangId, gudangId), eq(stokGudang.barangId, barangId))
      )
      .limit(1);

    if (!row || row.stokMinimum === null) {
      continue;
    }

    const qtyCents = parseDecimalToCentsLocal(String(row.sisaStok));
    const thresholdCents = parseDecimalToCentsLocal(String(row.stokMinimum));
    const dedupKey = `low_stock:gudang:${gudangId}:barang:${barangId}`;

    if (qtyCents > thresholdCents && qtyCents > 0) {
      await tx
        .update(notificationAlertStates)
        .set({
          isActive: false,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(notificationAlertStates.dedupKey, dedupKey),
            eq(notificationAlertStates.isActive, true)
          )
        );
      continue;
    }

    const isTriggered =
      netDeltaCents < 0 &&
      (qtyCents === 0 || (thresholdCents > 0 && qtyCents <= thresholdCents));
    if (!isTriggered || !globalSettings.lowStock) {
      continue;
    }

    const [existingState] = await tx
      .select({ isActive: notificationAlertStates.isActive })
      .from(notificationAlertStates)
      .where(eq(notificationAlertStates.dedupKey, dedupKey))
      .limit(1);

    if (existingState?.isActive) {
      continue;
    }

    const isOutOfStock = qtyCents === 0;
    const alertLevel = isOutOfStock ? "OUT_OF_STOCK" : "LOW_STOCK";

    await tx
      .insert(notificationAlertStates)
      .values({
        dedupKey,
        groupCode: "LOW_STOCK",
        alertLevel,
        isActive: true,
        lastTriggeredAt: now,
        resolvedAt: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: notificationAlertStates.dedupKey,
        set: {
          alertLevel,
          isActive: true,
          lastTriggeredAt: now,
          resolvedAt: null,
          updatedAt: now,
        },
      });

    const recipients = await getLowStockRecipients();
    await insertNotificationsForUsersInTx(tx, recipients, {
      groupCode: "LOW_STOCK",
      eventType: isOutOfStock ? "OUT_OF_STOCK" : "LOW_STOCK",
      title: isOutOfStock
        ? `Stok Habis di ${row.namaGudang}`
        : `Stok Menipis di ${row.namaGudang}`,
      message: `[${row.kodeSku}] ${row.namaBarang} di ${row.namaGudang} tersisa ${formatQtyDisplay(String(row.sisaStok))} ${row.satuanName} (stok minimum gudang: ${formatQtyDisplay(String(row.stokMinimum))} ${row.satuanName}).`,
      href: `/inventaris/sisa-stok?gudangId=${gudangId}`,
      dedupKey,
    });
  }

  // 2. Global barang.stok_minimum evaluation
  for (const [barangId, netDeltaCents] of input.barangDeltas.entries()) {
    const [row] = await tx
      .select({
        sisaStok: barang.sisaStok,
        stokMinimum: barang.stokMinimum,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(barang.id, barangId))
      .limit(1);

    if (!row) continue;

    const qtyCents = parseDecimalToCentsLocal(String(row.sisaStok));
    const thresholdCents = parseDecimalToCentsLocal(String(row.stokMinimum));
    const dedupKey = `low_stock:global:barang:${barangId}`;

    if (qtyCents > thresholdCents && qtyCents > 0) {
      await tx
        .update(notificationAlertStates)
        .set({
          isActive: false,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(notificationAlertStates.dedupKey, dedupKey),
            eq(notificationAlertStates.isActive, true)
          )
        );
      continue;
    }

    const isTriggered =
      netDeltaCents < 0 &&
      (qtyCents === 0 || (thresholdCents > 0 && qtyCents <= thresholdCents));
    if (!isTriggered || !globalSettings.lowStock) {
      continue;
    }

    const [existingState] = await tx
      .select({ isActive: notificationAlertStates.isActive })
      .from(notificationAlertStates)
      .where(eq(notificationAlertStates.dedupKey, dedupKey))
      .limit(1);

    if (existingState?.isActive) {
      continue;
    }

    const isOutOfStock = qtyCents === 0;
    const alertLevel = isOutOfStock ? "OUT_OF_STOCK" : "LOW_STOCK";

    await tx
      .insert(notificationAlertStates)
      .values({
        dedupKey,
        groupCode: "LOW_STOCK",
        alertLevel,
        isActive: true,
        lastTriggeredAt: now,
        resolvedAt: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: notificationAlertStates.dedupKey,
        set: {
          alertLevel,
          isActive: true,
          lastTriggeredAt: now,
          resolvedAt: null,
          updatedAt: now,
        },
      });

    const recipients = await getLowStockRecipients();
    await insertNotificationsForUsersInTx(tx, recipients, {
      groupCode: "LOW_STOCK",
      eventType: isOutOfStock ? "OUT_OF_STOCK" : "LOW_STOCK",
      title: isOutOfStock ? "Stok Global Habis" : "Stok Global Menipis",
      message: `[${row.kodeSku}] ${row.namaBarang} memiliki total Sisa Stok ${formatQtyDisplay(String(row.sisaStok))} ${row.satuanName} (stok minimum global: ${formatQtyDisplay(String(row.stokMinimum))} ${row.satuanName}).`,
      href: "/inventaris/sisa-stok",
      dedupKey,
    });
  }
}

/**
 * Trigger 2a: New Persetujuan submission -> active users holding domain approve permission (excluding submitter).
 */
export async function notifyApprovalSubmittedInTx(
  tx: NotificationTx,
  input: {
    domain: ApprovalDomain;
    documentType: ApprovalDocumentType;
    documentId: number;
    documentNumber: string;
    submittedBy: number;
    cycleNumber: number;
    isResubmission?: boolean;
  }
): Promise<void> {
  const requiredPermission: PermissionCode =
    input.domain === "PEMBELIAN"
      ? "persetujuan_pembelian:approve"
      : "persetujuan_inventaris:approve";

  const recipients = await resolveActiveRecipientsInTx(tx, {
    groupCode: "APPROVAL",
    requiredPermissions: [requiredPermission],
    excludeUserIds: [input.submittedBy],
  });

  const docLabel = APPROVAL_DOC_TYPE_LABELS[input.documentType];
  const title = input.isResubmission
    ? `Pengajuan Ulang Persetujuan ${docLabel}`
    : `Permintaan Persetujuan ${docLabel}`;

  await insertNotificationsForUsersInTx(tx, recipients, {
    groupCode: "APPROVAL",
    eventType: "APPROVAL_SUBMITTED",
    title,
    message: `Dokumen ${docLabel} ${input.documentNumber} menunggu persetujuan Anda.`,
    documentType: input.documentType,
    documentId: input.documentId,
    documentNumber: input.documentNumber,
    href: "/persetujuan/menunggu",
    dedupKey: `approval:submit:${input.documentType}:${input.documentId}:c${input.cycleNumber}`,
  });
}

/**
 * Trigger 2b: Persetujuan decision (DISETUJUI / DITOLAK) -> submitter.
 */
export async function notifyApprovalDecidedInTx(
  tx: NotificationTx,
  input: {
    decision: "DISETUJUI" | "DITOLAK";
    documentType: ApprovalDocumentType;
    documentId: number;
    documentNumber: string;
    submittedBy: number;
    decidedByUsername: string;
    note?: string | null;
    cycleNumber: number;
  }
): Promise<void> {
  const recipients = await resolveActiveRecipientsInTx(tx, {
    groupCode: "APPROVAL",
    explicitRecipientIds: [input.submittedBy],
  });

  const docLabel = APPROVAL_DOC_TYPE_LABELS[input.documentType];
  const isApproved = input.decision === "DISETUJUI";
  const title = isApproved
    ? `${docLabel} Disetujui`
    : `${docLabel} Ditolak`;
  const noteSuffix = input.note ? ` Catatan: ${input.note}` : "";

  await insertNotificationsForUsersInTx(tx, recipients, {
    groupCode: "APPROVAL",
    eventType: isApproved ? "APPROVAL_APPROVED" : "APPROVAL_REJECTED",
    title,
    message: `Dokumen ${docLabel} ${input.documentNumber} telah ${isApproved ? "disetujui" : "ditolak"} oleh @${input.decidedByUsername}.${noteSuffix}`,
    documentType: input.documentType,
    documentId: input.documentId,
    documentNumber: input.documentNumber,
    href: getApprovalDocumentHref(input.documentType, input.documentId),
    dedupKey: `approval:${input.decision.toLowerCase()}:${input.documentType}:${input.documentId}:c${input.cycleNumber}`,
  });
}

/**
 * Trigger 3a: Transfer Stok dispatched (Dalam Perjalanan) -> active users with `transfer_stok:receive`.
 */
export async function notifyTransferDispatchedInTx(
  tx: NotificationTx,
  input: {
    transferId: number;
    documentNumber: string;
    sourceGudangId: number;
    destGudangId: number;
  }
): Promise<void> {
  const recipients = await resolveActiveRecipientsInTx(tx, {
    groupCode: "OPERATIONAL",
    requiredPermissions: ["transfer_stok:receive"],
  });
  if (recipients.length === 0) return;

  const gdgRows = await tx
    .select({ id: gudang.id, namaGudang: gudang.namaGudang })
    .from(gudang)
    .where(inArray(gudang.id, [input.sourceGudangId, input.destGudangId]));
  const gdgMap = new Map(gdgRows.map((g) => [g.id, g.namaGudang]));
  const srcName = gdgMap.get(input.sourceGudangId) ?? "Gudang Asal";
  const dstName = gdgMap.get(input.destGudangId) ?? "Gudang Tujuan";

  await insertNotificationsForUsersInTx(tx, recipients, {
    groupCode: "OPERATIONAL",
    eventType: "TRANSFER_IN_TRANSIT",
    title: "Transfer Stok Dalam Perjalanan",
    message: `Transfer Stok ${input.documentNumber} dari ${srcName} menuju ${dstName} sedang dalam perjalanan dan siap diterima.`,
    documentType: "TRF",
    documentId: input.transferId,
    documentNumber: input.documentNumber,
    href: `/inventaris/transfer/${input.transferId}`,
    dedupKey: `transfer:in_transit:${input.transferId}`,
  });
}

/**
 * Trigger 4: Account security (password reset or role change) -> affected user.
 */
export async function notifyAccountSecurityInTx(
  tx: NotificationTx,
  input:
    | {
        kind: "PASSWORD_RESET";
        targetUserId: number;
        actorUsername: string;
      }
    | {
        kind: "ROLE_CHANGED";
        targetUserId: number;
        actorUsername: string;
        previousRoleName: string;
        newRoleName: string;
      }
): Promise<void> {
  const recipients = await resolveActiveRecipientsInTx(tx, {
    groupCode: "SECURITY",
    explicitRecipientIds: [input.targetUserId],
  });
  if (recipients.length === 0) return;

  if (input.kind === "PASSWORD_RESET") {
    await insertNotificationsForUsersInTx(tx, recipients, {
      groupCode: "SECURITY",
      eventType: "SECURITY_PASSWORD_RESET",
      title: "Kata Sandi Akun Direset",
      message: `Kata sandi akun Anda telah direset oleh @${input.actorUsername}. Silakan perbarui kata sandi Anda di Pengaturan Akun jika diperlukan.`,
      href: "/akun/pengaturan",
    });
  } else {
    await insertNotificationsForUsersInTx(tx, recipients, {
      groupCode: "SECURITY",
      eventType: "SECURITY_ROLE_CHANGED",
      title: "Peran Akun Diperbarui",
      message: `Peran akun Anda diubah oleh @${input.actorUsername} dari ${input.previousRoleName} menjadi ${input.newRoleName}.`,
      href: "/akun/pengaturan",
    });
  }
}

/**
 * Trigger 3b: Overdue Pesanan Pembelian check (deduplicated 1x per PO via `notification_alert_states`).
 */
export async function checkOverduePurchaseOrders(
  db: AppDatabase = getDb()
): Promise<number> {
  const globalSettings = await getNotifikasiSettings(db);
  if (!globalSettings.operational) {
    return 0;
  }

  const pembelianSettings = await getPembelianSettings(db);
  const graceDays = Math.max(0, pembelianSettings.overduePoGraceDays);

  const overdueRes = await db.execute<{
    id: number;
    document_number: string;
    expected_date: Date;
    pemasok_name: string;
  }>(sql`
    SELECT po.id, po.document_number, po.expected_date, p.nama_pemasok AS pemasok_name
    FROM pesanan_pembelian po
    INNER JOIN pemasok p ON p.id = po.pemasok_id
    WHERE po.status NOT IN ('SELESAI', 'DIBATALKAN')
      AND ((po.expected_date AT TIME ZONE 'Asia/Jakarta')::date + ${graceDays}::int) < (NOW() AT TIME ZONE 'Asia/Jakarta')::date
      AND NOT EXISTS (
        SELECT 1
        FROM notification_alert_states nas
        WHERE nas.dedup_key = ('po_overdue:' || po.id::text)
      )
    ORDER BY po.expected_date ASC, po.id ASC
    LIMIT 100
  `);

  if (overdueRes.rows.length === 0) {
    return 0;
  }

  let notifiedPoCount = 0;

  await db.transaction(async (tx) => {
    const recipients = await resolveActiveRecipientsInTx(tx, {
      groupCode: "OPERATIONAL",
      requiredPermissions: ["pesanan_pembelian:view"],
    });

    for (const po of overdueRes.rows) {
      const dedupKey = `po_overdue:${po.id}`;
      const claimed = await tx.execute<{ dedup_key: string }>(sql`
        INSERT INTO notification_alert_states (dedup_key, group_code, alert_level, is_active, last_triggered_at, updated_at)
        VALUES (${dedupKey}, 'OPERATIONAL', 'OVERDUE', true, NOW(), NOW())
        ON CONFLICT (dedup_key) DO NOTHING
        RETURNING dedup_key
      `);

      if (claimed.rows.length === 0) {
        continue;
      }

      notifiedPoCount += 1;
      await insertNotificationsForUsersInTx(tx, recipients, {
        groupCode: "OPERATIONAL",
        eventType: "PO_OVERDUE",
        title: "Pesanan Pembelian Terlambat",
        message: `Pesanan Pembelian ${po.document_number} (${po.pemasok_name}) telah melewati estimasi tanggal kedatangan${graceDays > 0 ? ` (+${graceDays} hari masa tenggang)` : ""}.`,
        documentType: "PO",
        documentId: po.id,
        documentNumber: po.document_number,
        href: `/pembelian/pesanan/${po.id}`,
        dedupKey,
      });
    }
  });

  return notifiedPoCount;
}

/**
 * Deletes read notifications older than 90 days. Never touches unread notifications or audit_log.
 */
export async function cleanupOldReadNotifications(
  db: AppDatabase = getDb()
): Promise<number> {
  const res = await db.execute<{ id: number }>(sql`
    DELETE FROM notifications
    WHERE is_read = true
      AND COALESCE(read_at, created_at) < NOW() - (${NOTIFICATION_READ_RETENTION_DAYS} * INTERVAL '1 day')
    RETURNING id
  `);
  return res.rows.length;
}

const MAINTENANCE_COOLDOWN_MS = 60_000;
let lastMaintenanceRunAt = 0;
let maintenanceInFlight: Promise<void> | null = null;

export function resetNotificationMaintenanceThrottle(): void {
  lastMaintenanceRunAt = 0;
}

/**
 * Runs throttled overdue-PO check and 90-day read-notification cleanup.
 * In Vitest test runs, cooldown is skipped so polling tests remain deterministic.
 */
export async function runNotificationMaintenanceTasks(
  db: AppDatabase = getDb(),
  options: { force?: boolean } = {}
): Promise<void> {
  const now = Date.now();
  const skipCooldown = options.force || Boolean(process.env.VITEST);

  if (!skipCooldown && now - lastMaintenanceRunAt < MAINTENANCE_COOLDOWN_MS) {
    return;
  }

  if (maintenanceInFlight) {
    await maintenanceInFlight;
    return;
  }

  lastMaintenanceRunAt = now;
  maintenanceInFlight = (async () => {
    try {
      await checkOverduePurchaseOrders(db);
      await cleanupOldReadNotifications(db);
    } finally {
      maintenanceInFlight = null;
    }
  })();

  await maintenanceInFlight;
}

export async function getUnreadNotificationCount(
  userId: number,
  db: AppDatabase = getDb()
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientUserId, userId),
        eq(notifications.isRead, false)
      )
    );
  return Number(row?.count ?? 0);
}

export interface ListNotificationsOptions {
  filter?: "all" | "unread" | "read";
  group?: string;
  page?: number;
  pageSize?: number;
}

export async function listUserNotifications(
  userId: number,
  options: ListNotificationsOptions = {},
  db: AppDatabase = getDb()
): Promise<{
  items: NotificationItemView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  unreadCount: number;
}> {
  const rawPage = Number(options.page ?? 1);
  const rawPageSize = Number(options.pageSize ?? 20);
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
  const pageSize = Number.isFinite(rawPageSize)
    ? Math.min(100, Math.max(1, Math.floor(rawPageSize)))
    : 20;

  const conditions = [eq(notifications.recipientUserId, userId)];
  if (options.filter === "unread") {
    conditions.push(eq(notifications.isRead, false));
  } else if (options.filter === "read") {
    conditions.push(eq(notifications.isRead, true));
  }

  if (
    options.group &&
    (NOTIFICATION_GROUPS as readonly string[]).includes(options.group)
  ) {
    conditions.push(eq(notifications.groupCode, options.group));
  }

  const whereClause = and(...conditions);

  const [countRows, rows, unreadCount] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(whereClause),
    db
      .select()
      .from(notifications)
      .where(whereClause)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    getUnreadNotificationCount(userId, db),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    items: rows.map((r) => ({
      id: r.id,
      groupCode: r.groupCode as NotificationGroup,
      eventType: r.eventType,
      title: r.title,
      message: r.message,
      documentType: r.documentType,
      documentId: r.documentId,
      documentNumber: r.documentNumber,
      href: r.href,
      isRead: r.isRead,
      readAt: r.readAt ? r.readAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    })),
    total,
    page,
    pageSize,
    totalPages,
    unreadCount,
  };
}

export async function markNotificationRead(
  userId: number,
  notificationId: number,
  db: AppDatabase = getDb()
): Promise<{ found: boolean; unreadCount: number }> {
  const now = new Date();
  const updated = await db
    .update(notifications)
    .set({
      isRead: true,
      readAt: sql`COALESCE(${notifications.readAt}, ${now})`,
    })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.recipientUserId, userId)
      )
    )
    .returning({ id: notifications.id });

  const unreadCount = await getUnreadNotificationCount(userId, db);
  return { found: updated.length > 0, unreadCount };
}

export async function markAllNotificationsRead(
  userId: number,
  db: AppDatabase = getDb()
): Promise<{ updatedCount: number; unreadCount: number }> {
  const now = new Date();
  const updated = await db
    .update(notifications)
    .set({
      isRead: true,
      readAt: now,
    })
    .where(
      and(
        eq(notifications.recipientUserId, userId),
        eq(notifications.isRead, false)
      )
    )
    .returning({ id: notifications.id });

  return { updatedCount: updated.length, unreadCount: 0 };
}

export const userNotificationPreferencesSchema = z.object({
  lowStockEnabled: z.boolean(),
  operationalEnabled: z.boolean(),
  securityEnabled: z.boolean(),
});

export async function getUserNotificationPreferences(
  userId: number,
  db: Pick<AppDatabase, "select"> = getDb()
): Promise<UserNotificationPreferencesView> {
  const [row] = await db
    .select()
    .from(userNotificationPreferences)
    .where(eq(userNotificationPreferences.userId, userId))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_USER_NOTIFICATION_PREFERENCES };
  }

  return {
    lowStockEnabled: row.lowStockEnabled,
    approvalEnabled: true,
    operationalEnabled: row.operationalEnabled,
    securityEnabled: row.securityEnabled,
    approvalMandatory: true,
  };
}

export async function updateUserNotificationPreferences(
  userId: number,
  input: z.infer<typeof userNotificationPreferencesSchema>,
  db: AppDatabase = getDb()
): Promise<UserNotificationPreferencesView> {
  const now = new Date();
  await db
    .insert(userNotificationPreferences)
    .values({
      userId,
      lowStockEnabled: input.lowStockEnabled,
      operationalEnabled: input.operationalEnabled,
      securityEnabled: input.securityEnabled,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userNotificationPreferences.userId,
      set: {
        lowStockEnabled: input.lowStockEnabled,
        operationalEnabled: input.operationalEnabled,
        securityEnabled: input.securityEnabled,
        updatedAt: now,
      },
    });

  return {
    lowStockEnabled: input.lowStockEnabled,
    approvalEnabled: true,
    operationalEnabled: input.operationalEnabled,
    securityEnabled: input.securityEnabled,
    approvalMandatory: true,
  };
}
