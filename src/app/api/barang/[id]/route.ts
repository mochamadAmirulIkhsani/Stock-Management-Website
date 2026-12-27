import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, satuan } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  barangUpdateSchema,
  getPgErrorCode,
  hasBarangMutasiStok,
  parsePositiveIntId,
} from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("barang:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json({ error: "ID barang tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [item] = await db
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
      .where(eq(barang.id, id))
      .limit(1);

    if (!item) {
      return NextResponse.json({ error: "Barang tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("barang:edit", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json({ error: "ID barang tidak valid." }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = barangUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data barang tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: barang.id })
      .from(barang)
      .where(eq(barang.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Barang tidak ditemukan." }, { status: 404 });
    }

    if (parsed.data.satuanId !== undefined) {
      const [sat] = await db
        .select({ id: satuan.id })
        .from(satuan)
        .where(eq(satuan.id, parsed.data.satuanId))
        .limit(1);
      if (!sat) {
        return NextResponse.json({ error: "Satuan tidak ditemukan." }, { status: 400 });
      }
    }

    if (parsed.data.kategoriId !== undefined && parsed.data.kategoriId !== null) {
      const [kat] = await db
        .select({ id: kategori.id })
        .from(kategori)
        .where(eq(kategori.id, parsed.data.kategoriId))
        .limit(1);
      if (!kat) {
        return NextResponse.json({ error: "Kategori tidak ditemukan." }, { status: 400 });
      }
    }

    if (parsed.data.kodeSku !== undefined) {
      const [dup] = await db
        .select({ id: barang.id })
        .from(barang)
        .where(
          and(
            eq(sql`lower(${barang.kodeSku})`, parsed.data.kodeSku.toLowerCase()),
            ne(barang.id, id)
          )
        )
        .limit(1);
      if (dup) {
        return NextResponse.json({ error: "Kode SKU sudah digunakan." }, { status: 409 });
      }
    }

    const updateValues: Partial<typeof barang.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.kodeSku !== undefined) updateValues.kodeSku = parsed.data.kodeSku;
    if (parsed.data.namaBarang !== undefined) updateValues.namaBarang = parsed.data.namaBarang;
    if (parsed.data.kategoriId !== undefined) updateValues.kategoriId = parsed.data.kategoriId;
    if (parsed.data.satuanId !== undefined) updateValues.satuanId = parsed.data.satuanId;
    if (parsed.data.stokMinimum !== undefined) updateValues.stokMinimum = parsed.data.stokMinimum;
    if (parsed.data.isArchived !== undefined) updateValues.isArchived = parsed.data.isArchived;

    const [updated] = await db
      .update(barang)
      .set(updateValues)
      .where(eq(barang.id, id))
      .returning();

    return NextResponse.json({ item: updated }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      return NextResponse.json({ error: "Kode SKU sudah digunakan." }, { status: 409 });
    }
    throw err;
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("barang:delete", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json({ error: "ID barang tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: barang.id })
      .from(barang)
      .where(eq(barang.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Barang tidak ditemukan." }, { status: 404 });
    }

    const hasMutations = await hasBarangMutasiStok(db, id);
    if (hasMutations) {
      return NextResponse.json(
        {
          error:
            "Barang yang sudah memiliki Mutasi Stok tidak dapat dihapus permanen. Gunakan arsip sebagai gantinya.",
        },
        { status: 409 }
      );
    }

    const [deleted] = await db.delete(barang).where(eq(barang.id, id)).returning();
    return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23503") {
      return NextResponse.json(
        {
          error:
            "Barang yang sudah memiliki Mutasi Stok tidak dapat dihapus permanen. Gunakan arsip sebagai gantinya.",
        },
        { status: 409 }
      );
    }
    throw err;
  }
}
