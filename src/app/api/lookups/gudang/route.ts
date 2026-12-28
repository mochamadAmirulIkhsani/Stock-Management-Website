import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import { escapeIlike } from "@/lib/sql-utils";

export async function GET(req: Request) {
  try {
    await requireAuth(req);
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
