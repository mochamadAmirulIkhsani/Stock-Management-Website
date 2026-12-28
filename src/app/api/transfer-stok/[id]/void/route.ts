import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  transferErrorResponse,
  transferStokVoidBodySchema,
  voidTransferStok,
} from "@/lib/transfer-stok";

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
        { error: "ID Transfer Stok tidak valid." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = transferStokVoidBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Catatan VOID wajib diisi.",
        },
        { status: 400 }
      );
    }

    const item = await voidTransferStok(getDb(), id, parsed.data.note, {
      id: session.id,
      username: session.username,
    });

    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const domainRes = transferErrorResponse(err);
    if (domainRes) return domainRes;
    throw err;
  }
}
