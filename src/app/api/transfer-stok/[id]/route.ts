import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  getTransferStokDetail,
  transferErrorResponse,
  transferStokUpdateSchema,
  updateTransferStokDraft,
} from "@/lib/transfer-stok";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("transfer_stok:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Transfer Stok tidak valid." },
        { status: 400 }
      );
    }

    const item = await getTransferStokDetail(getDb(), id);
    if (!item) {
      return NextResponse.json(
        { error: "Dokumen Transfer Stok tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const domainRes = transferErrorResponse(err);
    if (domainRes) return domainRes;
    throw err;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("transfer_stok:create", req);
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

    const parsed = transferStokUpdateSchema.safeParse(body);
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

    const item = await updateTransferStokDraft(getDb(), id, parsed.data);
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const domainRes = transferErrorResponse(err);
    if (domainRes) return domainRes;
    throw err;
  }
}
