import { NextResponse } from "next/server";
import pkg from "../../../../package.json";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import { getUmumSettings } from "@/lib/system-settings";

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const umum = await getUmumSettings();

    return NextResponse.json(
      {
        appVersion: pkg.version ?? "0.1.0",
        mode: "Client Instance",
        supportContact: umum.supportContact,
        currency: umum.currency,
        timezone: umum.timezone,
      },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
