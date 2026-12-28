import { asc, eq, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles, users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import { validatePasswordWithCurrentPolicy } from "@/lib/system-settings";
import { createUserSchema, isPgUniqueViolation } from "@/lib/user-validation";

export async function GET(req: Request) {
  try {
    await requirePermission("pengguna:view", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const db = getDb();
  const rows = await db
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
      failedLoginCount: users.failedLoginCount,
      lockedUntil: users.lockedUntil,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .orderBy(asc(users.id));

  return NextResponse.json({ users: rows }, { status: 200 });
}

export async function POST(req: Request) {
  let actor;
  try {
    actor = await requirePermission("pengguna:create", req);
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

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pengguna tidak valid." },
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

  // Resolve target role by roleId, roleSlug, or default to warehouse_staff
  const targetRole = parsed.data.roleId
    ? (
        await db
          .select()
          .from(roles)
          .where(eq(roles.id, parsed.data.roleId))
          .limit(1)
      )[0]
    : (
        await db
          .select()
          .from(roles)
          .where(
            eq(
              roles.slug,
              parsed.data.roleSlug ?? SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF
            )
          )
          .limit(1)
      )[0];

  if (!targetRole) {
    return NextResponse.json(
      { error: "Peran tidak ditemukan." },
      { status: 400 }
    );
  }

  // Anti privilege-escalation: non-Super Admin cannot assign Super Admin or any role with permissions the actor lacks
  if (!actor.isSuperAdmin) {
    if (targetRole.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "Hanya Super Admin yang dapat menugaskan peran Super Admin." },
        { status: 403 }
      );
    }
    const targetPerms = await db
      .select({ code: permissions.code })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, targetRole.id));
    const actorPermSet = new Set<string>(actor.permissions);
    const exceedsActor = targetPerms.some((p) => !actorPermSet.has(p.code));
    if (exceedsActor) {
      return NextResponse.json(
        {
          error:
            "Tidak dapat menetapkan atau mengubah pengguna dengan hak akses yang melebihi peran Anda.",
        },
        { status: 403 }
      );
    }
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(
      or(
        eq(users.username, parsed.data.username),
        eq(sql`lower(${users.email})`, parsed.data.email.toLowerCase())
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return NextResponse.json(
      { error: "Username atau email sudah digunakan." },
      { status: 409 }
    );
  }

  try {
    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(users)
        .values({
          username: parsed.data.username,
          email: parsed.data.email,
          namaLengkap: parsed.data.namaLengkap ?? null,
          passwordHash: hashPassword(parsed.data.password),
          roleId: targetRole.id,
          isActive: true,
          sessionVersion: 1,
        })
        .returning({
          id: users.id,
          username: users.username,
          email: users.email,
          namaLengkap: users.namaLengkap,
          roleId: users.roleId,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        });

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "USER_CREATE",
          targetUserId: inserted.id,
          targetUsername: inserted.username,
          details: `Membuat akun ${targetRole.name} (${inserted.email})`,
        },
        tx
      );

      return {
        ...inserted,
        roleSlug: targetRole.slug,
        roleName: targetRole.name,
      };
    });

    return NextResponse.json({ ok: true, user: created }, { status: 201 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json(
        { error: "Username atau email sudah digunakan." },
        { status: 409 }
      );
    }
    throw err;
  }
}
