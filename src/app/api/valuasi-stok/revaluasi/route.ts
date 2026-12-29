import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  MutasiStokError,
  revaluasiBiayaSchema,
  revalueWarehouseStock,
} from "@/lib/mutasi-stok";

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("valuasi_stok:manage", req);

    const body = await req.json().catch(() => null);
    const parsed = revaluasiBiayaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data revaluasi biaya tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = await revalueWarehouseStock(db, {
      gudangId: parsed.data.gudangId,
      barangId: parsed.data.barangId,
      newUnitCost: parsed.data.newUnitCost,
      note: parsed.data.note,
      userId: actor.id,
      username: actor.username,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof MutasiStokError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
