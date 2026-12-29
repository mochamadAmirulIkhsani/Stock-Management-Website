import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { createCompressedDbBackup } from "@/lib/backup";

export async function GET(req: Request) {
  try {
    const admin = await requirePermission("cadangan:manage", req);
    const { buffer, filename } = await createCompressedDbBackup();

    await recordAuditLog({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: "BACKUP_DOWNLOAD",
      details: `Unduh snapshot cadangan database (${filename})`,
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
