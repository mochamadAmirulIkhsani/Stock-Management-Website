import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { getKinerjaPemasok } from "@/lib/kinerja-pemasok";
import { parsePositiveIntId } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("kinerja_pemasok:view", req);

    const url = new URL(req.url);
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;
    const pemasokIdRaw = url.searchParams.get("pemasokId");
    const pemasokId = pemasokIdRaw
      ? (parsePositiveIntId(pemasokIdRaw) ?? undefined)
      : undefined;

    const result = await getKinerjaPemasok({ from, to, q, pemasokId });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
