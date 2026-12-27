import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles, users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  authErrorResponse,
  requireAnyPermission,
  requirePermission,
} from "@/lib/auth";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import {
  isPgForeignKeyViolation,
  updateRoleSchema,
} from "@/lib/role-validation";
import { getRoleWithDetailsById } from "@/lib/roles";
import { isPgUniqueViolation } from "@/lib/user-validation";

type RouteContext = {
  params: Promise<{ id: string }>;
};

function parseRoleId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function GET(req: Request, context: RouteContext) {
  try {
    await requireAnyPermission(["peran:view", "peran:manage"], req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { id } = await context.params;
  const roleId = parseRoleId(id);
  if (!roleId) {
    return NextResponse.json(
      { error: "ID peran tidak valid." },
      { status: 400 }
    );
  }

  const role = await getRoleWithDetailsById(roleId);
  if (!role) {
    return NextResponse.json(
      { error: "Peran tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json({ role }, { status: 200 });
}

export async function PATCH(req: Request, context: RouteContext) {
  let actor;
  try {
    actor = await requirePermission("peran:manage", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { id } = await context.params;
  const roleId = parseRoleId(id);
  if (!roleId) {
    return NextResponse.json(
      { error: "ID peran tidak valid." },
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

  const parsed = updateRoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data perubahan tidak valid." },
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

  // Super Admin is locked (implicit wildcard) and cannot be modified by anyone
  if (target.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return NextResponse.json(
      {
        error:
          "Peran Super Admin memiliki akses wildcard terkunci dan tidak dapat diubah.",
      },
      { status: 403 }
    );
  }

  // System roles cannot be renamed
  if (
    target.isSystem &&
    parsed.data.name !== undefined &&
    parsed.data.name !== target.name
  ) {
    return NextResponse.json(
      { error: "Nama peran sistem bawaan tidak dapat diubah." },
      { status: 400 }
    );
  }

  // Anti privilege-escalation: non-Super-Admin cannot grant permissions they do not hold
  if (!actor.isSuperAdmin && parsed.data.permissions !== undefined) {
    const actorPermSet = new Set(actor.permissions);
    const forbiddenPerm = parsed.data.permissions.find(
      (code) => !actorPermSet.has(code)
    );
    if (forbiddenPerm) {
      return NextResponse.json(
        {
          error: `Anda tidak dapat memberikan hak akses '${forbiddenPerm}' yang tidak Anda miliki.`,
        },
        { status: 403 }
      );
    }
  }

  if (parsed.data.name !== undefined && parsed.data.name !== target.name) {
    const dup = await db
      .select({ id: roles.id })
      .from(roles)
      .where(
        and(
          ne(roles.id, roleId),
          sql`lower(${roles.name}) = ${parsed.data.name.toLowerCase()}`
        )
      )
      .limit(1);
    if (dup.length > 0) {
      return NextResponse.json(
        { error: "Nama peran sudah digunakan." },
        { status: 409 }
      );
    }
  }

  try {
    await db.transaction(async (tx) => {
      const metadataChanged =
        (parsed.data.name !== undefined && parsed.data.name !== target.name) ||
        (parsed.data.description !== undefined &&
          parsed.data.description !== target.description);

      await tx
        .update(roles)
        .set({
          name: parsed.data.name ?? target.name,
          description:
            parsed.data.description !== undefined
              ? parsed.data.description
              : target.description,
          updatedAt: new Date(),
        })
        .where(eq(roles.id, roleId));

      if (metadataChanged) {
        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "ROLE_UPDATE",
            details: JSON.stringify({
              roleId,
              slug: target.slug,
              before: { name: target.name, description: target.description },
              after: {
                name: parsed.data.name ?? target.name,
                description:
                  parsed.data.description !== undefined
                    ? parsed.data.description
                    : target.description,
              },
            }),
          },
          tx
        );
      }

      if (parsed.data.permissions !== undefined) {
        const beforeRows = await tx
          .select({ code: permissions.code })
          .from(rolePermissions)
          .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
          .where(eq(rolePermissions.roleId, roleId));
        const beforeCodes = beforeRows.map((r) => r.code).sort();
        const afterCodes: string[] = [...parsed.data.permissions].sort();

        await tx
          .delete(rolePermissions)
          .where(eq(rolePermissions.roleId, roleId));

        if (afterCodes.length > 0) {
          const permRows = await tx
            .select({ id: permissions.id })
            .from(permissions)
            .where(inArray(permissions.code, afterCodes));

          if (permRows.length > 0) {
            await tx.insert(rolePermissions).values(
              permRows.map((p) => ({
                roleId,
                permissionId: p.id,
              }))
            );
          }
        }

        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "ROLE_PERMISSIONS_UPDATE",
            details: JSON.stringify({
              roleId,
              slug: target.slug,
              beforeCount: beforeCodes.length,
              afterCount: afterCodes.length,
              added: afterCodes.filter((c) => !beforeCodes.includes(c)),
              removed: beforeCodes.filter((c) => !afterCodes.includes(c)),
            }),
          },
          tx
        );
      }
    });

    const updated = await getRoleWithDetailsById(roleId);
    return NextResponse.json({ role: updated }, { status: 200 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json(
        { error: "Nama peran sudah digunakan." },
        { status: 409 }
      );
    }
    throw err;
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  let actor;
  try {
    actor = await requirePermission("peran:manage", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { id } = await context.params;
  const roleId = parseRoleId(id);
  if (!roleId) {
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

  if (target.isSystem) {
    return NextResponse.json(
      { error: "Peran sistem bawaan tidak dapat dihapus." },
      { status: 403 }
    );
  }

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.roleId, roleId));

  if (Number(countRow?.count ?? 0) > 0) {
    return NextResponse.json(
      {
        error:
          "Peran tidak dapat dihapus karena masih digunakan oleh akun pengguna (aktif maupun nonaktif).",
      },
      { status: 409 }
    );
  }

  try {
    await db.transaction(async (tx) => {
      await tx.delete(roles).where(eq(roles.id, roleId));
      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "ROLE_DELETE",
          details: JSON.stringify({
            roleId: target.id,
            slug: target.slug,
            name: target.name,
          }),
        },
        tx
      );
    });

    return NextResponse.json({ deleted: true, id: roleId }, { status: 200 });
  } catch (err) {
    if (isPgForeignKeyViolation(err)) {
      return NextResponse.json(
        {
          error:
            "Peran tidak dapat dihapus karena masih digunakan oleh akun pengguna.",
        },
        { status: 409 }
      );
    }
    throw err;
  }
}
