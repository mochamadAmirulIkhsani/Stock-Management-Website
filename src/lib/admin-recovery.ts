import { eq, or, sql } from "drizzle-orm";
import { closePool, getDb } from "@/db";
import { users } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import { passwordSchema } from "@/lib/user-validation";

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
    throw new Error("Username atau email Admin wajib diisi.");
  }

  const parsedPassword = passwordSchema.safeParse(newPassword);
  if (!parsedPassword.success) {
    throw new Error(
      parsedPassword.error.issues[0]?.message ?? "Kata sandi tidak valid."
    );
  }

  const db = getDb();
  const [target] = await db
    .select()
    .from(users)
    .where(
      or(
        eq(users.username, normalizedIdentifier),
        eq(sql`lower(${users.email})`, normalizedIdentifier.toLowerCase())
      )
    )
    .limit(1);

  if (!target) {
    throw new Error(`Pengguna '${normalizedIdentifier}' tidak ditemukan.`);
  }

  if (target.role !== "ADMIN") {
    throw new Error(
      `Pengguna '${target.username}' bukan Admin. Perintah ini hanya untuk pemulihan akun Admin.`
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash: hashPassword(parsedPassword.data) })
      .where(eq(users.id, target.id));

    await recordAuditLog(
      {
        actorUserId: null,
        actorUsername: "CLI (admin:reset-password)",
        action: "PASSWORD_RESET",
        targetUserId: target.id,
        targetUsername: target.username,
        details: "Reset kata sandi Admin melalui CLI (admin:reset-password)",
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
