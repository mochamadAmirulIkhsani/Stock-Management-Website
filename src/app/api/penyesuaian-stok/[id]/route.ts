import { NextResponse } from "next/server";
import {
  authErrorResponse,
  ForbiddenError,
  hasPermission,
  requirePermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  getPenyesuaianStokById,
  penyesuaianDraftSchema,
  PenyesuaianStokError,
  updatePenyesuaianDraft,
} from "@/lib/penyesuaian-stok";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("penyesuaian_stok:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID penyesuaian stok tidak valid." },
        { status: 400 }
      );
    }

    const item = await getPenyesuaianStokById(id);
    if (!item) {
      return NextResponse.json(
        { error: "Dokumen penyesuaian stok tidak ditemukan." },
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
    const actor = await requirePermission("penyesuaian_stok:create", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID penyesuaian stok tidak valid." },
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

    const parsed = penyesuaianDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data penyesuaian stok tidak valid.",
        },
        { status: 400 }
      );
    }

    if (
      parsed.data.items.some((item) => item.unitCost !== null) &&
      !hasPermission(actor, "valuasi_stok:manage")
    ) {
      throw new ForbiddenError(
        "Hak akses valuasi_stok:manage diperlukan untuk mengatur biaya satuan pada penyesuaian stok."
      );
    }

    try {
      const item = await updatePenyesuaianDraft(id, parsed.data);
      return NextResponse.json({ item }, { status: 200 });
    } catch (err) {
      if (err instanceof PenyesuaianStokError) {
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
