import { ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";

export async function POST(req: Request) {
  let actor;
  try {
    actor = await requirePermission("pengaturan:manage", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  if (!actor.isSuperAdmin) {
    return NextResponse.json(
      {
        error:
          "Hanya Super Admin yang dapat memaksa keluar semua pengguna lain.",
      },
      { status: 403 }
    );
  }

  const db = getDb();
  const revokedCount = await db.transaction(async (tx) => {
    const updated = await tx
      .update(users)
      .set({
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(ne(users.id, actor.id))
      .returning({ id: users.id });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SESSION_REVOKE_ALL",
        details: `Memaksa keluar semua pengguna lain (${updated.length} akun terdampak)`,
      },
      tx
    );

    return updated.length;
  });

  return NextResponse.json({ ok: true, revokedCount }, { status: 200 });
}
