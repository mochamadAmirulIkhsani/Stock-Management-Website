import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import { listUserNotifications } from "@/lib/notifications";

export async function GET(req: Request) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }

  const url = new URL(req.url);
  const rawFilter = url.searchParams.get("filter") ?? "all";
  const filter =
    rawFilter === "unread" || rawFilter === "read" ? rawFilter : "all";
  const group = url.searchParams.get("group") ?? undefined;
  const page = Number(url.searchParams.get("page") ?? "1") || 1;
  const pageSize = Number(url.searchParams.get("pageSize") ?? "20") || 20;

  const result = await listUserNotifications(session.id, {
    filter,
    group,
    page,
    pageSize,
  });

  return NextResponse.json(result, { status: 200 });
}
