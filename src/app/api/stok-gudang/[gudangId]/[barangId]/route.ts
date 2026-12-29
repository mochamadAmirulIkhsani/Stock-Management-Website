import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, gudang, lokasiGudang, stokGudang } from "@/db/schema";
import { authErrorResponse, requireAnyPermission } from "@/lib/auth";
import { stokGudangUpdateSchema } from "@/lib/gudang";
import { parsePositiveIntId } from "@/lib/master-data";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ gudangId: string; barangId: string }> }
) {
  try {
    await requireAnyPermission(["lokasi_gudang:manage", "gudang:manage"], req);

    const { gudangId: rawGudangId, barangId: rawBarangId } =
      await context.params;
    const gudangId = parsePositiveIntId(rawGudangId);
    const barangId = parsePositiveIntId(rawBarangId);
    if (!gudangId || !barangId) {
      return NextResponse.json(
        { error: "ID gudang atau barang tidak valid." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = stokGudangUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data stok gudang tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();

    const [[gRow], [bRow]] = await Promise.all([
      db
        .select({ id: gudang.id, isArchived: gudang.isArchived })
        .from(gudang)
        .where(eq(gudang.id, gudangId))
        .limit(1),
      db
        .select({ id: barang.id })
        .from(barang)
        .where(eq(barang.id, barangId))
        .limit(1),
    ]);

    if (!gRow) {
      return NextResponse.json(
        { error: "Gudang tidak ditemukan." },
        { status: 404 }
      );
    }
    if (!bRow) {
      return NextResponse.json(
        { error: "Barang tidak ditemukan." },
        { status: 404 }
      );
    }

    if (parsed.data.lokasiId !== undefined && parsed.data.lokasiId !== null) {
      const [lok] = await db
        .select({ id: lokasiGudang.id })
        .from(lokasiGudang)
        .where(
          and(
            eq(lokasiGudang.id, parsed.data.lokasiId),
            eq(lokasiGudang.gudangId, gudangId)
          )
        )
        .limit(1);

      if (!lok) {
        return NextResponse.json(
          { error: "Lokasi gudang tidak ditemukan pada gudang yang dipilih." },
          { status: 400 }
        );
      }
    }

    const now = new Date();
    const updated = await db.transaction(async (tx) => {
      await tx
        .insert(stokGudang)
        .values({
          gudangId,
          barangId,
          sisaStok: "0.00",
          stokMinimum:
            parsed.data.stokMinimum !== undefined
              ? parsed.data.stokMinimum
              : null,
          lokasiId:
            parsed.data.lokasiId !== undefined ? parsed.data.lokasiId : null,
          updatedAt: now,
        })
        .onConflictDoNothing();

      const updateFields: Partial<typeof stokGudang.$inferInsert> = {
        updatedAt: now,
      };
      if (parsed.data.lokasiId !== undefined) {
        updateFields.lokasiId = parsed.data.lokasiId;
      }
      if (parsed.data.stokMinimum !== undefined) {
        updateFields.stokMinimum = parsed.data.stokMinimum;
      }

      const [saved] = await tx
        .update(stokGudang)
        .set(updateFields)
        .where(
          and(
            eq(stokGudang.gudangId, gudangId),
            eq(stokGudang.barangId, barangId)
          )
        )
        .returning();

      return saved!;
    });

    return NextResponse.json({ item: updated }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
