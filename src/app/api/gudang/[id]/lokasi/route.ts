import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang, lokasiGudang, zonaGudang } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import {
  authErrorResponse,
  requireAnyPermission,
  requirePermission,
} from "@/lib/auth";
import { lokasiCreateSchema } from "@/lib/gudang";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAnyPermission(["gudang:view", "lokasi_gudang:manage", "stok:view"], req);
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

    const rows = await db
      .select({
        id: lokasiGudang.id,
        gudangId: lokasiGudang.gudangId,
        zonaId: lokasiGudang.zonaId,
        kodeZona: zonaGudang.kodeZona,
        namaZona: zonaGudang.namaZona,
        kodeLokasi: lokasiGudang.kodeLokasi,
        namaLokasi: lokasiGudang.namaLokasi,
        kapasitasMaksUnit: lokasiGudang.kapasitasMaksUnit,
        notes: lokasiGudang.notes,
        createdAt: lokasiGudang.createdAt,
        updatedAt: lokasiGudang.updatedAt,
      })
      .from(lokasiGudang)
      .leftJoin(zonaGudang, eq(lokasiGudang.zonaId, zonaGudang.id))
      .where(eq(lokasiGudang.gudangId, gudangId))
      .orderBy(asc(lokasiGudang.kodeLokasi), asc(lokasiGudang.id));

    return NextResponse.json({ items: rows }, { status: 200 });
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

    const parsed = lokasiCreateSchema.safeParse(body);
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

    if (parsed.data.zonaId !== null) {
      const [zona] = await db
        .select({ id: zonaGudang.id, gudangId: zonaGudang.gudangId })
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

    try {
      const [created] = await db
        .insert(lokasiGudang)
        .values({
          gudangId,
          zonaId: parsed.data.zonaId,
          kodeLokasi: parsed.data.kodeLokasi,
          namaLokasi: parsed.data.namaLokasi,
          kapasitasMaksUnit: parsed.data.kapasitasMaksUnit ?? null,
          notes: parsed.data.notes ?? null,
        })
        .returning();

      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "LOKASI_GUDANG_CREATE",
        entityType: "LOKASI_GUDANG",
        entityId: created.id,
        ipAddress: extractClientIp(req),
        metadata: {
          gudangId,
          kodeLokasi: created.kodeLokasi,
          namaLokasi: created.namaLokasi,
        },
        details: `Tambah Lokasi Gudang ${created.kodeLokasi} — ${created.namaLokasi}.`,
      });

      return NextResponse.json({ item: created }, { status: 201 });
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
