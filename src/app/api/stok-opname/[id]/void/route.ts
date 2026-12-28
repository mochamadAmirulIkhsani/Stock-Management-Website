import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  StokOpnameError,
  voidStokOpnameSchema,
  voidStokOpnameSession,
} from "@/lib/stok-opname";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requirePermission("mutasi_stok:void", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID sesi stok opname tidak valid." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = voidStokOpnameSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Catatan VOID wajib diisi." },
        { status: 400 }
      );
    }

    const result = await voidStokOpnameSession(id, parsed.data.voidNote, {
      id: session.id,
      username: session.username,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
