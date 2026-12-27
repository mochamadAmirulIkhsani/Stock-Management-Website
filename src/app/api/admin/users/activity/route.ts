import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getPerUserActivityData } from "@/lib/user-activity";

export async function GET(req: Request) {
  try {
    await requirePermission("aktivitas_pengguna:view", req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const { searchParams } = new URL(req.url);
  const rawUserId = searchParams.get("userId");
  let userId: number | null = null;
  if (rawUserId !== null && rawUserId.trim() !== "") {
    userId = parsePositiveIntId(rawUserId);
    if (!userId) {
      return NextResponse.json(
        { error: "ID pengguna tidak valid." },
        { status: 400 }
      );
    }
  }

  const action = searchParams.get("action")?.trim() || null;
  const rawLimit = Number(searchParams.get("limit") ?? "100");
  const limit =
    Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 200
      ? rawLimit
      : 100;

  const result = await getPerUserActivityData({ userId, action, limit });
  if (result.userNotFound) {
    return NextResponse.json(
      { error: "Pengguna tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      summaries: result.summaries,
      selectedUser: result.selectedUser,
      history: result.history,
    },
    { status: 200 }
  );
}
