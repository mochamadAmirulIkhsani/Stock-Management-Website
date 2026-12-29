import { asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { adjustmentReasons } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";

const ALASAN_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "penyesuaian_stok:view",
  "penyesuaian_stok:create",
  "pengaturan:view",
  "pengaturan:manage",
];

export async function GET(req: Request) {
  try {
    await requireAnyPermission(ALASAN_LOOKUP_PERMISSIONS, req);
    const db = getDb();
    const rows = await db
      .select({
        id: adjustmentReasons.id,
        code: adjustmentReasons.code,
        name: adjustmentReasons.name,
        isSystem: adjustmentReasons.isSystem,
      })
      .from(adjustmentReasons)
      .where(eq(adjustmentReasons.isActive, true))
      .orderBy(desc(adjustmentReasons.isSystem), asc(adjustmentReasons.name));

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
