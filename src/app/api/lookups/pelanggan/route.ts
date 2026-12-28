import { and, asc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { pelanggan } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { escapeIlike } from "@/lib/sql-utils";

const PELANGGAN_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "pelanggan:view",
  "pelanggan:create",
  "pelanggan:edit",
  "barang_keluar:view",
  "barang_keluar:create",
  "laporan_penjualan:view",
];

export async function GET(req: Request) {
  try {
    await requireAnyPermission(PELANGGAN_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: pelanggan.id,
        kode: pelanggan.kodePelanggan,
        nama: pelanggan.namaPelanggan,
        tipePelanggan: pelanggan.tipePelanggan,
      })
      .from(pelanggan)
      .where(
        pattern
          ? and(
              eq(pelanggan.isArchived, false),
              or(
                ilike(pelanggan.kodePelanggan, pattern),
                ilike(pelanggan.namaPelanggan, pattern)
              )
            )
          : eq(pelanggan.isArchived, false)
      )
      .orderBy(asc(pelanggan.namaPelanggan), asc(pelanggan.id))
      .limit(200);

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
