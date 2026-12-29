import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { transferStok } from "@/db/schema";
import {
  authErrorResponse,
  hasPermission,
  requirePermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  dispatchTransferStok,
  transferErrorResponse,
  transferStokDispatchBodySchema,
} from "@/lib/transfer-stok";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requirePermission("transfer_stok:create", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Transfer Stok tidak valid." },
        { status: 400 }
      );
    }

    let rawBody: unknown = undefined;
    const contentLength = req.headers.get("content-length");
    if (contentLength !== "0") {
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
    }

    const parsed = transferStokDispatchBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Permintaan kirim tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();
    let directReceive = parsed.data?.directReceive;
    if (directReceive === undefined) {
      const [row] = await db
        .select({ mode: transferStok.mode })
        .from(transferStok)
        .where(eq(transferStok.id, id))
        .limit(1);
      directReceive = row?.mode === "TERIMA_LANGSUNG";
    }

    if (directReceive && !hasPermission(session, "transfer_stok:receive")) {
      return NextResponse.json(
        {
          error:
            "Anda memerlukan hak akses transfer_stok:create dan transfer_stok:receive untuk menjalankan Terima Langsung.",
        },
        { status: 403 }
      );
    }

    const item = await dispatchTransferStok(
      db,
      id,
      { id: session.id, username: session.username },
      { directReceive }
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
