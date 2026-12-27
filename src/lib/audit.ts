import { getDb, type AppDatabase } from "@/db";
import { auditLog } from "@/db/schema";

export type AuditAction =
  | "USER_CREATE"
  | "USER_UPDATE"
  | "USER_DEACTIVATE"
  | "USER_REACTIVATE"
  | "USER_UNLOCK"
  | "PASSWORD_RESET"
  | "SESSION_REVOKE_ALL"
  | "STOK_OPNAME"
  | "MUTASI_VOID"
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
