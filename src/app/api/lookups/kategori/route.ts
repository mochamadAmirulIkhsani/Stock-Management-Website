import { asc, ilike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { kategori } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";

const KATEGORI_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "barang:view",
  "barang:create",
  "barang:edit",
  "kategori:manage",
  "stok:view",
  "mutasi_stok:view",
  "laporan_inventaris:view",
];

function escapeIlike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function GET(req: Request) {
  try {
    await requireAnyPermission(KATEGORI_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: kategori.id,
        nama: kategori.name,
      })
      .from(kategori)
      .where(pattern ? ilike(kategori.name, pattern) : undefined)
      .orderBy(asc(kategori.name), asc(kategori.id))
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
