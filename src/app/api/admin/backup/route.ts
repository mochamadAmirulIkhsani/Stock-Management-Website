import { NextResponse } from "next/server";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  createCompressedDbBackup,
  createFullArchiveBackup,
  type BackupFormat,
} from "@/lib/backup";

function parseFormat(raw: string | null): BackupFormat | null {
  if (!raw || raw === "sql.gz") return "sql.gz";
  if (raw === "tar.gz") return "tar.gz";
  return null;
}

export async function GET(req: Request) {
  try {
    const admin = await requirePermission("cadangan:manage", req);
    const url = new URL(req.url);
    const format = parseFormat(url.searchParams.get("format"));

    if (!format) {
      return NextResponse.json(
        { error: "Format cadangan tidak valid. Gunakan sql.gz atau tar.gz." },
        { status: 400 }
      );
    }

    const { buffer, filename } =
      format === "tar.gz"
        ? await createFullArchiveBackup()
        : await createCompressedDbBackup();

    await recordAuditLog({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: "BACKUP_DOWNLOAD",
      stream: "SYSTEM",
      ipAddress: extractClientIp(req),
      metadata: {
        format,
        filename,
        sizeBytes: buffer.length,
      },
      details:
        format === "tar.gz"
          ? `Unduh arsip cadangan lengkap (${filename})`
          : `Unduh snapshot cadangan database (${filename})`,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
