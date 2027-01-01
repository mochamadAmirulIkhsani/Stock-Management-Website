import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { roles, users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { notifyAccountSecurityInTx } from "@/lib/notifications";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { hashPassword } from "@/lib/password";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import { validatePasswordWithCurrentPolicy } from "@/lib/system-settings";
import { resetPasswordSchema } from "@/lib/user-validation";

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

  const { id: rawId } = await context.params;
  const userId = parsePositiveIntId(rawId);
  if (!userId) {
    return NextResponse.json(
      { error: "ID pengguna tidak valid." },
      { status: 400 }
    );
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

  const policyCheck = await validatePasswordWithCurrentPolicy(
    parsed.data.password
  );
  if (!policyCheck.valid) {
    return NextResponse.json({ error: policyCheck.message }, { status: 400 });
  }

  const db = getDb();

  const [existing] = await db
    .select({
      id: users.id,
      username: users.username,
      roleSlug: roles.slug,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (!existing) {
    return NextResponse.json(
      { error: "Pengguna tidak ditemukan." },
      { status: 404 }
    );
  }

  if (
    existing.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN &&
    !actor.isSuperAdmin
  ) {
    return NextResponse.json(
      {
        error:
          "Hanya Super Admin yang dapat mereset kata sandi akun Super Admin.",
      },
      { status: 403 }
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.password),
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(eq(users.id, existing.id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PASSWORD_RESET",
        targetUserId: existing.id,
        targetUsername: existing.username,
        details: "Reset kata sandi melalui panel Manajemen Pengguna",
      },
      tx
    );

    await notifyAccountSecurityInTx(tx, {
      kind: "PASSWORD_RESET",
      targetUserId: existing.id,
      actorUsername: actor.username,
    });
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
