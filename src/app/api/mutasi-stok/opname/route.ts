import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  MutasiStokError,
  opnameCreateSchema,
  recordStockOpname,
} from "@/lib/mutasi-stok";

export async function POST(req: Request) {
  try {
    const user = await requirePermission("stok_opname:finalize", req);
    const body = await req.json().catch(() => null);
    const parsed = opnameCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data stok opname tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = await recordStockOpname(db, {
      barangId: parsed.data.barangId,
      gudangId: parsed.data.gudangId,
      actualQuantity: parsed.data.actualQuantity,
      note: parsed.data.note,
      userId: user.id,
      username: user.username,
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
