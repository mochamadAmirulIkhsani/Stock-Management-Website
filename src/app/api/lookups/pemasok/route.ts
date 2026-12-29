import { and, asc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { pemasok } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { escapeIlike } from "@/lib/sql-utils";

const PEMASOK_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "pemasok:view",
  "pemasok:create",
  "pemasok:edit",
  "barang_masuk:view",
  "barang_masuk:create",
  "permintaan_pembelian:view",
  "permintaan_pembelian:create",
  "pesanan_pembelian:view",
  "pesanan_pembelian:create",
  "retur_pembelian:view",
  "retur_pembelian:create",
  "laporan_pembelian:view",
];

export async function GET(req: Request) {
  try {
    await requireAnyPermission(PEMASOK_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: pemasok.id,
        kode: pemasok.kodePemasok,
        nama: pemasok.namaPemasok,
      })
      .from(pemasok)
      .where(
        pattern
          ? and(
              eq(pemasok.isArchived, false),
              or(
                ilike(pemasok.kodePemasok, pattern),
                ilike(pemasok.namaPemasok, pattern)
              )
            )
          : eq(pemasok.isArchived, false)
      )
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id))
      .limit(200);

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
