import { asc, count, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { pelanggan } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { buildPelangganFilters } from "@/lib/counterparties";
import { pelangganCreateSchema } from "@/lib/counterparties-constants";
import { generateDocumentNumber } from "@/lib/document-numbering";
import { getPgErrorCode } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("pelanggan:view", req);
    const url = new URL(req.url);

    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0
        ? Math.min(rawPageSize, 100)
        : 20;

    const filterResult = buildPelangganFilters(url.searchParams);
    if (!filterResult.ok) {
      return NextResponse.json({ error: filterResult.error }, { status: 400 });
    }
    const { whereClause } = filterResult;
    const db = getDb();

    const [{ total }] = await db
      .select({ total: count(pelanggan.id) })
      .from(pelanggan)
      .where(whereClause);

    const items = await db
      .select()
      .from(pelanggan)
      .where(whereClause)
      .orderBy(asc(pelanggan.namaPelanggan), asc(pelanggan.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return NextResponse.json(
      { items, total, page, pageSize, totalPages },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    await requirePermission("pelanggan:create", req);
    const body = await req.json().catch(() => null);
    const parsed = pelangganCreateSchema.safeParse(body);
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

    const created = await db.transaction(async (tx) => {
      let kodePelanggan = parsed.data.kodePelanggan;

      if (kodePelanggan) {
        const [existing] = await tx
          .select({ id: pelanggan.id })
          .from(pelanggan)
          .where(
            eq(sql`lower(${pelanggan.kodePelanggan})`, kodePelanggan.toLowerCase())
          )
          .limit(1);
        if (existing) {
          return null;
        }
      } else {
        // Generate sequential CUS code; skip any code already taken by a manual entry
        for (let attempt = 0; attempt < 20; attempt++) {
          const generated = await generateDocumentNumber(tx, "CUS");
          const [collision] = await tx
            .select({ id: pelanggan.id })
            .from(pelanggan)
            .where(
              eq(
                sql`lower(${pelanggan.kodePelanggan})`,
                generated.documentNumber.toLowerCase()
              )
            )
            .limit(1);
          if (!collision) {
            kodePelanggan = generated.documentNumber;
            break;
          }
        }
        if (!kodePelanggan) {
          throw new Error("Gagal menghasilkan kode pelanggan unik.");
        }
      }

      const [row] = await tx
        .insert(pelanggan)
        .values({
          kodePelanggan,
          namaPelanggan: parsed.data.namaPelanggan,
          tipePelanggan: parsed.data.tipePelanggan ?? null,
          contactPerson: parsed.data.contactPerson ?? null,
          phone: parsed.data.phone ?? null,
          email: parsed.data.email ?? null,
          address: parsed.data.address ?? null,
          npwp: parsed.data.npwp ?? null,
          notes: parsed.data.notes ?? null,
          isArchived: false,
        })
        .returning();

      return row;
    });

    if (!created) {
      return NextResponse.json(
        { error: "Kode pelanggan sudah digunakan." },
        { status: 409 }
      );
    }

    return NextResponse.json({ item: created }, { status: 201 });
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
