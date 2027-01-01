import { NextResponse } from "next/server";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { clearSessionCookie, getSession } from "@/lib/auth";

export async function POST(req: Request) {
  const session = await getSession(req).catch(() => null);
  if (session) {
    await recordAuditLog({
      actorUserId: session.id,
      actorUsername: session.username,
      action: "LOGOUT",
      entityType: "USER",
      entityId: session.id,
      targetUserId: session.id,
      targetUsername: session.username,
      ipAddress: extractClientIp(req),
      details: "Pengguna keluar dari aplikasi.",
    });
  }

  const res = NextResponse.json({ ok: true }, { status: 200 });
  clearSessionCookie(res, req);
  return res;
}
