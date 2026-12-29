import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { zonaGudang } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { zonaUpdateSchema } from "@/lib/gudang";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; zonaId: string }> }
) {
  try {
    await requirePermission("lokasi_gudang:manage", req);
    const { id: rawId, zonaId: rawZonaId } = await context.params;
    const gudangId = parsePositiveIntId(rawId);
    const zonaId = parsePositiveIntId(rawZonaId);
    if (!gudangId || !zonaId) {
      return NextResponse.json(
        { error: "ID gudang atau zona tidak valid." },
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

    const parsed = zonaUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Data zona gudang tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const updateFields: Partial<typeof zonaGudang.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.kodeZona !== undefined) {
      updateFields.kodeZona = parsed.data.kodeZona;
    }
    if (parsed.data.namaZona !== undefined) {
      updateFields.namaZona = parsed.data.namaZona;
    }
    if (parsed.data.kapasitasMaksUnit !== undefined) {
      updateFields.kapasitasMaksUnit = parsed.data.kapasitasMaksUnit;
    }
    if (parsed.data.kapasitasMaksSlot !== undefined) {
      updateFields.kapasitasMaksSlot = parsed.data.kapasitasMaksSlot;
    }
    if (parsed.data.notes !== undefined) {
      updateFields.notes = parsed.data.notes;
    }

    try {
      const [updated] = await db
        .update(zonaGudang)
        .set(updateFields)
        .where(
          and(eq(zonaGudang.id, zonaId), eq(zonaGudang.gudangId, gudangId))
        )
        .returning();

      if (!updated) {
        return NextResponse.json(
          { error: "Zona gudang tidak ditemukan pada gudang ini." },
          { status: 404 }
        );
      }

      return NextResponse.json({ item: updated }, { status: 200 });
    } catch (err) {
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: "Kode zona sudah digunakan pada gudang ini." },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; zonaId: string }> }
) {
  try {
    await requirePermission("lokasi_gudang:manage", req);
    const { id: rawId, zonaId: rawZonaId } = await context.params;
    const gudangId = parsePositiveIntId(rawId);
    const zonaId = parsePositiveIntId(rawZonaId);
    if (!gudangId || !zonaId) {
      return NextResponse.json(
        { error: "ID gudang atau zona tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    try {
      const [deleted] = await db
        .delete(zonaGudang)
        .where(
          and(eq(zonaGudang.id, zonaId), eq(zonaGudang.gudangId, gudangId))
        )
        .returning();

      if (!deleted) {
        return NextResponse.json(
          { error: "Zona gudang tidak ditemukan pada gudang ini." },
          { status: 404 }
        );
      }

      return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
    } catch (err) {
      if (getPgErrorCode(err) === "23503") {
        return NextResponse.json(
          {
            error:
              "Zona gudang tidak dapat dihapus karena masih direferensikan oleh data lain.",
          },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
