import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  PersetujuanError,
  rejectBodySchema,
  rejectPersetujuan,
} from "@/lib/persetujuan";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAnyPermission(
      ["persetujuan_inventaris:approve", "persetujuan_pembelian:approve"],
      req
    );
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID permintaan persetujuan tidak valid." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Alasan penolakan wajib diisi." },
        { status: 400 }
      );
    }

    const parsed = rejectBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Alasan penolakan wajib diisi.",
        },
        { status: 400 }
      );
    }

    const detail = await rejectPersetujuan(id, parsed.data.note, actor);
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
