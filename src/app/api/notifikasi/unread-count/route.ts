import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import {
  getUnreadNotificationCount,
  runNotificationMaintenanceTasks,
} from "@/lib/notifications";

export async function GET(req: Request) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }

  await runNotificationMaintenanceTasks();
  const unreadCount = await getUnreadNotificationCount(session.id);

  return NextResponse.json({ unreadCount }, { status: 200 });
}
