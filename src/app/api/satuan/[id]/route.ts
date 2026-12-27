import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, satuan } from "@/db/schema";
import { authErrorResponse, requireRole } from "@/lib/auth";
import { getPgErrorCode, masterNameSchema, parsePositiveIntId } from "@/lib/master-data";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["ADMIN"], req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json({ error: "ID satuan tidak valid." }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const parsed = masterNameSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data satuan tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [dup] = await db
      .select({ id: satuan.id })
      .from(satuan)
      .where(
        and(
          eq(sql`lower(${satuan.name})`, parsed.data.name.toLowerCase()),
          ne(satuan.id, id)
        )
      )
      .limit(1);

    if (dup) {
      return NextResponse.json({ error: "Nama satuan sudah digunakan." }, { status: 409 });
    }

    const [updated] = await db
      .update(satuan)
      .set({ name: parsed.data.name })
      .where(eq(satuan.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Satuan tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({ item: updated }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      return NextResponse.json({ error: "Nama satuan sudah digunakan." }, { status: 409 });
    }
    throw err;
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole(["ADMIN"], req);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    if (!id) {
      return NextResponse.json({ error: "ID satuan tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [inUse] = await db
      .select({ id: barang.id })
      .from(barang)
      .where(eq(barang.satuanId, id))
      .limit(1);

    if (inUse) {
      return NextResponse.json(
        { error: "Satuan tidak dapat dihapus karena masih digunakan oleh barang." },
        { status: 409 }
      );
    }

    const [deleted] = await db
      .delete(satuan)
      .where(eq(satuan.id, id))
      .returning();

    if (!deleted) {
      return NextResponse.json({ error: "Satuan tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23503") {
      return NextResponse.json(
        { error: "Satuan tidak dapat dihapus karena masih digunakan oleh barang." },
        { status: 409 }
      );
    }
    throw err;
  }
}
