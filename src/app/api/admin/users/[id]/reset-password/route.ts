import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requireRole } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { resetPasswordSchema } from "@/lib/user-validation";

function parseUserId(rawId: string): number | null {
  const num = Number(rawId);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  let actor;
  try {
    actor = await requireRole(["ADMIN"], req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { id: rawId } = await context.params;
  const userId = parseUserId(rawId);
  if (!userId) {
    return NextResponse.json({ error: "ID pengguna tidak valid." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Kata sandi tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const updatedUser = await db.transaction(async (tx) => {
    const [target] = await tx
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.password) })
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        username: users.username,
        role: users.role,
      });

    if (!target) {
      return null;
    }

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PASSWORD_RESET",
        targetUserId: target.id,
        targetUsername: target.username,
        details: "Reset kata sandi melalui panel Admin",
      },
      tx
    );

    return target;
  });

  if (!updatedUser) {
    return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
