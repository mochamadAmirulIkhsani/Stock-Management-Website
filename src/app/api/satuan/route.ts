import { asc, count, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, satuan } from "@/db/schema";
import { authErrorResponse, requireAuth, requireRole } from "@/lib/auth";
import { getPgErrorCode, masterNameSchema } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const db = getDb();
    const rows = await db
      .select({
        id: satuan.id,
        name: satuan.name,
        createdAt: satuan.createdAt,
        barangCount: count(barang.id),
      })
      .from(satuan)
      .leftJoin(barang, eq(barang.satuanId, satuan.id))
      .groupBy(satuan.id)
      .orderBy(asc(satuan.name));

    return NextResponse.json({ items: rows }, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    await requireRole(["ADMIN"], req);
    const body = await req.json().catch(() => null);
    const parsed = masterNameSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Data satuan tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: satuan.id })
      .from(satuan)
      .where(eq(sql`lower(${satuan.name})`, parsed.data.name.toLowerCase()))
      .limit(1);

    if (existing) {
      return NextResponse.json({ error: "Nama satuan sudah digunakan." }, { status: 409 });
    }

    const [created] = await db
      .insert(satuan)
      .values({ name: parsed.data.name })
      .returning();

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      return NextResponse.json({ error: "Nama satuan sudah digunakan." }, { status: 409 });
    }
    throw err;
  }
}
