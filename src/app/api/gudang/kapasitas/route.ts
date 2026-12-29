import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { getGudangCapacitySummary } from "@/lib/gudang";

export async function GET(req: Request) {
  try {
    await requirePermission("gudang:view", req);
    const db = getDb();
    const summary = await getGudangCapacitySummary(db);
    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
