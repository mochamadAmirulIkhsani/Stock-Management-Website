import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  cleanupExpiredAuditLogs,
  listActivityLogs,
} from "@/lib/activity-logs";
import { parseAuditStreamParam } from "@/lib/audit-constants";
import { parsePositiveIntId } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("log_aktivitas:view", req);

    // Opportunistic throttled retention cleanup (no-op under PERMANENT)
    await cleanupExpiredAuditLogs().catch(() => undefined);

    const url = new URL(req.url);
    const streamRaw = url.searchParams.get("stream");
    const stream = streamRaw ? parseAuditStreamParam(streamRaw) : null;
    if (streamRaw && !stream) {
      return NextResponse.json(
        { error: "Parameter aliran log tidak valid." },
        { status: 400 }
      );
    }

    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const actorUserIdRaw = url.searchParams.get("actorUserId");
    const actorUserId = actorUserIdRaw
      ? parsePositiveIntId(actorUserIdRaw)
      : null;
    if (actorUserIdRaw && !actorUserId) {
      return NextResponse.json(
        { error: "Parameter actorUserId tidak valid." },
        { status: 400 }
      );
    }

    const action = url.searchParams.get("action");
    const q = url.searchParams.get("q");
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");
    const page = pageRaw ? (parsePositiveIntId(pageRaw) ?? 1) : 1;
    const pageSize = pageSizeRaw ? (parsePositiveIntId(pageSizeRaw) ?? 25) : 25;

    const result = await listActivityLogs({
      stream,
      from,
      to,
      actorUserId,
      action,
      q,
      page,
      pageSize,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
