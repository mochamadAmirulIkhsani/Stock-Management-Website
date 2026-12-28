import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const user = await requirePermission("pengaturan:view", req);
    return NextResponse.json({ ok: true, admin: user.username }, { status: 200 });
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }
}
