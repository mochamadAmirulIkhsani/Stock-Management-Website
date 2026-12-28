import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLog, roles, users } from "@/db/schema";

export interface UserActivitySummary {
  id: number;
  username: string;
  email: string;
  namaLengkap: string | null;
  roleId: number;
  roleSlug: string;
  roleName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  totalActions: number;
  lastActivityAt: string | null;
}

export interface UserActivityHistoryItem {
  id: number;
  actorUserId: number | null;
  actorUsername: string;
  action: string;
  targetUserId: number | null;
  targetUsername: string | null;
  details: string | null;
  createdAt: string;
}

export interface PerUserActivityResult {
  summaries: UserActivitySummary[];
  selectedUser: UserActivitySummary | null;
  history: UserActivityHistoryItem[];
  userNotFound?: boolean;
}

export async function getPerUserActivityData(options?: {
  userId?: number | null;
  action?: string | null;
  limit?: number;
}): Promise<PerUserActivityResult> {
  const db = getDb();
  const limit = options?.limit ?? 100;
  const userId = options?.userId ?? null;
  const action = options?.action?.trim() || null;

  const [userRows, statsResult] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        namaLengkap: users.namaLengkap,
        roleId: users.roleId,
        roleSlug: roles.slug,
        roleName: roles.name,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(asc(users.id)),
    db.execute<{
      user_id: number;
      total_actions: string;
      last_activity_at: Date | string | null;
    }>(sql`
      SELECT
        u_ref.user_id,
        COUNT(DISTINCT u_ref.log_id)::text AS total_actions,
        MAX(u_ref.created_at) AS last_activity_at
      FROM (
        SELECT id AS log_id, actor_user_id AS user_id, created_at
        FROM audit_log
        WHERE actor_user_id IS NOT NULL
        UNION ALL
        SELECT id AS log_id, target_user_id AS user_id, created_at
        FROM audit_log
        WHERE target_user_id IS NOT NULL
      ) AS u_ref
      GROUP BY u_ref.user_id
    `),
  ]);

  const statsMap = new Map<
    number,
    { totalActions: number; lastActivityAt: string | null }
  >();
  for (const row of statsResult.rows) {
    const lastAt = row.last_activity_at
      ? new Date(row.last_activity_at).toISOString()
      : null;
    statsMap.set(Number(row.user_id), {
      totalActions: Number(row.total_actions) || 0,
      lastActivityAt: lastAt,
    });
  }

  const summaries: UserActivitySummary[] = userRows.map((u) => {
    const stat = statsMap.get(u.id);
    return {
      id: u.id,
      username: u.username,
      email: u.email,
      namaLengkap: u.namaLengkap,
      roleId: u.roleId,
      roleSlug: u.roleSlug,
      roleName: u.roleName,
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
      totalActions: stat?.totalActions ?? 0,
      lastActivityAt: stat?.lastActivityAt ?? null,
    };
  });

  let selectedUser: UserActivitySummary | null = null;
  if (userId !== null) {
    selectedUser = summaries.find((s) => s.id === userId) ?? null;
    if (!selectedUser) {
      return {
        summaries,
        selectedUser: null,
        history: [],
        userNotFound: true,
      };
    }
  }

  const conditions = [];
  if (userId !== null) {
    conditions.push(
      or(eq(auditLog.actorUserId, userId), eq(auditLog.targetUserId, userId))
    );
  }
  if (action) {
    conditions.push(eq(auditLog.action, action));
  }

  const historyRows =
    conditions.length > 0
      ? await db
          .select()
          .from(auditLog)
          .where(conditions.length === 1 ? conditions[0] : and(...conditions))
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(limit)
      : await db
          .select()
          .from(auditLog)
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(limit);

  const history: UserActivityHistoryItem[] = historyRows.map((h) => ({
    id: h.id,
    actorUserId: h.actorUserId,
    actorUsername: h.actorUsername,
    action: h.action,
    targetUserId: h.targetUserId,
    targetUsername: h.targetUsername,
    details: h.details,
    createdAt: h.createdAt.toISOString(),
  }));

  return {
    summaries,
    selectedUser,
    history,
  };
}
