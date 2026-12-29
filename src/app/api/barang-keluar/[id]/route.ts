import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  barangKeluarDraftSchema,
  BarangKeluarError,
  getBarangKeluarById,
  updateBarangKeluarDraft,
} from "@/lib/barang-keluar";
import { parsePositiveIntId } from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("barang_keluar:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID dokumen Barang Keluar tidak valid." },
        { status: 400 }
      );
    }

    const item = await getBarangKeluarById(id);
    if (!item) {
      return NextResponse.json(
        { error: "Dokumen Barang Keluar tidak ditemukan." },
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
    await requirePermission("barang_keluar:edit", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID dokumen Barang Keluar tidak valid." },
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

    const parsed = barangKeluarDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data draf Barang Keluar tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await updateBarangKeluarDraft(id, parsed.data);
      return NextResponse.json({ item }, { status: 200 });
    } catch (err) {
      if (err instanceof BarangKeluarError) {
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
