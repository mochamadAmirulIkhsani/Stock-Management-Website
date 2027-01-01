import { getDb, type AppDatabase } from "@/db";
import { auditLog } from "@/db/schema";
import {
  AUDIT_STREAMS,
  AUDIT_STREAM_LABELS,
  AUDIT_ACTION_LABELS,
  type AuditStream,
} from "@/lib/audit-constants";

export { AUDIT_STREAMS, AUDIT_STREAM_LABELS, AUDIT_ACTION_LABELS, type AuditStream };

export type AuditAction =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGOUT"
  | "USER_CREATE"
  | "USER_UPDATE"
  | "USER_DEACTIVATE"
  | "USER_REACTIVATE"
  | "USER_UNLOCK"
  | "PASSWORD_RESET"
  | "PASSWORD_CHANGE"
  | "SESSION_REVOKE_ALL"
  | "ROLE_CREATE"
  | "ROLE_UPDATE"
  | "ROLE_DELETE"
  | "ROLE_PERMISSIONS_UPDATE"
  | "ROLE_RESET_DEFAULTS"
  | "STOK_OPNAME"
  | "MUTASI_VOID"
  | "VALUASI_REVALUASI"
  | "BARANG_CREATE"
  | "BARANG_UPDATE"
  | "BARANG_ARCHIVE"
  | "BARANG_RESTORE"
  | "BARANG_DELETE"
  | "KATEGORI_CREATE"
  | "KATEGORI_UPDATE"
  | "KATEGORI_DELETE"
  | "MEREK_CREATE"
  | "MEREK_UPDATE"
  | "MEREK_DELETE"
  | "SATUAN_CREATE"
  | "SATUAN_UPDATE"
  | "SATUAN_DELETE"
  | "GUDANG_CREATE"
  | "GUDANG_UPDATE"
  | "GUDANG_ARCHIVE"
  | "GUDANG_RESTORE"
  | "GUDANG_DELETE"
  | "ZONA_GUDANG_CREATE"
  | "ZONA_GUDANG_UPDATE"
  | "ZONA_GUDANG_DELETE"
  | "LOKASI_GUDANG_CREATE"
  | "LOKASI_GUDANG_UPDATE"
  | "LOKASI_GUDANG_DELETE"
  | "PENYESUAIAN_CREATE"
  | "PENYESUAIAN_SUBMIT"
  | "PENYESUAIAN_POST"
  | "PENYESUAIAN_CANCEL"
  | "PENYESUAIAN_VOID"
  | "TRANSFER_CREATE"
  | "TRANSFER_UPDATE"
  | "TRANSFER_DISPATCH"
  | "TRANSFER_RECEIVE"
  | "TRANSFER_WITHDRAW"
  | "TRANSFER_CANCEL"
  | "TRANSFER_VOID"
  | "OPNAME_CREATE"
  | "OPNAME_SUBMIT"
  | "OPNAME_FINALIZE"
  | "OPNAME_WITHDRAW"
  | "OPNAME_CANCEL"
  | "OPNAME_VOID"
  | "BARANG_MASUK_CREATE"
  | "BARANG_MASUK_POST"
  | "BARANG_MASUK_CANCEL"
  | "BARANG_MASUK_VOID"
  | "BARANG_KELUAR_CREATE"
  | "BARANG_KELUAR_SUBMIT"
  | "BARANG_KELUAR_POST"
  | "BARANG_KELUAR_CANCEL"
  | "BARANG_KELUAR_VOID"
  | "PERSETUJUAN_APPROVE"
  | "PERSETUJUAN_REJECT"
  | "PERSETUJUAN_WITHDRAW"
  | "PR_CREATE"
  | "PR_UPDATE"
  | "PR_SUBMIT"
  | "PR_APPROVE_DIRECT"
  | "PR_WITHDRAW"
  | "PR_CANCEL"
  | "PO_CREATE"
  | "PO_UPDATE"
  | "PO_SUBMIT"
  | "PO_ISSUE_DIRECT"
  | "PO_WITHDRAW"
  | "PO_CANCEL"
  | "PO_SHORT_CLOSE"
  | "RETUR_PEMBELIAN_CREATE"
  | "RETUR_PEMBELIAN_POST"
  | "RETUR_PEMBELIAN_CANCEL"
  | "RETUR_PEMBELIAN_VOID"
  | "SETTINGS_UPDATE"
  | "BACKUP_DOWNLOAD"
  | "BACKUP_RESTORE"
  | "SYSTEM_INIT"
  | "SYSTEM_MIGRATION";

const USER_ACTIVITY_ACTIONS = new Set<string>([
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGOUT",
  "USER_CREATE",
  "USER_UPDATE",
  "USER_DEACTIVATE",
  "USER_REACTIVATE",
  "USER_UNLOCK",
  "PASSWORD_RESET",
  "PASSWORD_CHANGE",
  "SESSION_REVOKE_ALL",
  "ROLE_CREATE",
  "ROLE_UPDATE",
  "ROLE_DELETE",
  "ROLE_PERMISSIONS_UPDATE",
  "ROLE_RESET_DEFAULTS",
]);

const INVENTORY_CHANGE_ACTIONS = new Set<string>([
  "STOK_OPNAME",
  "MUTASI_VOID",
  "VALUASI_REVALUASI",
  "BARANG_CREATE",
  "BARANG_UPDATE",
  "BARANG_ARCHIVE",
  "BARANG_RESTORE",
  "BARANG_DELETE",
  "KATEGORI_CREATE",
  "KATEGORI_UPDATE",
  "KATEGORI_DELETE",
  "MEREK_CREATE",
  "MEREK_UPDATE",
  "MEREK_DELETE",
  "SATUAN_CREATE",
  "SATUAN_UPDATE",
  "SATUAN_DELETE",
  "GUDANG_CREATE",
  "GUDANG_UPDATE",
  "GUDANG_ARCHIVE",
  "GUDANG_RESTORE",
  "GUDANG_DELETE",
  "ZONA_GUDANG_CREATE",
  "ZONA_GUDANG_UPDATE",
  "ZONA_GUDANG_DELETE",
  "LOKASI_GUDANG_CREATE",
  "LOKASI_GUDANG_UPDATE",
  "LOKASI_GUDANG_DELETE",
]);

const OPERATIONAL_DOCUMENT_ACTIONS = new Set<string>([
  "PENYESUAIAN_CREATE",
  "PENYESUAIAN_SUBMIT",
  "PENYESUAIAN_POST",
  "PENYESUAIAN_CANCEL",
  "PENYESUAIAN_VOID",
  "TRANSFER_CREATE",
  "TRANSFER_UPDATE",
  "TRANSFER_DISPATCH",
  "TRANSFER_RECEIVE",
  "TRANSFER_WITHDRAW",
  "TRANSFER_CANCEL",
  "TRANSFER_VOID",
  "OPNAME_CREATE",
  "OPNAME_SUBMIT",
  "OPNAME_FINALIZE",
  "OPNAME_WITHDRAW",
  "OPNAME_CANCEL",
  "OPNAME_VOID",
  "BARANG_MASUK_CREATE",
  "BARANG_MASUK_POST",
  "BARANG_MASUK_CANCEL",
  "BARANG_MASUK_VOID",
  "BARANG_KELUAR_CREATE",
  "BARANG_KELUAR_SUBMIT",
  "BARANG_KELUAR_POST",
  "BARANG_KELUAR_CANCEL",
  "BARANG_KELUAR_VOID",
  "PERSETUJUAN_APPROVE",
  "PERSETUJUAN_REJECT",
  "PERSETUJUAN_WITHDRAW",
  "PR_CREATE",
  "PR_UPDATE",
  "PR_SUBMIT",
  "PR_APPROVE_DIRECT",
  "PR_WITHDRAW",
  "PR_CANCEL",
  "PO_CREATE",
  "PO_UPDATE",
  "PO_SUBMIT",
  "PO_ISSUE_DIRECT",
  "PO_WITHDRAW",
  "PO_CANCEL",
  "PO_SHORT_CLOSE",
  "RETUR_PEMBELIAN_CREATE",
  "RETUR_PEMBELIAN_POST",
  "RETUR_PEMBELIAN_CANCEL",
  "RETUR_PEMBELIAN_VOID",
]);

const SECRET_METADATA_KEY_PATTERN =
  /password|secret|apikey|api_key|token|privatekey|private_key|auth_secret/i;

export function resolveAuditStream(
  action: AuditAction,
  explicitStream?: AuditStream,
  actorUsername?: string
): AuditStream {
  if (explicitStream) return explicitStream;
  if (
    USER_ACTIVITY_ACTIONS.has(action) &&
    !(actorUsername ?? "").startsWith("CLI (")
  ) {
    return "USER_ACTIVITY";
  }
  if (INVENTORY_CHANGE_ACTIONS.has(action)) {
    return "INVENTORY_CHANGE";
  }
  if (OPERATIONAL_DOCUMENT_ACTIONS.has(action)) {
    return "OPERATIONAL_DOCUMENT";
  }
  return "SYSTEM";
}

export function sanitizeAuditMetadata(
  value: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;

  const sanitizeValue = (val: unknown): unknown => {
    if (Array.isArray(val)) {
      return val.map(sanitizeValue);
    }
    if (val && typeof val === "object") {
      return sanitizeObject(val as Record<string, unknown>);
    }
    return val;
  };

  const sanitizeObject = (obj: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SECRET_METADATA_KEY_PATTERN.test(k)) {
        continue;
      }
      out[k] = sanitizeValue(v);
    }
    return out;
  };

  const sanitized = sanitizeObject(value);
  return Object.keys(sanitized).length > 0 ? sanitized : null;
}

export function extractClientIp(req?: Request | null): string | null {
  if (!req) return null;
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || null;
}

export interface RecordAuditLogInput {
  actorUserId: number | null;
  actorUsername: string;
  action: AuditAction;
  stream?: AuditStream;
  entityType?: string | null;
  entityId?: string | number | null;
  documentNumber?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  targetUserId?: number | null;
  targetUsername?: string | null;
  details?: string | null;
}

type DbExecutor = Pick<AppDatabase, "insert">;

export async function recordAuditLog(
  input: RecordAuditLogInput,
  executor?: DbExecutor
): Promise<void> {
  const db = executor ?? getDb();
  const stream = resolveAuditStream(
    input.action,
    input.stream,
    input.actorUsername
  );
  const entityId =
    input.entityId === null || input.entityId === undefined
      ? null
      : String(input.entityId);

  await db.insert(auditLog).values({
    stream,
    actorUserId: input.actorUserId,
    actorUsername: input.actorUsername,
    action: input.action,
    entityType: input.entityType ?? null,
    entityId,
    documentNumber: input.documentNumber ?? null,
    metadata: sanitizeAuditMetadata(input.metadata),
    ipAddress: input.ipAddress ?? null,
    targetUserId: input.targetUserId ?? null,
    targetUsername: input.targetUsername ?? null,
    details: input.details ?? null,
  });
}
