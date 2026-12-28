import { inArray, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  authErrorResponse,
  requireAnyPermission,
  requirePermission,
} from "@/lib/auth";
import {
  createRoleSchema,
  roleSlugSchema,
  slugifyRoleName,
} from "@/lib/role-validation";
import { getRoleWithDetailsById, listRolesWithCounts } from "@/lib/roles";
import { isPgUniqueViolation } from "@/lib/user-validation";

export async function GET(req: Request) {
  try {
    await requireAnyPermission(["peran:view", "peran:manage"], req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const rolesList = await listRolesWithCounts();
  return NextResponse.json({ roles: rolesList }, { status: 200 });
}

export async function POST(req: Request) {
  let actor;
  try {
    actor = await requirePermission("peran:manage", req);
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

  const parsed = createRoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data peran tidak valid." },
      { status: 400 }
    );
  }

  const rawSlug =
    parsed.data.slug && parsed.data.slug.length > 0
      ? parsed.data.slug
      : slugifyRoleName(parsed.data.name);

  const slugParsed = roleSlugSchema.safeParse(rawSlug);
  if (!slugParsed.success) {
    return NextResponse.json(
      { error: slugParsed.error.issues[0]?.message ?? "Slug peran tidak valid." },
      { status: 400 }
    );
  }
  const finalSlug = slugParsed.data;

  // Anti privilege-escalation: non-Super-Admin cannot grant permissions they do not hold
  if (!actor.isSuperAdmin) {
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

  const db = getDb();

  const existing = await db
    .select({ id: roles.id })
    .from(roles)
    .where(
      or(
        sql`lower(${roles.name}) = ${parsed.data.name.toLowerCase()}`,
        sql`lower(${roles.slug}) = ${finalSlug}`
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return NextResponse.json(
      { error: "Nama atau slug peran sudah digunakan." },
      { status: 409 }
    );
  }

  try {
    const createdId = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(roles)
        .values({
          name: parsed.data.name,
          slug: finalSlug,
          description: parsed.data.description ?? null,
          isSystem: false,
        })
        .returning({ id: roles.id });

      if (parsed.data.permissions.length > 0) {
        const permRows = await tx
          .select({ id: permissions.id, code: permissions.code })
          .from(permissions)
          .where(inArray(permissions.code, parsed.data.permissions));

        if (permRows.length > 0) {
          await tx.insert(rolePermissions).values(
            permRows.map((p) => ({
              roleId: inserted.id,
              permissionId: p.id,
            }))
          );
        }
      }

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "ROLE_CREATE",
          details: JSON.stringify({
            roleId: inserted.id,
            slug: finalSlug,
            name: parsed.data.name,
            permissionsCount: parsed.data.permissions.length,
          }),
        },
        tx
      );

      return inserted.id;
    });

    const role = await getRoleWithDetailsById(createdId);
    return NextResponse.json({ role }, { status: 201 });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      return NextResponse.json(
        { error: "Nama atau slug peran sudah digunakan." },
        { status: 409 }
      );
    }
    throw err;
  }
}
