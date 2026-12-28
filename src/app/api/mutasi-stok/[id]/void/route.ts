import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  MutasiStokError,
  voidMutasiSchema,
  voidStockMutation,
} from "@/lib/mutasi-stok";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requirePermission("mutasi_stok:void", req);
    const { id } = await context.params;
    const mutasiId = parsePositiveIntId(id);
    if (!mutasiId) {
      return NextResponse.json(
        { error: "ID mutasi stok tidak valid." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = voidMutasiSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data VOID tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = await voidStockMutation(db, {
      mutasiId,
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
