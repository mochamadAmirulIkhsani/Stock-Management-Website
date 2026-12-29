import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  getPembelianSettings,
  pembelianSettingsSchema,
  updatePembelianSettings,
} from "@/lib/system-settings";

export async function GET(req: Request) {
  try {
    await requirePermission("pengaturan:view", req);
    const settings = await getPembelianSettings();
    return NextResponse.json(settings, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

async function handleSave(req: Request) {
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

    const parsed = pembelianSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data pengaturan pembelian tidak valid.",
        },
        { status: 400 }
      );
    }

    const saved = await updatePembelianSettings(parsed.data, {
      id: actor.id,
      username: actor.username,
    });

    return NextResponse.json(saved, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function PUT(req: Request) {
  return handleSave(req);
}

export async function PATCH(req: Request) {
  return handleSave(req);
}
