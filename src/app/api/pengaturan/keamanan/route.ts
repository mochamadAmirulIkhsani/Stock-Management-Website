import { NextResponse } from "next/server";
import { cleanupExpiredAuditLogs } from "@/lib/activity-logs";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  getKeamananSettings,
  keamananSettingsSchema,
  updateKeamananSettings,
} from "@/lib/system-settings";

export async function GET(req: Request) {
  try {
    await requirePermission("pengaturan:view", req);
    const settings = await getKeamananSettings();
    return NextResponse.json(settings, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requirePermission("pengaturan:manage", req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = keamananSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data pengaturan keamanan tidak valid.",
        },
        { status: 400 }
      );
    }

    const saved = await updateKeamananSettings(parsed.data, {
      id: actor.id,
      username: actor.username,
    });

    if (saved.auditRetention !== "PERMANENT") {
      await cleanupExpiredAuditLogs({ force: true }).catch(() => undefined);
    }

    return NextResponse.json(saved, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
