import { NextResponse } from "next/server";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { getGroupedPermissionsCatalog } from "@/lib/roles";

export async function GET(req: Request) {
  try {
    await requireAnyPermission(["peran:view", "peran:manage"], req);
  } catch (err) {
    const res = authErrorResponse(err);
    if (res) return res;
    throw err;
  }

  const catalog = await getGroupedPermissionsCatalog();
  return NextResponse.json(catalog, { status: 200 });
}
