import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  createReturPembelian,
  listReturPembelian,
  returPembelianCreateSchema,
  ReturPembelianError,
} from "@/lib/retur-pembelian";

export async function GET(req: Request) {
  try {
    await requirePermission("retur_pembelian:view", req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const sourceType = url.searchParams.get("sourceType") ?? undefined;
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const gudangIdRaw = url.searchParams.get("gudangId");
    const pemasokIdRaw = url.searchParams.get("pemasokId");
    const barangMasukIdRaw = url.searchParams.get("barangMasukId");
    const pesananPembelianIdRaw = url.searchParams.get("pesananPembelianId");
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");

    const gudangId = gudangIdRaw
      ? (parsePositiveIntId(gudangIdRaw) ?? undefined)
      : undefined;
    const pemasokId = pemasokIdRaw
      ? (parsePositiveIntId(pemasokIdRaw) ?? undefined)
      : undefined;
    const barangMasukId = barangMasukIdRaw
      ? (parsePositiveIntId(barangMasukIdRaw) ?? undefined)
      : undefined;
    const pesananPembelianId = pesananPembelianIdRaw
      ? (parsePositiveIntId(pesananPembelianIdRaw) ?? undefined)
      : undefined;
    const page = pageRaw ? (parsePositiveIntId(pageRaw) ?? 1) : 1;
    const pageSize = pageSizeRaw ? (parsePositiveIntId(pageSizeRaw) ?? 20) : 20;

    const result = await listReturPembelian({
      q,
      status,
      sourceType,
      gudangId,
      pemasokId,
      barangMasukId,
      pesananPembelianId,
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
    const actor = await requirePermission("retur_pembelian:create", req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = returPembelianCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data dokumen Retur Pembelian tidak valid.",
        },
        { status: 400 }
      );
    }

    try {
      const item = await createReturPembelian(parsed.data, {
        id: actor.id,
        username: actor.username,
      });
      return NextResponse.json({ item }, { status: 201 });
    } catch (err) {
      if (err instanceof ReturPembelianError) {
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
