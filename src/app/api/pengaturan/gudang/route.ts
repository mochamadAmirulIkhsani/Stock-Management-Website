import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  getGudangSettings,
  GudangDomainError,
  gudangSettingsSchema,
  updateGudangSettings,
} from "@/lib/gudang";

export async function GET(req: Request) {
  try {
    await requirePermission("pengaturan:view", req);
    const settings = await getGudangSettings();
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

    const parsed = gudangSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data pengaturan gudang tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const saved = await updateGudangSettings(parsed.data, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json(saved, { status: 200 });
    } catch (err) {
      if (err instanceof GudangDomainError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
