import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import { markAllNotificationsRead } from "@/lib/notifications";

export async function POST(req: Request) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }

  const result = await markAllNotificationsRead(session.id);
  return NextResponse.json(
    {
      ok: true,
      updatedCount: result.updatedCount,
      unreadCount: result.unreadCount,
    },
    { status: 200 }
  );
}
