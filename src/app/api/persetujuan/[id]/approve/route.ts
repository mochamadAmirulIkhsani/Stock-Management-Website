import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  approveBodySchema,
  approvePersetujuan,
  PersetujuanError,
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

    let body: unknown = undefined;
    try {
      const text = await req.text();
      if (text.trim().length > 0) {
        body = JSON.parse(text);
      }
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = approveBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Catatan persetujuan tidak valid.",
        },
        { status: 400 }
      );
    }

    const detail = await approvePersetujuan(
      id,
      parsed.data?.note ?? null,
      actor
    );
    return NextResponse.json(detail, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof PersetujuanError) {
      return NextResponse.json(
        {
          error: err.message,
          ...(err.conflicts ? { conflicts: err.conflicts } : {}),
        },
        { status: err.status }
      );
    }
    throw err;
  }
}
