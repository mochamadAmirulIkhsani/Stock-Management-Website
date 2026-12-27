import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { getDashboardData } from "@/lib/dashboard";

export async function GET(req: Request) {
  try {
    await requirePermission("beranda:view", req);
    const db = getDb();
    const data = await getDashboardData(db);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
