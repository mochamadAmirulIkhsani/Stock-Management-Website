import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  GudangDomainError,
  gudangCreateSchema,
  listGudangWithCapacity,
  reassignDefaultGudangInTx,
} from "@/lib/gudang";
import { getPgErrorCode } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("gudang:view", req);

    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? "";
    const archivedParam = (
      url.searchParams.get("archived") ?? "false"
    ).toLowerCase();
    if (
      archivedParam !== "false" &&
      archivedParam !== "true" &&
      archivedParam !== "all"
    ) {
      return NextResponse.json(
        { error: "Filter arsip tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const { items, settings } = await listGudangWithCapacity(db, {
      q,
      archived: archivedParam,
    });

    return NextResponse.json({ items, settings }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requirePermission("gudang:manage", req);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format data JSON tidak valid." },
        { status: 400 }
      );
    }

    const parsed = gudangCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Data gudang tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();
    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(gudang)
          .values({
            kodeGudang: parsed.data.kodeGudang,
            namaGudang: parsed.data.namaGudang,
            alamat: parsed.data.alamat ?? null,
            kapasitasMaksUnit: parsed.data.kapasitasMaksUnit ?? null,
            kapasitasMaksSlot: parsed.data.kapasitasMaksSlot ?? null,
            notes: parsed.data.notes ?? null,
            isDefault: false,
            isArchived: false,
          })
          .returning();

        const result = parsed.data.isDefault
          ? await reassignDefaultGudangInTx(tx, inserted!.id)
          : inserted!;

        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "GUDANG_CREATE",
            entityType: "GUDANG",
            entityId: result.id,
            ipAddress: extractClientIp(req),
            metadata: {
              kodeGudang: result.kodeGudang,
              namaGudang: result.namaGudang,
            },
            details: `Tambah Gudang ${result.kodeGudang} — ${result.namaGudang}.`,
          },
          tx
        );

        return result;
      });

      return NextResponse.json({ item: created }, { status: 201 });
    } catch (err) {
      if (err instanceof GudangDomainError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: "Kode gudang sudah digunakan." },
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
