import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import {
  findUserByIdentifier,
  loadSessionUserById,
  setSessionCookie,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { getKeamananSettings } from "@/lib/system-settings";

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

  const ipAddress = extractClientIp(req);
  const user = await findUserByIdentifier(parsed.data.identifier);
  if (!user) {
    await recordAuditLog({
      actorUserId: null,
      actorUsername: parsed.data.identifier,
      action: "LOGIN_FAILED",
      entityType: "USER",
      ipAddress,
      details: "Percobaan masuk gagal: akun tidak ditemukan.",
    });
    return NextResponse.json(
      { error: "Username/email atau kata sandi salah." },
      { status: 401 }
    );
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    const remainingMinutes = Math.max(
      1,
      Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000)
    );
    await recordAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      action: "LOGIN_FAILED",
      entityType: "USER",
      entityId: user.id,
      targetUserId: user.id,
      targetUsername: user.username,
      ipAddress,
      details: `Percobaan masuk ditolak: akun terkunci sementara (${remainingMinutes} menit tersisa).`,
    });
    return NextResponse.json(
      {
        error: `Akun terkunci sementara karena terlalu banyak percobaan masuk gagal. Coba lagi dalam ${remainingMinutes} menit atau hubungi Super Admin.`,
        lockedUntil: user.lockedUntil.toISOString(),
      },
      { status: 423 }
    );
  }

  const db = getDb();
  const keamanan = await getKeamananSettings();

  if (!verifyPassword(parsed.data.password, user.passwordHash)) {
    const windowMs = keamanan.lockoutWindowMinutes * 60_000;
    const withinWindow =
      user.firstFailedLoginAt !== null &&
      now.getTime() - user.firstFailedLoginAt.getTime() <= windowMs;

    const nextCount = withinWindow ? user.failedLoginCount + 1 : 1;
    const nextFirstFailedAt = withinWindow ? user.firstFailedLoginAt : now;

    if (nextCount >= keamanan.lockoutMaxAttempts) {
      const lockedUntil = new Date(
        now.getTime() + keamanan.lockoutDurationMinutes * 60_000
      );
      await db
        .update(users)
        .set({
          failedLoginCount: nextCount,
          firstFailedLoginAt: nextFirstFailedAt,
          lockedUntil,
        })
        .where(eq(users.id, user.id));

      await recordAuditLog({
        actorUserId: user.id,
        actorUsername: user.username,
        action: "LOGIN_FAILED",
        entityType: "USER",
        entityId: user.id,
        targetUserId: user.id,
        targetUsername: user.username,
        ipAddress,
        details: `Percobaan masuk gagal (${nextCount}/${keamanan.lockoutMaxAttempts}): akun dikunci sementara selama ${keamanan.lockoutDurationMinutes} menit.`,
      });

      return NextResponse.json(
        {
          error: `Akun terkunci sementara selama ${keamanan.lockoutDurationMinutes} menit karena terlalu banyak percobaan masuk gagal. Hubungi Super Admin untuk membuka kunci lebih awal.`,
          lockedUntil: lockedUntil.toISOString(),
        },
        { status: 423 }
      );
    }

    await db
      .update(users)
      .set({
        failedLoginCount: nextCount,
        firstFailedLoginAt: nextFirstFailedAt,
        lockedUntil: null,
      })
      .where(eq(users.id, user.id));

    await recordAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      action: "LOGIN_FAILED",
      entityType: "USER",
      entityId: user.id,
      targetUserId: user.id,
      targetUsername: user.username,
      ipAddress,
      details: `Percobaan masuk gagal (${nextCount}/${keamanan.lockoutMaxAttempts}): kata sandi salah.`,
    });

    return NextResponse.json(
      { error: "Username/email atau kata sandi salah." },
      { status: 401 }
    );
  }

  if (!user.isActive) {
    await recordAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      action: "LOGIN_FAILED",
      entityType: "USER",
      entityId: user.id,
      targetUserId: user.id,
      targetUsername: user.username,
      ipAddress,
      details: "Percobaan masuk ditolak: akun tidak aktif.",
    });
    return NextResponse.json(
      { error: "Akun Anda tidak aktif. Hubungi Admin untuk mengaktifkan kembali." },
      { status: 403 }
    );
  }

  await db
    .update(users)
    .set({
      lastLoginAt: now,
      lastActivityAt: now,
      failedLoginCount: 0,
      firstFailedLoginAt: null,
      lockedUntil: null,
    })
    .where(eq(users.id, user.id));

  await recordAuditLog({
    actorUserId: user.id,
    actorUsername: user.username,
    action: "LOGIN_SUCCESS",
    entityType: "USER",
    entityId: user.id,
    targetUserId: user.id,
    targetUsername: user.username,
    ipAddress,
    details: "Masuk ke aplikasi berhasil.",
  });

  const sessionUser = await loadSessionUserById(user.id);
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Gagal memuat sesi pengguna." },
      { status: 500 }
    );
  }

  const {
    isActive: _isActive,
    lastActivityAt: _lastActivityAt,
    ...publicSessionUser
  } = sessionUser;
  void _isActive;
  void _lastActivityAt;

  const res = NextResponse.json(
    {
      ok: true,
      user: publicSessionUser,
    },
    { status: 200 }
  );

  const sessionTtlSeconds = keamanan.sessionTtlDays * 24 * 60 * 60;
  setSessionCookie(
    res,
    sessionUser.id,
    sessionUser.sessionVersion,
    req,
    sessionTtlSeconds
  );
  return res;
}
