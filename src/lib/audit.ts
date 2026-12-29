import { getDb, type AppDatabase } from "@/db";
import { auditLog } from "@/db/schema";

export type AuditAction =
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
  | "PENYESUAIAN_CREATE"
  | "PENYESUAIAN_SUBMIT"
  | "PENYESUAIAN_POST"
  | "PENYESUAIAN_CANCEL"
  | "PENYESUAIAN_VOID"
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
  | "BACKUP_DOWNLOAD";

export interface RecordAuditLogInput {
  actorUserId: number | null;
  actorUsername: string;
  action: AuditAction;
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
  await db.insert(auditLog).values({
    actorUserId: input.actorUserId,
    actorUsername: input.actorUsername,
    action: input.action,
    targetUserId: input.targetUserId ?? null,
    targetUsername: input.targetUsername ?? null,
    details: input.details ?? null,
  });
}
