import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  findUserByIdentifier,
  loadSessionUserById,
  setSessionCookie,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/password";

const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Username atau email wajib diisi."),
  password: z
    .string()
    .min(1, "Kata sandi wajib diisi."),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error:
          firstIssue?.message ?? "Username atau email dan kata sandi wajib diisi.",
      },
      { status: 400 }
    );
  }

  const user = await findUserByIdentifier(parsed.data.identifier);
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json(
      { error: "Username/email atau kata sandi salah." },
      { status: 401 }
    );
  }

  if (!user.isActive) {
    return NextResponse.json(
      { error: "Akun Anda tidak aktif. Hubungi Admin untuk mengaktifkan kembali." },
      { status: 403 }
    );
  }

  const db = getDb();
  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(eq(users.id, user.id));

  const sessionUser = await loadSessionUserById(user.id);
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Gagal memuat sesi pengguna." },
      { status: 500 }
    );
  }

  const { isActive: _isActive, ...publicSessionUser } = sessionUser;
  void _isActive;

  const res = NextResponse.json(
    {
      ok: true,
      user: publicSessionUser,
    },
    { status: 200 }
  );

  setSessionCookie(res, sessionUser.id, sessionUser.sessionVersion, req);
  return res;
}
