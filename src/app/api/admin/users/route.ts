import { asc, eq, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requireRole } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { createUserSchema, isPgUniqueViolation } from "@/lib/user-validation";

const publicUserColumns = {
  id: users.id,
  username: users.username,
  email: users.email,
  role: users.role,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

export async function GET(req: Request) {
  try {
    await requireRole(["ADMIN"], req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const db = getDb();
  const rows = await db
    .select(publicUserColumns)
    .from(users)
    .orderBy(asc(users.id));

  return NextResponse.json({ users: rows }, { status: 200 });
}

export async function POST(req: Request) {
  let actor;
  try {
    actor = await requireRole(["ADMIN"], req);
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

  const db = getDb();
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
          passwordHash: hashPassword(parsed.data.password),
          role: parsed.data.role,
          isActive: true,
        })
        .returning(publicUserColumns);

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "USER_CREATE",
          targetUserId: inserted.id,
          targetUsername: inserted.username,
          details: `Membuat akun ${inserted.role === "ADMIN" ? "Admin" : "Staf"} (${inserted.email})`,
        },
        tx
      );

      return inserted;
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
