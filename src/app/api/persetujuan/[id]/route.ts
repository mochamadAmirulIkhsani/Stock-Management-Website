import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getPersetujuanDetail, PersetujuanError } from "@/lib/persetujuan";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("persetujuan:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID permintaan persetujuan tidak valid." },
        { status: 400 }
      );
    }

    const detail = await getPersetujuanDetail(id, actor);
    if (!detail) {
      return NextResponse.json(
        { error: "Permintaan persetujuan tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json(detail, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof PersetujuanError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
