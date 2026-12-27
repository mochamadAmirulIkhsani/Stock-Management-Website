import { eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  DEFAULT_ROLE_PERMISSIONS,
  SYSTEM_ROLE_SLUGS,
  type SystemRoleSlug,
} from "@/lib/rbac";
import { getRoleWithDetailsById } from "@/lib/roles";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(req: Request, context: RouteContext) {
  let actor;
  try {
    actor = await requirePermission("peran:manage", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { id } = await context.params;
  const roleId = Number(id);
  if (!Number.isInteger(roleId) || roleId <= 0) {
    return NextResponse.json(
      { error: "ID peran tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [target] = await db
    .select()
    .from(roles)
    .where(eq(roles.id, roleId))
    .limit(1);

  if (!target) {
    return NextResponse.json(
      { error: "Peran tidak ditemukan." },
      { status: 404 }
    );
  }

  if (target.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return NextResponse.json(
      {
        error:
          "Peran Super Admin memiliki akses wildcard terkunci dan tidak dapat direset.",
      },
      { status: 403 }
    );
  }

  if (!target.isSystem || !(target.slug in DEFAULT_ROLE_PERMISSIONS)) {
    return NextResponse.json(
      { error: "Hanya peran sistem bawaan yang dapat direset ke default." },
      { status: 400 }
    );
  }

  const defaultCodes = DEFAULT_ROLE_PERMISSIONS[target.slug as SystemRoleSlug];

  // Anti privilege-escalation: non-Super-Admin cannot restore permissions they do not hold
  if (!actor.isSuperAdmin) {
    const actorPermSet = new Set(actor.permissions);
    const forbiddenPerm = defaultCodes.find((code) => !actorPermSet.has(code));
    if (forbiddenPerm) {
      return NextResponse.json(
        {
          error: `Anda tidak dapat mereset peran ini karena pengaturan bawaan mencakup hak akses '${forbiddenPerm}' yang tidak Anda miliki.`,
        },
        { status: 403 }
      );
    }
  }

  await db.transaction(async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));

    if (defaultCodes.length > 0) {
      const permRows = await tx
        .select({ id: permissions.id })
        .from(permissions)
        .where(inArray(permissions.code, [...defaultCodes]));

      if (permRows.length > 0) {
        await tx.insert(rolePermissions).values(
          permRows.map((p) => ({
            roleId,
            permissionId: p.id,
          }))
        );
      }
    }

    await tx
      .update(roles)
      .set({ updatedAt: new Date() })
      .where(eq(roles.id, roleId));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "ROLE_RESET_DEFAULTS",
        details: JSON.stringify({
          roleId,
          slug: target.slug,
          restoredPermissionsCount: defaultCodes.length,
        }),
      },
      tx
    );
  });

  const updated = await getRoleWithDetailsById(roleId);
  return NextResponse.json({ role: updated }, { status: 200 });
}
