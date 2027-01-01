import { and, desc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    await requirePermission("cadangan:manage", req);

    const url = new URL(req.url);
    const rawLimit = Number(url.searchParams.get("limit") ?? "50");
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 200)
        : 50;

    const db = getDb();
    const rows = await db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        actorUserId: auditLog.actorUserId,
        actorUsername: auditLog.actorUsername,
        details: auditLog.details,
        metadata: auditLog.metadata,
        ipAddress: auditLog.ipAddress,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.stream, "SYSTEM"),
          inArray(auditLog.action, ["BACKUP_DOWNLOAD", "BACKUP_RESTORE"])
        )
      )
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(limit);

    return NextResponse.json(
      {
        items: rows.map((row) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
        })),
      },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
