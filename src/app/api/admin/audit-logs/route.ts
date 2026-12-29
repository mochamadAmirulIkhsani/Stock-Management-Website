import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    await requirePermission("log_aktivitas:view", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action")?.trim() || null;
  const rawLimit = Number(searchParams.get("limit") ?? "100");
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 500 ? rawLimit : 100;

  const db = getDb();
  const baseQuery = db
    .select()
    .from(auditLog)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit);

  const logs = action
    ? await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, action))
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .limit(limit)
    : await baseQuery;

  return NextResponse.json({ logs }, { status: 200 });
}
