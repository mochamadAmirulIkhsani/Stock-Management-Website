import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import {
  getUserNotificationPreferences,
  updateUserNotificationPreferences,
  userNotificationPreferencesSchema,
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

  const prefs = await getUserNotificationPreferences(session.id);
  return NextResponse.json(prefs, { status: 200 });
}

async function handleSave(req: Request) {
  let session;
  try {
    session = await requireAuth(req);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format data JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = userNotificationPreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Data preferensi notifikasi tidak valid.",
      },
      { status: 400 }
    );
  }

  const saved = await updateUserNotificationPreferences(session.id, parsed.data);
  return NextResponse.json(saved, { status: 200 });
}

export async function PUT(req: Request) {
  return handleSave(req);
}

export async function PATCH(req: Request) {
  return handleSave(req);
}
