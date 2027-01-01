import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { lokasiGudang, zonaGudang } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { lokasiUpdateSchema } from "@/lib/gudang";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; lokasiId: string }> }
) {
  try {
    const actor = await requirePermission("lokasi_gudang:manage", req);
    const { id: rawId, lokasiId: rawLokasiId } = await context.params;
    const gudangId = parsePositiveIntId(rawId);
    const lokasiId = parsePositiveIntId(rawLokasiId);
    if (!gudangId || !lokasiId) {
      return NextResponse.json(
        { error: "ID gudang atau lokasi tidak valid." },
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

    const parsed = lokasiUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Data lokasi gudang tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();
    if (parsed.data.zonaId !== undefined && parsed.data.zonaId !== null) {
      const [zona] = await db
        .select({ id: zonaGudang.id })
        .from(zonaGudang)
        .where(
          and(
            eq(zonaGudang.id, parsed.data.zonaId),
            eq(zonaGudang.gudangId, gudangId)
          )
        )
        .limit(1);

      if (!zona) {
        return NextResponse.json(
          { error: "Zona gudang tidak ditemukan pada gudang yang dipilih." },
          { status: 400 }
        );
      }
    }

    const updateFields: Partial<typeof lokasiGudang.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.zonaId !== undefined) {
      updateFields.zonaId = parsed.data.zonaId;
    }
    if (parsed.data.kodeLokasi !== undefined) {
      updateFields.kodeLokasi = parsed.data.kodeLokasi;
    }
    if (parsed.data.namaLokasi !== undefined) {
      updateFields.namaLokasi = parsed.data.namaLokasi;
    }
    if (parsed.data.kapasitasMaksUnit !== undefined) {
      updateFields.kapasitasMaksUnit = parsed.data.kapasitasMaksUnit;
    }
    if (parsed.data.notes !== undefined) {
      updateFields.notes = parsed.data.notes;
    }

    try {
      const [updated] = await db
        .update(lokasiGudang)
        .set(updateFields)
        .where(
          and(
            eq(lokasiGudang.id, lokasiId),
            eq(lokasiGudang.gudangId, gudangId)
          )
        )
        .returning();

      if (!updated) {
        return NextResponse.json(
          { error: "Lokasi gudang tidak ditemukan pada gudang ini." },
          { status: 404 }
        );
      }

      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "LOKASI_GUDANG_UPDATE",
        entityType: "LOKASI_GUDANG",
        entityId: updated.id,
        ipAddress: extractClientIp(req),
        metadata: {
          gudangId,
          kodeLokasi: updated.kodeLokasi,
          namaLokasi: updated.namaLokasi,
        },
        details: `Perbarui Lokasi Gudang ${updated.kodeLokasi} — ${updated.namaLokasi}.`,
      });

      return NextResponse.json({ item: updated }, { status: 200 });
    } catch (err) {
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: "Kode lokasi sudah digunakan pada gudang ini." },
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
  context: { params: Promise<{ id: string; lokasiId: string }> }
) {
  try {
    const actor = await requirePermission("lokasi_gudang:manage", req);
    const { id: rawId, lokasiId: rawLokasiId } = await context.params;
    const gudangId = parsePositiveIntId(rawId);
    const lokasiId = parsePositiveIntId(rawLokasiId);
    if (!gudangId || !lokasiId) {
      return NextResponse.json(
        { error: "ID gudang atau lokasi tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    try {
      const [deleted] = await db
        .delete(lokasiGudang)
        .where(
          and(
            eq(lokasiGudang.id, lokasiId),
            eq(lokasiGudang.gudangId, gudangId)
          )
        )
        .returning();

      if (!deleted) {
        return NextResponse.json(
          { error: "Lokasi gudang tidak ditemukan pada gudang ini." },
          { status: 404 }
        );
      }

      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "LOKASI_GUDANG_DELETE",
        entityType: "LOKASI_GUDANG",
        entityId: deleted.id,
        ipAddress: extractClientIp(req),
        metadata: {
          gudangId,
          kodeLokasi: deleted.kodeLokasi,
          namaLokasi: deleted.namaLokasi,
        },
        details: `Hapus Lokasi Gudang ${deleted.kodeLokasi} — ${deleted.namaLokasi}.`,
      });

      return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
    } catch (err) {
      if (getPgErrorCode(err) === "23503") {
        return NextResponse.json(
          {
            error:
              "Lokasi gudang tidak dapat dihapus karena masih direferensikan oleh data lain.",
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
