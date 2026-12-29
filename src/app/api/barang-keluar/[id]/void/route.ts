import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  BarangKeluarError,
  barangKeluarVoidSchema,
  voidBarangKeluar,
} from "@/lib/barang-keluar";
import { parsePositiveIntId } from "@/lib/master-data";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("mutasi_stok:void", req);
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

    const parsed = barangKeluarVoidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Alasan VOID wajib diisi.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await voidBarangKeluar(id, parsed.data.note, {
        id: actor.id,
        username: actor.username,
      });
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
