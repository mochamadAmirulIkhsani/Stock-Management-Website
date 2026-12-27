import { NextResponse } from "next/server";
import { authErrorResponse, requireRole } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const user = await requireRole(["ADMIN"], req);
    return NextResponse.json({ ok: true, admin: user.username }, { status: 200 });
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }
}
