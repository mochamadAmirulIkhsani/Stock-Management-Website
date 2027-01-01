import { and, asc, count, eq, isNotNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, merek, satuan } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  barangCreateSchema,
  buildBarangFilters,
  fetchStokPerGudangMap,
  getPgConstraintName,
  getPgErrorCode,
} from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("barang:view", req);
    const url = new URL(req.url);

    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 20;

    const filterResult = buildBarangFilters(url.searchParams);
    if (!filterResult.ok) {
      return NextResponse.json({ error: filterResult.error }, { status: 400 });
    }
    const { whereClause } = filterResult;
    const db = getDb();

    const [{ total }] = await db
      .select({ total: count(barang.id) })
      .from(barang)
      .where(whereClause);

    const rows = await db
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        kategoriId: barang.kategoriId,
        kategoriName: kategori.name,
        merekId: barang.merekId,
        merekName: merek.name,
        satuanId: barang.satuanId,
        satuanName: satuan.name,
        barcode: barang.barcode,
        deskripsi: barang.deskripsi,
        hargaBeliDefault: barang.hargaBeliDefault,
        hargaJualDefault: barang.hargaJualDefault,
        sisaStok: barang.sisaStok,
        stokMinimum: barang.stokMinimum,
        isArchived: barang.isArchived,
        createdAt: barang.createdAt,
        updatedAt: barang.updatedAt,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
      .leftJoin(merek, eq(barang.merekId, merek.id))
      .where(whereClause)
      .orderBy(asc(barang.namaBarang), asc(barang.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const stokMap = await fetchStokPerGudangMap(
      db,
      rows.map((r) => r.id)
    );
    const items = rows.map((row) => ({
      ...row,
      stokPerGudang: stokMap.get(row.id) ?? [],
    }));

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
    const actor = await requirePermission("barang:create", req);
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

    if (parsed.data.merekId !== null) {
      const [mrk] = await db
        .select({ id: merek.id })
        .from(merek)
        .where(eq(merek.id, parsed.data.merekId))
        .limit(1);
      if (!mrk) {
        return NextResponse.json({ error: "Merek tidak ditemukan." }, { status: 400 });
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

    if (parsed.data.barcode !== null) {
      const [existingBarcode] = await db
        .select({ id: barang.id })
        .from(barang)
        .where(
          and(
            isNotNull(barang.barcode),
            eq(sql`lower(${barang.barcode})`, parsed.data.barcode.toLowerCase())
          )
        )
        .limit(1);
      if (existingBarcode) {
        return NextResponse.json({ error: "Barcode sudah digunakan." }, { status: 409 });
      }
    }

    const [created] = await db
      .insert(barang)
      .values({
        kodeSku: parsed.data.kodeSku,
        namaBarang: parsed.data.namaBarang,
        kategoriId: parsed.data.kategoriId,
        merekId: parsed.data.merekId,
        satuanId: parsed.data.satuanId,
        barcode: parsed.data.barcode,
        deskripsi: parsed.data.deskripsi,
        hargaBeliDefault: parsed.data.hargaBeliDefault,
        hargaJualDefault: parsed.data.hargaJualDefault,
        stokMinimum: parsed.data.stokMinimum,
        sisaStok: "0.00",
        isArchived: false,
      })
      .returning();

    await recordAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "BARANG_CREATE",
      entityType: "BARANG",
      entityId: created.id,
      ipAddress: extractClientIp(req),
      metadata: { kodeSku: created.kodeSku, namaBarang: created.namaBarang },
      details: `Tambah Barang ${created.kodeSku} — ${created.namaBarang}.`,
    });

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      const constraint = getPgConstraintName(err) ?? "";
      if (constraint.includes("barcode")) {
        return NextResponse.json({ error: "Barcode sudah digunakan." }, { status: 409 });
      }
      return NextResponse.json({ error: "Kode SKU sudah digunakan." }, { status: 409 });
    }
    throw err;
  }
}
