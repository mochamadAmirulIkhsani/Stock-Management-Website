import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  barangKeluarCancelSchema,
  BarangKeluarError,
  cancelBarangKeluar,
} from "@/lib/barang-keluar";
import { parsePositiveIntId } from "@/lib/master-data";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("barang_keluar:cancel", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID dokumen Barang Keluar tidak valid." },
        { status: 400 }
      );
    }

    let body: unknown = {};
    const contentLength = req.headers.get("content-length");
    if (contentLength !== "0") {
      try {
        const text = await req.text();
        if (text.trim().length > 0) {
          body = JSON.parse(text);
        }
      } catch {
        return NextResponse.json(
          { error: "Format data JSON tidak valid." },
          { status: 400 }
        );
      }
    }

    const parsed = barangKeluarCancelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Catatan pembatalan tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await cancelBarangKeluar(id, parsed.data.note, {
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
