import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { listValuasiStok } from "@/lib/valuasi-stok";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseAsOfTimestamp(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (DATE_ONLY_RE.test(trimmed)) {
    const parsed = new Date(`${trimmed}T23:59:59.999Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function GET(req: Request) {
  try {
    await requirePermission("valuasi_stok:view", req);
    const url = new URL(req.url);

    const gudangIdRaw = url.searchParams.get("gudangId")?.trim() ?? "";
    const kategoriIdRaw = url.searchParams.get("kategoriId")?.trim() ?? "";
    const merekIdRaw = url.searchParams.get("merekId")?.trim() ?? "";
    const asOfRaw = url.searchParams.get("asOf")?.trim() ?? "";
    const onlyUnsetCostRaw = url.searchParams.get("onlyUnsetCost")?.trim() ?? "";
    const q = url.searchParams.get("q")?.trim() ?? undefined;
    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");

    let gudangId: number | undefined;
    if (gudangIdRaw && gudangIdRaw !== "all") {
      const parsed = parsePositiveIntId(gudangIdRaw);
      if (!parsed) {
        return NextResponse.json(
          { error: "Filter gudang tidak valid." },
          { status: 400 }
        );
      }
      gudangId = parsed;
    }

    let kategoriId: number | undefined;
    if (kategoriIdRaw) {
      const parsed = parsePositiveIntId(kategoriIdRaw);
      if (!parsed) {
        return NextResponse.json(
          { error: "Filter kategori tidak valid." },
          { status: 400 }
        );
      }
      kategoriId = parsed;
    }

    let merekId: number | undefined;
    if (merekIdRaw) {
      const parsed = parsePositiveIntId(merekIdRaw);
      if (!parsed) {
        return NextResponse.json(
          { error: "Filter merek tidak valid." },
          { status: 400 }
        );
      }
      merekId = parsed;
    }

    let asOfDate: Date | null = null;
    if (asOfRaw) {
      asOfDate = parseAsOfTimestamp(asOfRaw);
      if (!asOfDate) {
        return NextResponse.json(
          { error: "Format tanggal historis (asOf) tidak valid." },
          { status: 400 }
        );
      }
    }

    const onlyUnsetCost =
      onlyUnsetCostRaw === "true" || onlyUnsetCostRaw === "1";
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0
        ? Math.min(rawPageSize, 100)
        : 20;

    const result = await listValuasiStok({
      gudangId,
      asOf: asOfDate,
      asOfRaw: asOfRaw || null,
      kategoriId,
      merekId,
      onlyUnsetCost,
      q,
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
