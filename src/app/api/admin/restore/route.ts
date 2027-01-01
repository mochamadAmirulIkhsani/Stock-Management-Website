import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import {
  authErrorResponse,
  clearSessionCookie,
  requirePermission,
} from "@/lib/auth";
import {
  BackupValidationError,
  RestoreInProgressError,
  executeRestoreBackup,
  getMaxRestoreBytes,
} from "@/lib/backup";
import { verifyPassword } from "@/lib/password";

const REQUIRED_CONFIRMATION_TEXT = "PULIHKAN";

export async function POST(req: Request) {
  let actor;
  try {
    actor = await requirePermission("cadangan:manage", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Permintaan harus menggunakan multipart/form-data." },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  const confirmationText = String(formData.get("confirmationText") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (confirmationText !== REQUIRED_CONFIRMATION_TEXT) {
    return NextResponse.json(
      {
        error: `Konfirmasi tidak sesuai. Ketik tepat "${REQUIRED_CONFIRMATION_TEXT}" untuk melanjutkan.`,
      },
      { status: 400 }
    );
  }

  if (!password) {
    return NextResponse.json(
      { error: "Kata sandi akun wajib diisi untuk memverifikasi pemulihan." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [actingUserRow] = await db
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, actor.id))
    .limit(1);

  if (!actingUserRow || !verifyPassword(password, actingUserRow.passwordHash)) {
    return NextResponse.json(
      { error: "Kata sandi tidak sesuai. Pemulihan dibatalkan." },
      { status: 403 }
    );
  }

  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: "File cadangan (.sql.gz atau .tar.gz) wajib diunggah." },
      { status: 400 }
    );
  }

  const maxBytes = getMaxRestoreBytes();
  if (fileEntry.size > maxBytes) {
    return NextResponse.json(
      {
        error: `Ukuran file cadangan melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      },
      { status: 400 }
    );
  }

  try {
    const fileBuffer = Buffer.from(await fileEntry.arrayBuffer());
    const result = await executeRestoreBackup({
      fileBuffer,
      filename: fileEntry.name,
      afterRestore: async (restoreResult) => {
        // Revoke all active sessions in the restored database while restore lock is held
        const restoredDb = getDb();
        await restoredDb.update(users).set({
          sessionVersion: sql`${users.sessionVersion} + 1`,
        });

        // Check if acting user ID still exists in restored DB to avoid FK violation
        const [restoredActor] = await restoredDb
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, actor.id))
          .limit(1);

        try {
          await recordAuditLog(
            {
              actorUserId: restoredActor ? actor.id : null,
              actorUsername: actor.username,
              action: "BACKUP_RESTORE",
              stream: "SYSTEM",
              ipAddress: extractClientIp(req),
              metadata: {
                format: restoreResult.format,
                filename: fileEntry.name,
                safetySnapshotFilename: restoreResult.safetySnapshotFilename,
                restoredUploadsCount: restoreResult.restoredUploadsCount,
              },
              details: `Pemulihan cadangan (${fileEntry.name}) berhasil; snapshot pengaman: ${restoreResult.safetySnapshotFilename}`,
            },
            restoredDb
          );
        } catch (auditErr) {
          // Restoring a pre-0020 v1 schema may lack new audit_log columns; keep session revocation intact
          console.warn(
            "Gagal mencatat audit BACKUP_RESTORE pada skema hasil pemulihan:",
            auditErr
          );
        }
      },
    });

    const res = NextResponse.json(
      {
        ok: true,
        format: result.format,
        safetySnapshotFilename: result.safetySnapshotFilename,
        restoredUploadsCount: result.restoredUploadsCount,
        sessionsRevoked: true,
        message:
          "Pemulihan berhasil. Semua sesi pengguna telah dicabut; silakan masuk kembali.",
      },
      { status: 200 }
    );
    clearSessionCookie(res, req);
    return res;
  } catch (err) {
    if (err instanceof RestoreInProgressError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof BackupValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
}
