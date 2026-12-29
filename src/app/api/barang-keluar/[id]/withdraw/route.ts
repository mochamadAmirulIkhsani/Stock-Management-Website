import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { BarangKeluarError, withdrawBarangKeluar } from "@/lib/barang-keluar";
import { parsePositiveIntId } from "@/lib/master-data";
import { withdrawBodySchema } from "@/lib/persetujuan";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAnyPermission(
      ["barang_keluar:create", "barang_keluar:edit"],
      req
    );
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID dokumen Barang Keluar tidak valid." },
        { status: 400 }
      );
    }

    let body: unknown = undefined;
    try {
      const text = await req.text();
      if (text.trim().length > 0) body = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }
    const parsed = withdrawBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
        { status: 400 }
      );
    }

    try {
      const item = await withdrawBarangKeluar(
        id,
        {
          id: actor.id,
          username: actor.username,
          isSuperAdmin: actor.isSuperAdmin,
        },
        parsed.data?.note ?? null
      );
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
