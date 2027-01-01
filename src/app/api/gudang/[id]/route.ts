import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import {
  checkGudangArchiveBlockers,
  GudangDomainError,
  gudangUpdateSchema,
  hasGudangMutasiStok,
  hasGudangPositiveStock,
  reassignDefaultGudangInTx,
} from "@/lib/gudang";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("gudang:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID gudang tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [row] = await db
      .select()
      .from(gudang)
      .where(eq(gudang.id, id))
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { error: "Gudang tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ item: row }, { status: 200 });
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
    const actor = await requirePermission("gudang:manage", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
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

    const parsed = gudangUpdateSchema.safeParse(body);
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
      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(gudang)
          .where(eq(gudang.id, id))
          .limit(1);

        if (!existing) {
          throw new GudangDomainError("Gudang tidak ditemukan.", 404);
        }

        if (parsed.data.isDefault === false && existing.isDefault) {
          throw new GudangDomainError(
            "Tidak dapat menonaktifkan status default secara langsung. Tetapkan gudang aktif lain sebagai default.",
            409
          );
        }

        const nextIsArchived = parsed.data.isArchived ?? existing.isArchived;
        if (parsed.data.isArchived === true && !existing.isArchived) {
          const blockers = await checkGudangArchiveBlockers(tx, existing);
          if (blockers.length > 0) {
            throw new GudangDomainError(blockers[0]!.message, 409);
          }
        }

        if (parsed.data.isDefault === true && nextIsArchived) {
          throw new GudangDomainError(
            "Gudang yang diarsipkan tidak dapat dijadikan gudang default.",
            409
          );
        }

        const updateFields: Partial<typeof gudang.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (parsed.data.kodeGudang !== undefined) {
          updateFields.kodeGudang = parsed.data.kodeGudang;
        }
        if (parsed.data.namaGudang !== undefined) {
          updateFields.namaGudang = parsed.data.namaGudang;
        }
        if (parsed.data.alamat !== undefined) {
          updateFields.alamat = parsed.data.alamat;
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
        if (parsed.data.isArchived !== undefined) {
          updateFields.isArchived = parsed.data.isArchived;
        }

        const [saved] = await tx
          .update(gudang)
          .set(updateFields)
          .where(eq(gudang.id, id))
          .returning();

        const result =
          parsed.data.isDefault === true
            ? await reassignDefaultGudangInTx(tx, id)
            : saved!;

        const action =
          parsed.data.isArchived === true && !existing.isArchived
            ? "GUDANG_ARCHIVE"
            : parsed.data.isArchived === false && existing.isArchived
              ? "GUDANG_RESTORE"
              : "GUDANG_UPDATE";

        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action,
            entityType: "GUDANG",
            entityId: result.id,
            ipAddress: extractClientIp(req),
            metadata: {
              kodeGudang: result.kodeGudang,
              namaGudang: result.namaGudang,
            },
            details:
              action === "GUDANG_ARCHIVE"
                ? `Arsipkan Gudang ${result.kodeGudang} — ${result.namaGudang}.`
                : action === "GUDANG_RESTORE"
                  ? `Pulihkan Gudang ${result.kodeGudang} — ${result.namaGudang}.`
                  : `Perbarui Gudang ${result.kodeGudang} — ${result.namaGudang}.`,
          },
          tx
        );

        return result;
      });

      return NextResponse.json({ item: updated }, { status: 200 });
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

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requirePermission("gudang:manage", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID gudang tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    try {
      const deleted = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(gudang)
          .where(eq(gudang.id, id))
          .limit(1);

        if (!existing) {
          throw new GudangDomainError("Gudang tidak ditemukan.", 404);
        }

        if (existing.isDefault) {
          throw new GudangDomainError(
            "Gudang default tidak dapat dihapus. Tetapkan gudang aktif lain sebagai default terlebih dahulu.",
            409
          );
        }

        if (await hasGudangMutasiStok(tx, id)) {
          throw new GudangDomainError(
            "Gudang tidak dapat dihapus permanen karena sudah memiliki riwayat Mutasi Stok. Arsipkan gudang jika sudah tidak digunakan dan Sisa Stok bernilai 0.",
            409
          );
        }

        if (await hasGudangPositiveStock(tx, id)) {
          throw new GudangDomainError(
            "Gudang tidak dapat dihapus karena masih memiliki Sisa Stok lebih dari 0.",
            409
          );
        }

        const [removed] = await tx
          .delete(gudang)
          .where(eq(gudang.id, id))
          .returning();

        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "GUDANG_DELETE",
            entityType: "GUDANG",
            entityId: removed!.id,
            ipAddress: extractClientIp(req),
            metadata: {
              kodeGudang: removed!.kodeGudang,
              namaGudang: removed!.namaGudang,
            },
            details: `Hapus Gudang ${removed!.kodeGudang} — ${removed!.namaGudang}.`,
          },
          tx
        );

        return removed!;
      });

      return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
    } catch (err) {
      if (err instanceof GudangDomainError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      if (getPgErrorCode(err) === "23503") {
        return NextResponse.json(
          {
            error:
              "Gudang tidak dapat dihapus karena masih direferensikan oleh Zona Gudang, Lokasi Gudang, atau data lain.",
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
