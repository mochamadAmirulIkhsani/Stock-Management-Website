import { asc, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { roles } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";

const ROLES_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "pengguna:view",
  "pengguna:create",
  "pengguna:edit",
  "peran:view",
  "peran:manage",
];

function escapeIlike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function GET(req: Request) {
  try {
    await requireAnyPermission(ROLES_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: roles.id,
        kode: roles.slug,
        nama: roles.name,
      })
      .from(roles)
      .where(
        pattern
          ? or(ilike(roles.name, pattern), ilike(roles.slug, pattern))
          : undefined
      )
      .orderBy(asc(roles.name), asc(roles.id))
      .limit(200);

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
