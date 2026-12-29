import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requireAuth, setSessionCookie } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  getKeamananSettings,
  validatePasswordWithCurrentPolicy,
} from "@/lib/system-settings";
import { changePasswordSchema } from "@/lib/user-validation";

export async function POST(req: Request) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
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

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Data kata sandi tidak valid.",
      },
      { status: 400 }
    );
  }

  const db = getDb();
  const [userRow] = await db
    .select({
      id: users.id,
      username: users.username,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.id, session.id))
    .limit(1);

  if (!userRow) {
    return NextResponse.json(
      { error: "Akun tidak ditemukan." },
      { status: 404 }
    );
  }

  if (!verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
    return NextResponse.json(
      { error: "Kata sandi saat ini salah." },
      { status: 400 }
    );
  }

  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return NextResponse.json(
      { error: "Kata sandi baru tidak boleh sama dengan kata sandi saat ini." },
      { status: 400 }
    );
  }

  const policyCheck = await validatePasswordWithCurrentPolicy(
    parsed.data.newPassword
  );
  if (!policyCheck.valid) {
    return NextResponse.json({ error: policyCheck.message }, { status: 400 });
  }

  const nextSessionVersion = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(eq(users.id, userRow.id))
      .returning({ sessionVersion: users.sessionVersion });

    await recordAuditLog(
      {
        actorUserId: session.id,
        actorUsername: session.username,
        action: "PASSWORD_CHANGE",
        targetUserId: userRow.id,
        targetUsername: userRow.username,
        details:
          "Mengubah kata sandi sendiri dan mencabut seluruh sesi aktif lainnya",
      },
      tx
    );

    return updated.sessionVersion;
  });

  const res = NextResponse.json(
    {
      ok: true,
      message:
        "Kata sandi berhasil diperbarui. Seluruh sesi di perangkat lain telah dicabut.",
    },
    { status: 200 }
  );

  // Re-issue cookie for the current caller using configured Session TTL
  const keamanan = await getKeamananSettings();
  setSessionCookie(
    res,
    session.id,
    nextSessionVersion,
    req,
    keamanan.sessionTtlDays * 24 * 60 * 60
  );
  return res;
}
