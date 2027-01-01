import { and, asc, desc, eq, gte, ilike, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { auditLog, users } from "@/db/schema";
import {
  AUDIT_STREAMS,
  type ActivityLogItem,
  type AuditStream,
} from "@/lib/audit-constants";
import { escapeIlike } from "@/lib/sql-utils";
import { getKeamananSettings, type AuditRetention } from "@/lib/system-settings";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const RETENTION_CLEANUP_THROTTLE_MS = 60 * 60 * 1000; // 1 hour

let lastRetentionCleanupAtMs = 0;

export function resetRetentionCleanupThrottleForTest(): void {
  lastRetentionCleanupAtMs = 0;
}

export function getRetentionYears(retention: AuditRetention): number | null {
  switch (retention) {
    case "1_YEAR":
      return 1;
    case "2_YEARS":
      return 2;
    case "5_YEARS":
      return 5;
    case "PERMANENT":
    default:
      return null;
  }
}

export async function cleanupExpiredAuditLogs(options?: {
  force?: boolean;
  now?: Date;
  db?: AppDatabase;
}): Promise<{
  deletedCount: number;
  retention: AuditRetention;
  skipped: boolean;
}> {
  const now = options?.now ?? new Date();
  const force = options?.force ?? false;

  if (!force && now.getTime() - lastRetentionCleanupAtMs < RETENTION_CLEANUP_THROTTLE_MS) {
    const keamanan = await getKeamananSettings();
    return { deletedCount: 0, retention: keamanan.auditRetention, skipped: true };
  }

  const keamanan = await getKeamananSettings();
  lastRetentionCleanupAtMs = now.getTime();

  const years = getRetentionYears(keamanan.auditRetention);
  if (years === null) {
    return { deletedCount: 0, retention: "PERMANENT", skipped: false };
  }

  const cutoff = new Date(now.getTime());
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);

  const db = options?.db ?? getDb();
  const deleted = await db
    .delete(auditLog)
    .where(lt(auditLog.createdAt, cutoff))
    .returning({ id: auditLog.id });

  return {
    deletedCount: deleted.length,
    retention: keamanan.auditRetention,
    skipped: false,
  };
}

export function parseWibDateBoundary(
  raw: string | null | undefined,
  bound: "start" | "end"
): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!DATE_ONLY_REGEX.test(trimmed)) return null;
  const iso =
    bound === "start"
      ? `${trimmed}T00:00:00.000+07:00`
      : `${trimmed}T23:59:59.999+07:00`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface ListActivityLogsParams {
  stream?: AuditStream | null;
  from?: string | null;
  to?: string | null;
  actorUserId?: number | null;
  action?: string | null;
  q?: string | null;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
  includeFilterOptions?: boolean;
}

export interface ActivityLogFilterOptions {
  actors: Array<{ id: number; username: string; namaLengkap: string | null }>;
  actions: string[];
}

export interface ListActivityLogsResult {
  items: ActivityLogItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filterOptions?: ActivityLogFilterOptions;
}

const MAX_EXPORT_ROWS = 10_000;

export async function listActivityLogs(
  params: ListActivityLogsParams,
  db: AppDatabase = getDb()
): Promise<ListActivityLogsResult> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));

  const conditions: SQL[] = [];

  if (params.stream && (AUDIT_STREAMS as readonly string[]).includes(params.stream)) {
    conditions.push(eq(auditLog.stream, params.stream));
  }

  const fromDate = parseWibDateBoundary(params.from, "start");
  if (fromDate) {
    conditions.push(gte(auditLog.createdAt, fromDate));
  }

  const toDate = parseWibDateBoundary(params.to, "end");
  if (toDate) {
    conditions.push(lte(auditLog.createdAt, toDate));
  }

  if (params.actorUserId && Number.isInteger(params.actorUserId) && params.actorUserId > 0) {
    conditions.push(
      or(
        eq(auditLog.actorUserId, params.actorUserId),
        eq(auditLog.targetUserId, params.actorUserId)
      )!
    );
  }

  const action = params.action?.trim();
  if (action) {
    conditions.push(eq(auditLog.action, action));
  }

  const q = params.q?.trim();
  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(auditLog.documentNumber, pattern),
        ilike(auditLog.details, pattern),
        ilike(auditLog.actorUsername, pattern),
        ilike(auditLog.targetUsername, pattern),
        ilike(auditLog.entityId, pattern),
        ilike(auditLog.entityType, pattern),
        sql`COALESCE(${auditLog.metadata}::text, '') ILIKE ${pattern}`
      )!
    );
  }

  const whereClause =
    conditions.length === 0
      ? undefined
      : conditions.length === 1
        ? conditions[0]
        : and(...conditions);

  const countRows = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(whereClause);
  const total = Number(countRows[0]?.total ?? 0);

  const limit = params.exportAll ? MAX_EXPORT_ROWS : pageSize;
  const offset = params.exportAll ? 0 : (page - 1) * pageSize;

  const rows = await db
    .select()
    .from(auditLog)
    .where(whereClause)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit)
    .offset(offset);

  const items: ActivityLogItem[] = rows.map((row) => ({
    id: row.id,
    stream: (AUDIT_STREAMS as readonly string[]).includes(row.stream)
      ? (row.stream as AuditStream)
      : "SYSTEM",
    actorUserId: row.actorUserId,
    actorUsername: row.actorUsername,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    documentNumber: row.documentNumber,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    ipAddress: row.ipAddress,
    targetUserId: row.targetUserId,
    targetUsername: row.targetUsername,
    details: row.details,
    createdAt: row.createdAt.toISOString(),
  }));

  let filterOptions: ActivityLogFilterOptions | undefined;
  if (params.includeFilterOptions) {
    const [actorRows, actionRows] = await Promise.all([
      db
        .select({
          id: users.id,
          username: users.username,
          namaLengkap: users.namaLengkap,
        })
        .from(users)
        .orderBy(asc(users.username)),
      db
        .selectDistinct({ action: auditLog.action })
        .from(auditLog)
        .where(params.stream ? eq(auditLog.stream, params.stream) : undefined)
        .orderBy(asc(auditLog.action)),
    ]);

    filterOptions = {
      actors: actorRows,
      actions: actionRows.map((r) => r.action),
    };
  }

  return {
    items,
    pagination: {
      page: params.exportAll ? 1 : page,
      pageSize: params.exportAll ? items.length : pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    ...(filterOptions ? { filterOptions } : {}),
  };
}
