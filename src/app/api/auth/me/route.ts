import { NextResponse } from "next/server";
import { authErrorResponse, requireAuth } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const user = await requireAuth(req);
    return NextResponse.json({ user }, { status: 200 });
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }
}
