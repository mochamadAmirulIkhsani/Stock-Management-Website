import { asc, count, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { pemasok } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { buildPemasokFilters } from "@/lib/counterparties";
import { pemasokCreateSchema } from "@/lib/counterparties-constants";
import { generateDocumentNumber } from "@/lib/document-numbering";
import { getPgErrorCode } from "@/lib/master-data";

export async function GET(req: Request) {
  try {
    await requirePermission("pemasok:view", req);
    const url = new URL(req.url);

    const rawPage = Number(url.searchParams.get("page") ?? "1");
    const rawPageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize > 0
        ? Math.min(rawPageSize, 100)
        : 20;

    const filterResult = buildPemasokFilters(url.searchParams);
    if (!filterResult.ok) {
      return NextResponse.json({ error: filterResult.error }, { status: 400 });
    }
    const { whereClause } = filterResult;
    const db = getDb();

    const [{ total }] = await db
      .select({ total: count(pemasok.id) })
      .from(pemasok)
      .where(whereClause);

    const items = await db
      .select()
      .from(pemasok)
      .where(whereClause)
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id))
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
    await requirePermission("pemasok:create", req);
    const body = await req.json().catch(() => null);
    const parsed = pemasokCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Data pemasok tidak valid.",
        },
        { status: 400 }
      );
    }

    const db = getDb();

    const created = await db.transaction(async (tx) => {
      let kodePemasok = parsed.data.kodePemasok;

      if (kodePemasok) {
        const [existing] = await tx
          .select({ id: pemasok.id })
          .from(pemasok)
          .where(eq(sql`lower(${pemasok.kodePemasok})`, kodePemasok.toLowerCase()))
          .limit(1);
        if (existing) {
          return null;
        }
      } else {
        // Generate sequential SUP code; skip any code already taken by a manual entry
        for (let attempt = 0; attempt < 20; attempt++) {
          const generated = await generateDocumentNumber(tx, "SUP");
          const [collision] = await tx
            .select({ id: pemasok.id })
            .from(pemasok)
            .where(
              eq(
                sql`lower(${pemasok.kodePemasok})`,
                generated.documentNumber.toLowerCase()
              )
            )
            .limit(1);
          if (!collision) {
            kodePemasok = generated.documentNumber;
            break;
          }
        }
        if (!kodePemasok) {
          throw new Error("Gagal menghasilkan kode pemasok unik.");
        }
      }

      const [row] = await tx
        .insert(pemasok)
        .values({
          kodePemasok,
          namaPemasok: parsed.data.namaPemasok,
          contactPerson: parsed.data.contactPerson ?? null,
          phone: parsed.data.phone ?? null,
          email: parsed.data.email ?? null,
          address: parsed.data.address ?? null,
          npwp: parsed.data.npwp ?? null,
          paymentTermsDays: parsed.data.paymentTermsDays ?? null,
          notes: parsed.data.notes ?? null,
          isArchived: false,
        })
        .returning();

      return row;
    });

    if (!created) {
      return NextResponse.json(
        { error: "Kode pemasok sudah digunakan." },
        { status: 409 }
      );
    }

    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (getPgErrorCode(err) === "23505") {
      return NextResponse.json(
        { error: "Kode pemasok sudah digunakan." },
        { status: 409 }
      );
    }
    throw err;
  }
}
