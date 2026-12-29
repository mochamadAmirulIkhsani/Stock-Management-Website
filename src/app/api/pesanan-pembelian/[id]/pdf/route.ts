import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getPesananPembelianById } from "@/lib/pesanan-pembelian";
import { buildPesananPembelianPdfResponse } from "@/lib/pesanan-pembelian-pdf";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("pesanan_pembelian:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID Pesanan Pembelian tidak valid." },
        { status: 400 }
      );
    }

    const po = await getPesananPembelianById(id);
    if (!po) {
      return NextResponse.json(
        { error: "Pesanan Pembelian tidak ditemukan." },
        { status: 404 }
      );
    }

    return await buildPesananPembelianPdfResponse(po);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
