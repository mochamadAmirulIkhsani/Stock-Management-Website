import { and, asc, count, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, satuan } from "@/db/schema";
import { authErrorResponse, requireAuth, requireRole } from "@/lib/auth";
import { barangCreateSchema, getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const kategoriIdParam = url.searchParams.get("kategoriId")?.trim() ?? "";
    const statusParam = (url.searchParams.get("status")?.trim() ?? "semua").toLowerCase();
    const archivedParam = (url.searchParams.get("archived")?.trim() ?? "false").toLowerCase();

    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 20;

    const conditions: SQL[] = [];

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(or(ilike(barang.kodeSku, pattern), ilike(barang.namaBarang, pattern))!);
    }

    if (kategoriIdParam === "none") {
      conditions.push(isNull(barang.kategoriId));
    } else if (kategoriIdParam) {
      const katId = parsePositiveIntId(kategoriIdParam);
      if (!katId) {
        return NextResponse.json({ error: "Filter kategori tidak valid." }, { status: 400 });
      }
      conditions.push(eq(barang.kategoriId, katId));
    }

    if (archivedParam === "true") {
      conditions.push(eq(barang.isArchived, true));
    } else if (archivedParam === "false") {
      conditions.push(eq(barang.isArchived, false));
    } else if (archivedParam !== "all") {
      return NextResponse.json({ error: "Filter arsip tidak valid." }, { status: 400 });
    }

    if (statusParam === "habis") {
      conditions.push(sql`${barang.sisaStok} <= 0`);
    } else if (statusParam === "menipis" || statusParam === "stok_menipis") {
      conditions.push(sql`${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum}`);
    } else if (statusParam === "aman") {
      conditions.push(sql`${barang.sisaStok} > ${barang.stokMinimum}`);
    } else if (statusParam !== "semua") {
      return NextResponse.json({ error: "Filter status stok tidak valid." }, { status: 400 });
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const db = getDb();

    const [{ total }] = await db
      .select({ total: count(barang.id) })
      .from(barang)
      .where(whereClause);

    const items = await db
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        kategoriId: barang.kategoriId,
        kategoriName: kategori.name,
        satuanId: barang.satuanId,
        satuanName: satuan.name,
        sisaStok: barang.sisaStok,
        stokMinimum: barang.stokMinimum,
        isArchived: barang.isArchived,
        createdAt: barang.createdAt,
        updatedAt: barang.updatedAt,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
      .where(whereClause)
      .orderBy(asc(barang.namaBarang), asc(barang.id))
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
    await requireRole(["ADMIN"], req);
    const body = await req.json().catch(() => null);
    const parsed = barangCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data barang tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();

    const [sat] = await db
      .select({ id: satuan.id })
      .from(satuan)
      .where(eq(satuan.id, parsed.data.satuanId))
      .limit(1);
    if (!sat) {
      return NextResponse.json({ error: "Satuan tidak ditemukan." }, { status: 400 });
    }

    if (parsed.data.kategoriId !== null) {
      const [kat] = await db
        .select({ id: kategori.id })
        .from(kategori)
        .where(eq(kategori.id, parsed.data.kategoriId))
        .limit(1);
      if (!kat) {
        return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 400 });
      }
    }

    const [existingSku] = await db
      .select({ id: barang.id })
      .from(barang)
      .where(eq(sql`lower(${barang.kodeSku})`, parsed.data.kodeSku.toLowerCase()))
      .limit(1);
    if (existingSku) {
      return NextResponse.json({ error: "Kode SKU sudah digunakan." }, { status: 409 });
    }

    const [created] = await db
      .insert(barang)
      .values({
        kodeSku: parsed.data.kodeSku,
        namaBarang: parsed.data.namaBarang,
        kategoriId: parsed.data.kategoriId,
        satuanId: parsed.data.satuanId,
        stokMinimum: parsed.data.stokMinimum,
        sisaStok: "0.00",
        isArchived: false,
      })
      .returning();

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      return NextResponse.json({ error: "Kode SKU sudah digunakan." }, { status: 409 });
    }
    throw err;
  }
}
