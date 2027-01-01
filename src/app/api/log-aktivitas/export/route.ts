import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { listActivityLogs } from "@/lib/activity-logs";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_STREAM_LABELS,
  parseAuditStreamParam,
} from "@/lib/audit-constants";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  buildCsvResponse,
  buildXlsxResponse,
  formatIndonesianDateTime,
  formatReportDateSlug,
  getStoreIdentity,
} from "@/lib/reports";

export async function GET(req: Request) {
  try {
    await requirePermission("log_aktivitas:view", req);

    const url = new URL(req.url);
    const format = (url.searchParams.get("format") ?? "csv").trim().toLowerCase();
    if (format !== "csv" && format !== "xlsx") {
      return NextResponse.json(
        { error: "Format ekspor tidak valid. Gunakan csv atau xlsx." },
        { status: 400 }
      );
    }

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

    const [result, store] = await Promise.all([
      listActivityLogs({
        stream,
        from,
        to,
        actorUserId,
        action,
        q,
        exportAll: true,
      }),
      getStoreIdentity(),
    ]);

    const dateSlug = formatReportDateSlug();
    const streamSlug = stream ? stream.toLowerCase() : "semua";
    const headers = [
      "Waktu (WIB)",
      "Aliran",
      "Aksi",
      "Aktor",
      "Target",
      "Nomor Dokumen",
      "Entitas",
      "Detail",
      "Alamat IP",
    ];

    const rows = result.items.map((item) => [
      formatIndonesianDateTime(new Date(item.createdAt)),
      AUDIT_STREAM_LABELS[item.stream],
      AUDIT_ACTION_LABELS[item.action] ?? item.action,
      item.actorUsername,
      item.targetUsername ?? "-",
      item.documentNumber ?? "-",
      item.entityType
        ? item.entityId
          ? `${item.entityType}:${item.entityId}`
          : item.entityType
        : "-",
      item.details ?? "-",
      item.ipAddress ?? "-",
    ]);

    if (format === "csv") {
      return buildCsvResponse(
        headers,
        rows,
        `log-aktivitas-${streamSlug}-${dateSlug}.csv`
      );
    }

    return buildXlsxResponse({
      sheetName: "Log Aktivitas",
      title: stream
        ? `Log Aktivitas — ${AUDIT_STREAM_LABELS[stream]}`
        : "Log Aktivitas (Semua Aliran)",
      store,
      headers,
      rows,
      filename: `log-aktivitas-${streamSlug}-${dateSlug}.xlsx`,
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
