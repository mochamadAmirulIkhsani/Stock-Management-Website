import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  BarangMasukError,
  barangMasukUpdateSchema,
  getBarangMasukById,
  updateBarangMasukDraft,
} from "@/lib/barang-masuk";
import { parsePositiveIntId } from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("barang_masuk:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Barang Masuk tidak valid." },
        { status: 400 }
      );
    }

    const item = await getBarangMasukById(id);
    if (!item) {
      return NextResponse.json(
        { error: "Dokumen Barang Masuk tidak ditemukan." },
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
    await requirePermission("barang_masuk:edit", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Barang Masuk tidak valid." },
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

    const parsed = barangMasukUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data pembaruan Barang Masuk tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await updateBarangMasukDraft(id, parsed.data);
      return NextResponse.json({ item }, { status: 200 });
    } catch (err) {
      if (err instanceof BarangMasukError) {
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
