import { and, count, desc, eq, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, mutasiStok, satuan, users } from "@/db/schema";
import { authErrorResponse, requireAuth } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  mutasiCreateSchema,
  MutasiStokError,
  recordStockMutation,
} from "@/lib/mutasi-stok";

const ALLOWED_TYPES = new Set(["MASUK", "KELUAR", "OPNAME", "VOID"]);

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const barangIdParam = url.searchParams.get("barangId")?.trim() ?? "";
    const typeParam = url.searchParams.get("type")?.trim().toUpperCase() ?? "";

    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 20;

    const conditions: SQL[] = [];

    if (barangIdParam) {
      const bId = parsePositiveIntId(barangIdParam);
      if (!bId) {
        return NextResponse.json({ error: "Filter barang tidak valid." }, { status: 400 });
      }
      conditions.push(eq(mutasiStok.barangId, bId));
    }

    if (typeParam) {
      if (!ALLOWED_TYPES.has(typeParam)) {
        return NextResponse.json({ error: "Filter jenis mutasi tidak valid." }, { status: 400 });
      }
      conditions.push(
        eq(mutasiStok.type, typeParam as "MASUK" | "KELUAR" | "OPNAME" | "VOID")
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const db = getDb();

    const [{ total }] = await db
      .select({ total: count(mutasiStok.id) })
      .from(mutasiStok)
      .where(whereClause);

    const items = await db
      .select({
        id: mutasiStok.id,
        barangId: mutasiStok.barangId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        type: mutasiStok.type,
        quantityDelta: mutasiStok.quantityDelta,
        resultingBalance: mutasiStok.resultingBalance,
        note: mutasiStok.note,
        dibuatOleh: mutasiStok.dibuatOleh,
        dibuatOlehUsername: users.username,
        createdAt: mutasiStok.createdAt,
      })
      .from(mutasiStok)
      .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
      .where(whereClause)
      .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return NextResponse.json(
      { items, total, page, pageSize, totalPages },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = mutasiCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data mutasi stok tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = await recordStockMutation(db, {
      barangId: parsed.data.barangId,
      type: parsed.data.type,
      quantity: parsed.data.quantity,
      note: parsed.data.note,
      userId: user.id,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (err instanceof MutasiStokError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
