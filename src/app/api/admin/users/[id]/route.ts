import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles, users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { notifyAccountSecurityInTx } from "@/lib/notifications";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import { isPgUniqueViolation, updateUserSchema } from "@/lib/user-validation";

class UserNotFoundError extends Error {}
class InvalidRoleError extends Error {}
class EscalationError extends Error {}
class LastSuperAdminError extends Error {}
class DuplicateUserError extends Error {}

export async function PATCH(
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

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Data pembaruan tidak valid.",
      },
      { status: 400 }
    );
  }

  const db = getDb();

  try {
    const updated = await db.transaction(async (tx) => {
      // Lock active Super Admin rows to prevent concurrent last-Super-Admin deactivation/demotion races
      const activeSuperAdminsResult = await tx.execute<{ id: number }>(
        sql`SELECT u.id
            FROM users u
            INNER JOIN roles r ON r.id = u.role_id
            WHERE r.slug = ${SYSTEM_ROLE_SLUGS.SUPER_ADMIN} AND u.is_active = true
            FOR UPDATE OF u`
      );
      const activeSuperAdminIds = new Set(
        activeSuperAdminsResult.rows.map((r) => r.id)
      );

      const [targetRow] = await tx
        .select({
          id: users.id,
          username: users.username,
          email: users.email,
          namaLengkap: users.namaLengkap,
          roleId: users.roleId,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .for("update")
        .limit(1);

      if (!targetRow) {
        throw new UserNotFoundError("Pengguna tidak ditemukan.");
      }

      const [currentRole] = await tx
        .select()
        .from(roles)
        .where(eq(roles.id, targetRow.roleId))
        .limit(1);

      let nextRole = currentRole;
      if (parsed.data.roleId !== undefined) {
        const [resolved] = await tx
          .select()
          .from(roles)
          .where(eq(roles.id, parsed.data.roleId))
          .limit(1);
        if (!resolved) {
          throw new InvalidRoleError("Peran tidak ditemukan.");
        }
        nextRole = resolved;
      } else if (parsed.data.roleSlug !== undefined) {
        const [resolved] = await tx
          .select()
          .from(roles)
          .where(eq(roles.slug, parsed.data.roleSlug))
          .limit(1);
        if (!resolved) {
          throw new InvalidRoleError("Peran tidak ditemukan.");
        }
        nextRole = resolved;
      }

      // Anti privilege-escalation: non-Super Admin cannot edit Super Admin accounts, assign Super Admin role,
      // or manage/assign any role whose permissions exceed the actor's own permissions.
      if (!actor.isSuperAdmin) {
        if (
          currentRole.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN ||
          nextRole.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN
        ) {
          throw new EscalationError(
            "Hanya Super Admin yang dapat mengelola akun atau peran Super Admin."
          );
        }

        const roleIdsToCheck =
          currentRole.id === nextRole.id
            ? [currentRole.id]
            : [currentRole.id, nextRole.id];
        const rolePermRows = await tx
          .select({ code: permissions.code })
          .from(rolePermissions)
          .innerJoin(
            permissions,
            eq(rolePermissions.permissionId, permissions.id)
          )
          .where(inArray(rolePermissions.roleId, roleIdsToCheck));

        const actorPermSet = new Set<string>(actor.permissions);
        const exceedsActor = rolePermRows.some(
          (p) => !actorPermSet.has(p.code)
        );
        if (exceedsActor) {
          throw new EscalationError(
            "Tidak dapat menetapkan atau mengubah pengguna dengan hak akses yang melebihi peran Anda."
          );
        }
      }

      const nextIsActive = parsed.data.isActive ?? targetRow.isActive;
      const nextUsername = parsed.data.username ?? targetRow.username;
      const nextEmail = parsed.data.email ?? targetRow.email;
      const nextNamaLengkap =
        parsed.data.namaLengkap !== undefined
          ? parsed.data.namaLengkap
          : targetRow.namaLengkap;

      const isCurrentlyActiveSuperAdmin =
        currentRole.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN &&
        targetRow.isActive;
      const willRemainActiveSuperAdmin =
        nextRole.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN && nextIsActive;

      if (
        isCurrentlyActiveSuperAdmin &&
        !willRemainActiveSuperAdmin &&
        activeSuperAdminIds.size <= 1
      ) {
        throw new LastSuperAdminError(
          "Tidak dapat menonaktifkan atau menurunkan peran Super Admin aktif terakhir."
        );
      }

      if (nextUsername !== targetRow.username || nextEmail !== targetRow.email) {
        const conflict = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              ne(users.id, targetRow.id),
              or(
                eq(users.username, nextUsername),
                eq(sql`lower(${users.email})`, nextEmail.toLowerCase())
              )
            )
          )
          .limit(1);

        if (conflict.length > 0) {
          throw new DuplicateUserError("Username atau email sudah digunakan.");
        }
      }

      const isDeactivating = targetRow.isActive && !nextIsActive;

      const [saved] = await tx
        .update(users)
        .set({
          username: nextUsername,
          email: nextEmail,
          namaLengkap: nextNamaLengkap,
          roleId: nextRole.id,
          isActive: nextIsActive,
          ...(isDeactivating
            ? { sessionVersion: sql`${users.sessionVersion} + 1` }
            : {}),
        })
        .where(eq(users.id, targetRow.id))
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

      if (targetRow.isActive && !saved.isActive) {
        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "USER_DEACTIVATE",
            targetUserId: saved.id,
            targetUsername: saved.username,
            details: "Menonaktifkan akun pengguna",
          },
          tx
        );
      } else if (!targetRow.isActive && saved.isActive) {
        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "USER_REACTIVATE",
            targetUserId: saved.id,
            targetUsername: saved.username,
            details: "Mengaktifkan kembali akun pengguna",
          },
          tx
        );
      }

      const profileChanged =
        targetRow.username !== saved.username ||
        targetRow.email !== saved.email ||
        targetRow.namaLengkap !== saved.namaLengkap ||
        targetRow.roleId !== saved.roleId;

      if (profileChanged) {
        const changes: string[] = [];
        if (targetRow.username !== saved.username) {
          changes.push(`username: ${targetRow.username} -> ${saved.username}`);
        }
        if (targetRow.email !== saved.email) {
          changes.push(`email: ${targetRow.email} -> ${saved.email}`);
        }
        if (targetRow.namaLengkap !== saved.namaLengkap) {
          changes.push(
            `nama lengkap: ${targetRow.namaLengkap ?? "-"} -> ${saved.namaLengkap ?? "-"}`
          );
        }
        if (targetRow.roleId !== saved.roleId) {
          changes.push(`peran: ${currentRole.name} -> ${nextRole.name}`);
        }
        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "USER_UPDATE",
            targetUserId: saved.id,
            targetUsername: saved.username,
            details: `Memperbarui pengguna (${changes.join(", ")})`,
          },
          tx
        );

        if (targetRow.roleId !== saved.roleId) {
          await notifyAccountSecurityInTx(tx, {
            kind: "ROLE_CHANGED",
            targetUserId: saved.id,
            actorUsername: actor.username,
            previousRoleName: currentRole.name,
            newRoleName: nextRole.name,
          });
        }
      }

      return {
        ...saved,
        roleSlug: nextRole.slug,
        roleName: nextRole.name,
      };
    });

    return NextResponse.json({ ok: true, user: updated }, { status: 200 });
  } catch (err) {
    if (err instanceof UserNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof InvalidRoleError || err instanceof LastSuperAdminError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof EscalationError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err instanceof DuplicateUserError || isPgUniqueViolation(err)) {
      return NextResponse.json(
        { error: "Username atau email sudah digunakan." },
        { status: 409 }
      );
    }
    throw err;
  }
}
