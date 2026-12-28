import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  adjustmentReasonCreateSchema,
  createAdjustmentReason,
  listAdjustmentReasons,
} from "@/lib/gudang";
import { getPgErrorCode } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("pengaturan:view", req);
    const items = await listAdjustmentReasons();
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(req: Request) {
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

    const parsed = adjustmentReasonCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data alasan penyesuaian stok tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const created = await createAdjustmentReason(parsed.data, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json({ item: created }, { status: 201 });
    } catch (err) {
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: "Kode atau nama alasan penyesuaian sudah digunakan." },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
