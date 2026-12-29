import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  getReturPembelianById,
  ReturPembelianError,
  returPembelianUpdateSchema,
  updateReturPembelianDraft,
} from "@/lib/retur-pembelian";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("retur_pembelian:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Retur Pembelian tidak valid." },
        { status: 400 }
      );
    }

    const item = await getReturPembelianById(id);
    if (!item) {
      return NextResponse.json(
        { error: "Dokumen Retur Pembelian tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("retur_pembelian:create", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Retur Pembelian tidak valid." },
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

    const parsed = returPembelianUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data pembaruan Retur Pembelian tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await updateReturPembelianDraft(id, parsed.data);
      return NextResponse.json({ item }, { status: 200 });
    } catch (err) {
      if (err instanceof ReturPembelianError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
