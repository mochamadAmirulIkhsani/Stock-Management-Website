import { NextResponse } from "next/server";
import {
  authErrorResponse,
  ForbiddenError,
  hasPermission,
  requirePermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  getStokOpnameDetail,
  StokOpnameError,
  updateStokOpnameDraft,
  updateStokOpnameDraftSchema,
} from "@/lib/stok-opname";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("stok_opname:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID sesi stok opname tidak valid." },
        { status: 400 }
      );
    }

    const item = await getStokOpnameDetail(id);
    if (!item) {
      return NextResponse.json(
        { error: "Sesi stok opname tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("stok_opname:create", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID sesi stok opname tidak valid." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = updateStokOpnameDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
        { status: 400 }
      );
    }

    if (
      parsed.data.items?.some(
        (item) => item.unitCost !== undefined && item.unitCost !== null
      ) &&
      !hasPermission(actor, "valuasi_stok:manage")
    ) {
      throw new ForbiddenError(
        "Hak akses valuasi_stok:manage diperlukan untuk mengatur biaya satuan pada stok opname."
      );
    }

    const item = await updateStokOpnameDraft(id, parsed.data);
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof StokOpnameError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
