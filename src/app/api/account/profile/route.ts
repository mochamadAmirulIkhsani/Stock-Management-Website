import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { roles, users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import {
  isPgUniqueViolation,
  updateProfileSchema,
} from "@/lib/user-validation";

class DuplicateEmailError extends Error {}

export async function GET(req: Request) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const db = getDb();
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      namaLengkap: users.namaLengkap,
      roleId: users.roleId,
      roleSlug: roles.slug,
      roleName: roles.name,
      roleDescription: roles.description,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, session.id))
    .limit(1);

  if (!row) {
    return NextResponse.json(
      { error: "Akun tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      user: {
        ...row,
        isSuperAdmin: session.isSuperAdmin,
        permissions: session.permissions,
        lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      },
    },
    { status: 200 }
  );
}

export async function PATCH(req: Request) {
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

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Data profil tidak valid.",
      },
      { status: 400 }
    );
  }

  const db = getDb();

  try {
    const updated = await db.transaction(async (tx) => {
      const [current] = await tx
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
        .where(eq(users.id, session.id))
        .limit(1);

      if (!current) {
        return null;
      }

      const nextEmail = parsed.data.email ?? current.email;
      const nextNamaLengkap =
        parsed.data.namaLengkap !== undefined
          ? parsed.data.namaLengkap
          : current.namaLengkap;

      if (nextEmail !== current.email) {
        const conflict = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              ne(users.id, current.id),
              eq(sql`lower(${users.email})`, nextEmail.toLowerCase())
            )
          )
          .limit(1);

        if (conflict.length > 0) {
          throw new DuplicateEmailError("Email sudah digunakan oleh pengguna lain.");
        }
      }

      const [saved] = await tx
        .update(users)
        .set({
          email: nextEmail,
          namaLengkap: nextNamaLengkap,
        })
        .where(eq(users.id, current.id))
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

      const changes: string[] = [];
      if (current.namaLengkap !== saved.namaLengkap) {
        changes.push(
          `nama lengkap: ${current.namaLengkap ?? "-"} -> ${saved.namaLengkap ?? "-"}`
        );
      }
      if (current.email !== saved.email) {
        changes.push(`email: ${current.email} -> ${saved.email}`);
      }

      if (changes.length > 0) {
        await recordAuditLog(
          {
            actorUserId: session.id,
            actorUsername: session.username,
            action: "USER_UPDATE",
            targetUserId: saved.id,
            targetUsername: saved.username,
            details: `Memperbarui profil sendiri (${changes.join(", ")})`,
          },
          tx
        );
      }

      return {
        ...saved,
        roleSlug: session.roleSlug,
        roleName: session.roleName,
        isSuperAdmin: session.isSuperAdmin,
        lastLoginAt: saved.lastLoginAt ? saved.lastLoginAt.toISOString() : null,
        createdAt: saved.createdAt.toISOString(),
      };
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Akun tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, user: updated }, { status: 200 });
  } catch (err) {
    if (err instanceof DuplicateEmailError || isPgUniqueViolation(err)) {
      return NextResponse.json(
        { error: "Email sudah digunakan oleh pengguna lain." },
        { status: 409 }
      );
    }
    throw err;
  }
}
