import { NextResponse } from "next/server";
import {
  authErrorResponse,
  ForbiddenError,
  hasPermission,
  requirePermission,
} from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  createPenyesuaianDraft,
  listPenyesuaianStok,
  penyesuaianDraftSchema,
  PenyesuaianStokError,
} from "@/lib/penyesuaian-stok";

export async function GET(req: Request) {
  try {
    await requirePermission("penyesuaian_stok:view", req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const gudangIdRaw = url.searchParams.get("gudangId");
    const reasonIdRaw = url.searchParams.get("reasonId");
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");

    const gudangId = gudangIdRaw ? parsePositiveIntId(gudangIdRaw) ?? undefined : undefined;
    const reasonId = reasonIdRaw ? parsePositiveIntId(reasonIdRaw) ?? undefined : undefined;
    const page = pageRaw ? parsePositiveIntId(pageRaw) ?? 1 : 1;
    const pageSize = pageSizeRaw ? parsePositiveIntId(pageSizeRaw) ?? 20 : 20;

    const result = await listPenyesuaianStok({
      q,
      status,
      gudangId,
      reasonId,
      page,
      pageSize,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("penyesuaian_stok:create", req);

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
      const item = await createPenyesuaianDraft(parsed.data, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json({ item }, { status: 201 });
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
