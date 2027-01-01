import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, merek, satuan, stokGudang } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  barangUpdateSchema,
  fetchStokPerGudangMap,
  getPgConstraintName,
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
      .where(eq(barang.id, id))
      .limit(1);

    if (!item) {
      return NextResponse.json({ error: "Barang tidak ditemukan." }, { status: 404 });
    }

    const stokMap = await fetchStokPerGudangMap(db, [item.id]);

    return NextResponse.json(
      {
        item: {
          ...item,
          stokPerGudang: stokMap.get(item.id) ?? [],
        },
      },
      { status: 200 }
    );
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
    const actor = await requirePermission("barang:edit", req);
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
      .select({ id: barang.id, isArchived: barang.isArchived })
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

    if (parsed.data.merekId !== undefined && parsed.data.merekId !== null) {
      const [mrk] = await db
        .select({ id: merek.id })
        .from(merek)
        .where(eq(merek.id, parsed.data.merekId))
        .limit(1);
      if (!mrk) {
        return NextResponse.json({ error: "Merek tidak ditemukan." }, { status: 400 });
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

    if (parsed.data.barcode !== undefined && parsed.data.barcode !== null) {
      const [dupBarcode] = await db
        .select({ id: barang.id })
        .from(barang)
        .where(
          and(
            isNotNull(barang.barcode),
            eq(sql`lower(${barang.barcode})`, parsed.data.barcode.toLowerCase()),
            ne(barang.id, id)
          )
        )
        .limit(1);
      if (dupBarcode) {
        return NextResponse.json({ error: "Barcode sudah digunakan." }, { status: 409 });
      }
    }

    const updateValues: Partial<typeof barang.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.kodeSku !== undefined) updateValues.kodeSku = parsed.data.kodeSku;
    if (parsed.data.namaBarang !== undefined) updateValues.namaBarang = parsed.data.namaBarang;
    if (parsed.data.kategoriId !== undefined) updateValues.kategoriId = parsed.data.kategoriId;
    if (parsed.data.merekId !== undefined) updateValues.merekId = parsed.data.merekId;
    if (parsed.data.satuanId !== undefined) updateValues.satuanId = parsed.data.satuanId;
    if (parsed.data.barcode !== undefined) updateValues.barcode = parsed.data.barcode;
    if (parsed.data.deskripsi !== undefined) updateValues.deskripsi = parsed.data.deskripsi;
    if (parsed.data.hargaBeliDefault !== undefined) {
      updateValues.hargaBeliDefault = parsed.data.hargaBeliDefault;
    }
    if (parsed.data.hargaJualDefault !== undefined) {
      updateValues.hargaJualDefault = parsed.data.hargaJualDefault;
    }
    if (parsed.data.stokMinimum !== undefined) updateValues.stokMinimum = parsed.data.stokMinimum;
    if (parsed.data.isArchived !== undefined) updateValues.isArchived = parsed.data.isArchived;

    const [updated] = await db
      .update(barang)
      .set(updateValues)
      .where(eq(barang.id, id))
      .returning();

    const action =
      parsed.data.isArchived === true && !existing.isArchived
        ? "BARANG_ARCHIVE"
        : parsed.data.isArchived === false && existing.isArchived
          ? "BARANG_RESTORE"
          : "BARANG_UPDATE";

    await recordAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      action,
      entityType: "BARANG",
      entityId: updated.id,
      ipAddress: extractClientIp(req),
      metadata: { kodeSku: updated.kodeSku, namaBarang: updated.namaBarang },
      details:
        action === "BARANG_ARCHIVE"
          ? `Arsipkan Barang ${updated.kodeSku} — ${updated.namaBarang}.`
          : action === "BARANG_RESTORE"
            ? `Pulihkan Barang ${updated.kodeSku} — ${updated.namaBarang}.`
            : `Perbarui Barang ${updated.kodeSku} — ${updated.namaBarang}.`,
    });

    return NextResponse.json({ item: updated }, { status: 200 });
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

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("barang:delete", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json({ error: "ID barang tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: barang.id, isArchived: barang.isArchived })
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

    const deleted = await db.transaction(async (tx) => {
      await tx
        .delete(stokGudang)
        .where(and(eq(stokGudang.barangId, id), sql`${stokGudang.sisaStok} = 0`));
      const [row] = await tx.delete(barang).where(eq(barang.id, id)).returning();
      if (row) {
        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "BARANG_DELETE",
            entityType: "BARANG",
            entityId: row.id,
            ipAddress: extractClientIp(req),
            metadata: { kodeSku: row.kodeSku, namaBarang: row.namaBarang },
            details: `Hapus Barang ${row.kodeSku} — ${row.namaBarang}.`,
          },
          tx
        );
      }
      return row;
    });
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
