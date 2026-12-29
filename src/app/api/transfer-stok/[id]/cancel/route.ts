import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  authErrorResponse,
  hasPermission,
  requireAnyPermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  cancelTransferStok,
  transferErrorResponse,
  transferStokCancelBodySchema,
} from "@/lib/transfer-stok";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAnyPermission(
      ["transfer_stok:create", "mutasi_stok:void"],
      req
    );
    const canCreate = hasPermission(session, "transfer_stok:create");
    const canVoid = hasPermission(session, "mutasi_stok:void");
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Transfer Stok tidak valid." },
        { status: 400 }
      );
    }

    let rawBody: unknown = undefined;
    try {
      const text = await req.text();
      if (text.trim().length > 0) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = transferStokCancelBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data pembatalan Transfer Stok tidak valid.",
        },
        { status: 400 }
      );
    }

    const item = await cancelTransferStok(
      getDb(),
      id,
      parsed.data?.note ?? null,
      { id: session.id, username: session.username },
      {
        allowDraftCancel: canCreate,
        allowInTransitCancel: canCreate || canVoid,
      }
    );

    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const domainRes = transferErrorResponse(err);
    if (domainRes) return domainRes;
    throw err;
  }
}
