import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  authErrorResponse,
  hasPermission,
  requirePermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  createTransferStok,
  listTransferStok,
  transferErrorResponse,
  transferStokCreateSchema,
} from "@/lib/transfer-stok";

export async function GET(req: Request) {
  try {
    await requirePermission("transfer_stok:view", req);

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim();
    const status = (url.searchParams.get("status") ?? "ALL").trim();
    const sourceGudangId =
      parsePositiveIntId(url.searchParams.get("sourceGudangId") ?? "") ??
      undefined;
    const destGudangId =
      parsePositiveIntId(url.searchParams.get("destGudangId") ?? "") ??
      undefined;
    const page = Number(url.searchParams.get("page") ?? "1") || 1;
    const pageSize = Number(url.searchParams.get("pageSize") ?? "20") || 20;

    const result = await listTransferStok(getDb(), {
      q,
      status,
      sourceGudangId,
      destGudangId,
      page,
      pageSize,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const domainRes = transferErrorResponse(err);
    if (domainRes) return domainRes;
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    const session = await requirePermission("transfer_stok:create", req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = transferStokCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data Transfer Stok tidak valid.",
        },
        { status: 400 }
      );
    }

    if (
      parsed.data.action === "TERIMA_LANGSUNG" &&
      !hasPermission(session, "transfer_stok:receive")
    ) {
      return NextResponse.json(
        {
          error:
            "Anda memerlukan hak akses transfer_stok:create dan transfer_stok:receive untuk menjalankan Terima Langsung.",
        },
        { status: 403 }
      );
    }

    const item = await createTransferStok(getDb(), parsed.data, {
      id: session.id,
      username: session.username,
    });

    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const domainRes = transferErrorResponse(err);
    if (domainRes) return domainRes;
    throw err;
  }
}
