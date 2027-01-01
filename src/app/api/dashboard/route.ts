import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  DashboardError,
  getDashboardData,
  type DashboardTrendDays,
} from "@/lib/dashboard";
import { parsePositiveIntId } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    const session = await requirePermission("beranda:view", req);

    const url = new URL(req.url);
    const gudangIdParam = (url.searchParams.get("gudangId") ?? "").trim();
    const trendDaysParam = (url.searchParams.get("trendDays") ?? "").trim();

    let gudangId: number | null = null;
    if (gudangIdParam && gudangIdParam !== "all") {
      const parsed = parsePositiveIntId(gudangIdParam);
      if (!parsed) {
        return NextResponse.json(
          { error: "Filter gudang tidak valid." },
          { status: 400 }
        );
      }
      gudangId = parsed;
    }

    let trendDays: DashboardTrendDays = 7;
    if (trendDaysParam) {
      if (trendDaysParam === "7") {
        trendDays = 7;
      } else if (trendDaysParam === "30") {
        trendDays = 30;
      } else {
        return NextResponse.json(
          { error: "Parameter trendDays harus bernilai 7 atau 30." },
          { status: 400 }
        );
      }
    }

    const db = getDb();
    const data = await getDashboardData(db, {
      gudangId,
      trendDays,
      user: session,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof DashboardError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
