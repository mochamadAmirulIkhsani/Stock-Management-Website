import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { escapeIlike } from "@/lib/sql-utils";

const GUDANG_LOOKUP_PERMISSIONS: readonly PermissionCode[] = [
  "gudang:view",
  "gudang:manage",
  "lokasi_gudang:manage",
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
  "stok_opname:finalize",
  "pengaturan:view",
  "pengaturan:manage",
  "laporan_inventaris:view",
];

export async function GET(req: Request) {
  try {
    await requireAnyPermission(GUDANG_LOOKUP_PERMISSIONS, req);
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = q ? `%${escapeIlike(q)}%` : null;

    const db = getDb();
    const rows = await db
      .select({
        id: gudang.id,
        kode: gudang.kodeGudang,
        nama: gudang.namaGudang,
        isDefault: gudang.isDefault,
      })
      .from(gudang)
      .where(
        pattern
          ? and(
              eq(gudang.isArchived, false),
              or(
                ilike(gudang.kodeGudang, pattern),
                ilike(gudang.namaGudang, pattern)
              )
            )
          : eq(gudang.isArchived, false)
      )
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id))
      .limit(200);

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
