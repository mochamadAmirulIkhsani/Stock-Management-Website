import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang, zonaGudang } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import {
  authErrorResponse,
  requireAnyPermission,
  requirePermission,
} from "@/lib/auth";
import { zonaCreateSchema } from "@/lib/gudang";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAnyPermission(
      [
        "gudang:view",
        "lokasi_gudang:manage",
        "stok_opname:view",
        "stok_opname:create",
      ],
      req
    );
    const { id: rawId } = await context.params;
    const gudangId = parsePositiveIntId(rawId);
    if (!gudangId) {
      return NextResponse.json(
        { error: "ID gudang tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existingGudang] = await db
      .select({ id: gudang.id })
      .from(gudang)
      .where(eq(gudang.id, gudangId))
      .limit(1);

    if (!existingGudang) {
      return NextResponse.json(
        { error: "Gudang tidak ditemukan." },
        { status: 404 }
      );
    }

    const items = await db
      .select()
      .from(zonaGudang)
      .where(eq(zonaGudang.gudangId, gudangId))
      .orderBy(asc(zonaGudang.kodeZona), asc(zonaGudang.id));

    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("lokasi_gudang:manage", req);
    const { id: rawId } = await context.params;
    const gudangId = parsePositiveIntId(rawId);
    if (!gudangId) {
      return NextResponse.json(
        { error: "ID gudang tidak valid." },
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

    const parsed = zonaCreateSchema.safeParse(body);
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
    const [existingGudang] = await db
      .select({ id: gudang.id })
      .from(gudang)
      .where(eq(gudang.id, gudangId))
      .limit(1);

    if (!existingGudang) {
      return NextResponse.json(
        { error: "Gudang tidak ditemukan." },
        { status: 404 }
      );
    }

    try {
      const [created] = await db
        .insert(zonaGudang)
        .values({
          gudangId,
          kodeZona: parsed.data.kodeZona,
          namaZona: parsed.data.namaZona,
          kapasitasMaksUnit: parsed.data.kapasitasMaksUnit ?? null,
          kapasitasMaksSlot: parsed.data.kapasitasMaksSlot ?? null,
          notes: parsed.data.notes ?? null,
        })
        .returning();

      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "ZONA_GUDANG_CREATE",
        entityType: "ZONA_GUDANG",
        entityId: created.id,
        ipAddress: extractClientIp(req),
        metadata: { gudangId, kodeZona: created.kodeZona, namaZona: created.namaZona },
        details: `Tambah Zona Gudang ${created.kodeZona} — ${created.namaZona}.`,
      });

      return NextResponse.json({ item: created }, { status: 201 });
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
