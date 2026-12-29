import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  createPermintaanPembelian,
  listPermintaanPembelian,
  permintaanPembelianCreateSchema,
  PermintaanPembelianError,
} from "@/lib/permintaan-pembelian";

export async function GET(req: Request) {
  try {
    await requirePermission("permintaan_pembelian:view", req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const gudangIdRaw = url.searchParams.get("gudangId");
    const convertibleOnly = url.searchParams.get("convertibleOnly") === "true";
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");

    const gudangId = gudangIdRaw
      ? (parsePositiveIntId(gudangIdRaw) ?? undefined)
      : undefined;
    const page = pageRaw ? (parsePositiveIntId(pageRaw) ?? 1) : 1;
    const pageSize = pageSizeRaw ? (parsePositiveIntId(pageSizeRaw) ?? 20) : 20;

    const result = await listPermintaanPembelian({
      q,
      status,
      gudangId,
      convertibleOnly,
      from,
      to,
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
    const actor = await requirePermission("permintaan_pembelian:create", req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = permintaanPembelianCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data Permintaan Pembelian tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await createPermintaanPembelian(parsed.data, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json({ item }, { status: 201 });
    } catch (err) {
      if (err instanceof PermintaanPembelianError) {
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
