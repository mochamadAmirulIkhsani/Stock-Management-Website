import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { markNotificationRead } from "@/lib/notifications";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }

  const { id: rawId } = await context.params;
  const notificationId = parsePositiveIntId(rawId);
  if (!notificationId) {
    return NextResponse.json(
      { error: "ID notifikasi tidak valid." },
      { status: 400 }
    );
  }

  const result = await markNotificationRead(session.id, notificationId);
  if (!result.found) {
    return NextResponse.json(
      { error: "Notifikasi tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    { ok: true, id: notificationId, unreadCount: result.unreadCount },
    { status: 200 }
  );
}
