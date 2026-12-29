import { count, desc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, gudang, mutasiStok, satuan, users } from "@/db/schema";
import {
  authErrorResponse,
  hasPermission,
  ForbiddenError,
  requireAnyPermission,
  requireAuth,
} from "@/lib/auth";
import {
  buildMutasiStokFilters,
  mutasiCreateSchema,
  MutasiStokError,
  recordStockMutation,
} from "@/lib/mutasi-stok";

export async function GET(req: Request) {
  try {
    await requireAnyPermission(
      ["mutasi_stok:view", "barang_masuk:view", "barang_keluar:view"],
      req
    );
    const url = new URL(req.url);

    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 20;

    const filterResult = buildMutasiStokFilters(url.searchParams);
    if (!filterResult.ok) {
      return NextResponse.json({ error: filterResult.error }, { status: 400 });
    }
    const { whereClause } = filterResult;
    const db = getDb();

    const [{ total }] = await db
      .select({ total: count(mutasiStok.id) })
      .from(mutasiStok)
      .where(whereClause);

    const items = await db
      .select({
        id: mutasiStok.id,
        gudangId: mutasiStok.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangName: gudang.namaGudang,
        barangId: mutasiStok.barangId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        type: mutasiStok.type,
        quantityDelta: mutasiStok.quantityDelta,
        resultingBalance: mutasiStok.resultingBalance,
        unitCost: mutasiStok.unitCost,
        totalCostDelta: mutasiStok.totalCostDelta,
        resultingUnitCost: mutasiStok.resultingUnitCost,
        resultingTotalValue: mutasiStok.resultingTotalValue,
        note: mutasiStok.note,
        documentNumber: mutasiStok.documentNumber,
        documentType: mutasiStok.documentType,
        documentId: mutasiStok.documentId,
        referenceMutasiId: mutasiStok.referenceMutasiId,
        isVoided: sql<boolean>`EXISTS (SELECT 1 FROM mutasi_stok v WHERE v.reference_mutasi_id = ${mutasiStok.id})`,
        dibuatOleh: mutasiStok.dibuatOleh,
        dibuatOlehUsername: users.username,
        createdAt: mutasiStok.createdAt,
      })
      .from(mutasiStok)
      .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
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

    const requiredPermission =
      parsed.data.type === "MASUK"
        ? "barang_masuk:create"
        : "barang_keluar:create";
    if (!hasPermission(user, requiredPermission)) {
      throw new ForbiddenError();
    }

    const db = getDb();
    const result = await recordStockMutation(db, {
      barangId: parsed.data.barangId,
      gudangId: parsed.data.gudangId,
      type: parsed.data.type,
      quantity: parsed.data.quantity,
      unitCost: parsed.data.unitCost,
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
