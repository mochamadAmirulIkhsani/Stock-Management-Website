import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  PermintaanPembelianError,
  prActionNoteSchema,
  withdrawPermintaanPembelian,
} from "@/lib/permintaan-pembelian";
import { PersetujuanError } from "@/lib/persetujuan-core";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAnyPermission(
      ["permintaan_pembelian:create", "permintaan_pembelian:edit"],
      req
    );
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Permintaan Pembelian tidak valid." },
        { status: 400 }
      );
    }

    let rawBody: unknown = undefined;
    try {
      const text = await req.text();
      if (text.trim()) rawBody = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = prActionNoteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Catatan tidak valid." },
        { status: 400 }
      );
    }

    try {
      const item = await withdrawPermintaanPembelian(
        id,
        parsed.data?.note ?? null,
        {
          id: actor.id,
          username: actor.username,
          isSuperAdmin: actor.isSuperAdmin,
        }
      );
      return NextResponse.json({ item }, { status: 200 });
    } catch (err) {
      if (
        err instanceof PermintaanPembelianError ||
        err instanceof PersetujuanError
      ) {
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
