import { and, asc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, satuan } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { escapeIlike } from "@/lib/sql-utils";

const BARANG_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "barang:view",
  "barang:create",
  "barang:edit",
  "stok:view",
  "mutasi_stok:view",
  "barang_masuk:view",
  "barang_masuk:create",
  "barang_keluar:view",
  "barang_keluar:create",
  "penyesuaian_stok:view",
  "penyesuaian_stok:create",
  "transfer_stok:view",
  "transfer_stok:create",
  "transfer_stok:receive",
  "stok_opname:view",
  "stok_opname:create",
  "laporan_inventaris:view",
];

export async function GET(req: Request) {
  try {
    await requireAnyPermission(BARANG_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: barang.id,
        kode: barang.kodeSku,
        nama: barang.namaBarang,
        barcode: barang.barcode,
        satuanName: satuan.name,
        sisaStok: barang.sisaStok,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(
        pattern
          ? and(
              eq(barang.isArchived, false),
              or(
                ilike(barang.kodeSku, pattern),
                ilike(barang.namaBarang, pattern),
                ilike(barang.barcode, pattern)
              )
            )
          : eq(barang.isArchived, false)
      )
      .orderBy(asc(barang.namaBarang), asc(barang.id))
      .limit(200);

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
