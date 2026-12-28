import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  let actor;
  try {
    actor = await requirePermission("pengguna:edit", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  if (!actor.isSuperAdmin) {
    return NextResponse.json(
      { error: "Hanya Super Admin yang dapat membuka kunci akun pengguna." },
      { status: 403 }
    );
  }

  const { id: rawId } = await context.params;
  const userId = parsePositiveIntId(rawId);
  if (!userId) {
    return NextResponse.json(
      { error: "ID pengguna tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [target] = await db
    .select({
      id: users.id,
      username: users.username,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!target) {
    return NextResponse.json(
      { error: "Pengguna tidak ditemukan." },
      { status: 404 }
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        failedLoginCount: 0,
        firstFailedLoginAt: null,
        lockedUntil: null,
      })
      .where(eq(users.id, target.id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "USER_UNLOCK",
        targetUserId: target.id,
        targetUsername: target.username,
        details: "Membuka kunci akun pengguna lebih awal oleh Super Admin",
      },
      tx
    );
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
