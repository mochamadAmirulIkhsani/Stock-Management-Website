import { eq, sql } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { findUserByIdentifier } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import { validatePasswordWithCurrentPolicy } from "@/lib/system-settings";

export interface AdminResetResult {
  userId: number;
  username: string;
  email: string;
}

export async function resetAdminPassword(
  identifier: string,
  newPassword: string
): Promise<AdminResetResult> {
  const normalizedIdentifier = identifier.trim();
  if (!normalizedIdentifier) {
    throw new Error("Username atau email Super Admin wajib diisi.");
  }

  const policyCheck = await validatePasswordWithCurrentPolicy(newPassword);
  if (!policyCheck.valid) {
    throw new Error(policyCheck.message);
  }

  const db = getDb();
  const target = await findUserByIdentifier(normalizedIdentifier);

  if (!target) {
    throw new Error(`Pengguna '${normalizedIdentifier}' tidak ditemukan.`);
  }

  if (target.roleSlug !== SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    throw new Error(
      `Pengguna '${target.username}' bukan Super Admin. Perintah ini hanya untuk pemulihan akun Super Admin.`
    );
  }

  if (!target.isActive) {
    throw new Error(
      `Akun Super Admin '${target.username}' tidak aktif. Perintah ini hanya untuk akun Super Admin aktif.`
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        sessionVersion: sql`${users.sessionVersion} + 1`,
        lockedUntil: null,
        failedLoginCount: 0,
        firstFailedLoginAt: null,
      })
      .where(eq(users.id, target.id));

    await recordAuditLog(
      {
        stream: "SYSTEM",
        actorUserId: null,
        actorUsername: "CLI (admin:reset-password)",
        action: "PASSWORD_RESET",
        entityType: "USER",
        entityId: target.id,
        targetUserId: target.id,
        targetUsername: target.username,
        details: "Reset kata sandi Super Admin melalui CLI (admin:reset-password)",
      },
      tx
    );
  });

  return {
    userId: target.id,
    username: target.username,
    email: target.email,
  };
}

export async function closeCliDb(): Promise<void> {
  await closePool();
}
