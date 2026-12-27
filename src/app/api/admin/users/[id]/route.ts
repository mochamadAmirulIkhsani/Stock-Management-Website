import { and, eq, ne, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requireRole } from "@/lib/auth";
import { isPgUniqueViolation, updateUserSchema } from "@/lib/user-validation";

class UserNotFoundError extends Error {}
class LastAdminError extends Error {}
class DuplicateUserError extends Error {}

const publicUserColumns = {
  id: users.id,
  username: users.username,
  email: users.email,
  role: users.role,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

function parseUserId(rawId: string): number | null {
  const num = Number(rawId);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function PATCH(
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

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pembaruan tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();

  try {
    const updated = await db.transaction(async (tx) => {
      // Lock active ADMIN rows to prevent concurrent last-admin deactivation/demotion races
      const activeAdminsResult = await tx.execute<{ id: number }>(
        sql`SELECT id FROM users WHERE role = 'ADMIN' AND is_active = true FOR UPDATE`
      );
      const activeAdminIds = new Set(activeAdminsResult.rows.map((r) => r.id));

      const [target] = await tx
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .for("update")
        .limit(1);

      if (!target) {
        throw new UserNotFoundError("Pengguna tidak ditemukan.");
      }

      const nextRole = parsed.data.role ?? target.role;
      const nextIsActive = parsed.data.isActive ?? target.isActive;
      const nextUsername = parsed.data.username ?? target.username;
      const nextEmail = parsed.data.email ?? target.email;

      const isCurrentlyActiveAdmin = target.role === "ADMIN" && target.isActive;
      const willRemainActiveAdmin = nextRole === "ADMIN" && nextIsActive;

      if (isCurrentlyActiveAdmin && !willRemainActiveAdmin && activeAdminIds.size <= 1) {
        throw new LastAdminError(
          "Tidak dapat menonaktifkan atau menurunkan peran Admin aktif terakhir."
        );
      }

      if (nextUsername !== target.username || nextEmail !== target.email) {
        const conflict = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              ne(users.id, target.id),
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

      const [saved] = await tx
        .update(users)
        .set({
          username: nextUsername,
          email: nextEmail,
          role: nextRole,
          isActive: nextIsActive,
        })
        .where(eq(users.id, target.id))
        .returning(publicUserColumns);

      if (target.isActive && !saved.isActive) {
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
      } else if (!target.isActive && saved.isActive) {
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
        target.username !== saved.username ||
        target.email !== saved.email ||
        target.role !== saved.role;

      if (profileChanged) {
        const changes: string[] = [];
        if (target.username !== saved.username) {
          changes.push(`username: ${target.username} -> ${saved.username}`);
        }
        if (target.email !== saved.email) {
          changes.push(`email: ${target.email} -> ${saved.email}`);
        }
        if (target.role !== saved.role) {
          changes.push(`peran: ${target.role} -> ${saved.role}`);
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
      }

      return saved;
    });

    return NextResponse.json({ ok: true, user: updated }, { status: 200 });
  } catch (err) {
    if (err instanceof UserNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof LastAdminError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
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
