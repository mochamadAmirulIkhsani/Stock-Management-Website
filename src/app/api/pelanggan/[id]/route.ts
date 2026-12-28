import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { pelanggan } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { hasPelangganReferences } from "@/lib/counterparties";
import { pelangganUpdateSchema } from "@/lib/counterparties-constants";
import { getPgErrorCode, parsePositiveIntId } from "@/lib/master-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("pelanggan:view", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID pelanggan tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [item] = await db
      .select()
      .from(pelanggan)
      .where(eq(pelanggan.id, id))
      .limit(1);

    if (!item) {
      return NextResponse.json(
        { error: "Pelanggan tidak ditemukan." },
        { status: 404 }
      );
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
    await requirePermission("pelanggan:edit", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID pelanggan tidak valid." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = pelangganUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Data pelanggan tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: pelanggan.id })
      .from(pelanggan)
      .where(eq(pelanggan.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json(
        { error: "Pelanggan tidak ditemukan." },
        { status: 404 }
      );
    }

    if (parsed.data.kodePelanggan !== undefined) {
      const [dup] = await db
        .select({ id: pelanggan.id })
        .from(pelanggan)
        .where(
          and(
            eq(
              sql`lower(${pelanggan.kodePelanggan})`,
              parsed.data.kodePelanggan.toLowerCase()
            ),
            ne(pelanggan.id, id)
          )
        )
        .limit(1);
      if (dup) {
        return NextResponse.json(
          { error: "Kode pelanggan sudah digunakan." },
          { status: 409 }
        );
      }
    }

    const updateValues: Partial<typeof pelanggan.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.kodePelanggan !== undefined) {
      updateValues.kodePelanggan = parsed.data.kodePelanggan;
    }
    if (parsed.data.namaPelanggan !== undefined) {
      updateValues.namaPelanggan = parsed.data.namaPelanggan;
    }
    if (parsed.data.tipePelanggan !== undefined) {
      updateValues.tipePelanggan = parsed.data.tipePelanggan;
    }
    if (parsed.data.contactPerson !== undefined) {
      updateValues.contactPerson = parsed.data.contactPerson;
    }
    if (parsed.data.phone !== undefined) {
      updateValues.phone = parsed.data.phone;
    }
    if (parsed.data.email !== undefined) {
      updateValues.email = parsed.data.email;
    }
    if (parsed.data.address !== undefined) {
      updateValues.address = parsed.data.address;
    }
    if (parsed.data.npwp !== undefined) {
      updateValues.npwp = parsed.data.npwp;
    }
    if (parsed.data.notes !== undefined) {
      updateValues.notes = parsed.data.notes;
    }
    if (parsed.data.isArchived !== undefined) {
      updateValues.isArchived = parsed.data.isArchived;
    }

    const [updated] = await db
      .update(pelanggan)
      .set(updateValues)
      .where(eq(pelanggan.id, id))
      .returning();

    return NextResponse.json({ item: updated }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      return NextResponse.json(
        { error: "Kode pelanggan sudah digunakan." },
        { status: 409 }
      );
    }
    throw err;
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("pelanggan:delete", req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "ID pelanggan tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: pelanggan.id })
      .from(pelanggan)
      .where(eq(pelanggan.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json(
        { error: "Pelanggan tidak ditemukan." },
        { status: 404 }
      );
    }

    const referenced = await hasPelangganReferences(db, id);
    if (referenced) {
      return NextResponse.json(
        {
          error:
            "Pelanggan yang sudah direferensikan oleh dokumen operasional tidak dapat dihapus permanen. Gunakan arsip sebagai gantinya.",
        },
        { status: 409 }
      );
    }

    const [deleted] = await db
      .delete(pelanggan)
      .where(eq(pelanggan.id, id))
      .returning();

    return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23503") {
      return NextResponse.json(
        {
          error:
            "Pelanggan yang sudah direferensikan oleh dokumen operasional tidak dapat dihapus permanen. Gunakan arsip sebagai gantinya.",
        },
        { status: 409 }
      );
    }
    throw err;
  }
}
