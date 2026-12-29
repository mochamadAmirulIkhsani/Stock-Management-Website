import { asc, ilike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { merek } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { escapeIlike } from "@/lib/sql-utils";

const MEREK_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "barang:view",
  "barang:create",
  "barang:edit",
  "merek:manage",
  "stok:view",
  "mutasi_stok:view",
  "laporan_inventaris:view",
];

export async function GET(req: Request) {
  try {
    await requireAnyPermission(MEREK_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: merek.id,
        nama: merek.name,
      })
      .from(merek)
      .where(pattern ? ilike(merek.name, pattern) : undefined)
      .orderBy(asc(merek.name), asc(merek.id))
      .limit(200);

    return NextResponse.json(
      {
        items: rows.map((row) => ({
          id: row.id,
          kode: null,
          nama: row.nama,
        })),
      },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
