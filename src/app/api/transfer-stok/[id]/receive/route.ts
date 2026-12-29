import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  receiveTransferStok,
  transferErrorResponse,
} from "@/lib/transfer-stok";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requirePermission("transfer_stok:receive", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Transfer Stok tidak valid." },
        { status: 400 }
      );
    }

    // Reject partial/custom quantity overrides: receipt is always full dispatched quantity
    try {
      const text = await req.text();
      if (text.trim().length > 0) {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (
          parsed &&
          typeof parsed === "object" &&
          ("items" in parsed || "quantities" in parsed || "receivedQuantity" in parsed)
        ) {
          return NextResponse.json(
            {
              error:
                "Penerimaan Transfer Stok harus sesuai dengan jumlah penuh yang dikirim (tidak mendukung penerimaan parsial).",
            },
            { status: 400 }
          );
        }
      }
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const item = await receiveTransferStok(getDb(), id, {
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
