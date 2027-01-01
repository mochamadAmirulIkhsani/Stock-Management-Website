import { and, asc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, gudang, kategori, merek, satuan, stokGudang } from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatReportNumber,
  parseReportPagination,
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import { escapeIlike } from "@/lib/sql-utils";

export type SisaStokMode = "per_gudang" | "global";
export type SisaStokStatusLabel = "Aman" | "Menipis" | "Habis" | "Diarsipkan";

export interface SisaStokReportRow {
  barangId: number;
  gudangId: number | null;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  gudangLabel: string | null;
  sisaStok: string;
  stokMinimum: string;
  isArchived: boolean;
  status: SisaStokStatusLabel;
}

function parseMode(raw: string | null): SisaStokMode | null {
  const normalized = (raw ?? "per_gudang").trim().toLowerCase();
  if (normalized === "per_gudang" || normalized === "global") {
    return normalized;
  }
  return null;
}

function parseArsipFilter(raw: string | null): "aktif" | "diarsipkan" | "semua" | null {
  const normalized = (raw ?? "aktif").trim().toLowerCase();
  if (normalized === "aktif" || normalized === "diarsipkan" || normalized === "semua") {
    return normalized;
  }
  return null;
}

function parseStatusFilter(
  raw: string | null
): "semua" | "aman" | "menipis" | "habis" | "diarsipkan" | null {
  const normalized = (raw ?? "semua").trim().toLowerCase();
  if (
    normalized === "semua" ||
    normalized === "aman" ||
    normalized === "menipis" ||
    normalized === "habis" ||
    normalized === "diarsipkan"
  ) {
    return normalized;
  }
  return null;
}

function computeStatus(
  sisaStok: string,
  stokMinimum: string,
  isArchived: boolean
): SisaStokStatusLabel {
  if (isArchived) return "Diarsipkan";
  const sisa = Number(sisaStok);
  const min = Number(stokMinimum);
  if (sisa <= 0) return "Habis";
  if (sisa <= min) return "Menipis";
  return "Aman";
}

function getSisaStokColumns(mode: SisaStokMode): ReportColumnDef<SisaStokReportRow>[] {
  const cols: ReportColumnDef<SisaStokReportRow>[] = [
    {
      key: "kodeSku",
      header: "Kode SKU",
      pdfWidth: 80,
      exportValue: (r) => r.kodeSku,
    },
    {
      key: "namaBarang",
      header: "Nama Barang",
      pdfWidth: 145,
      exportValue: (r) => r.namaBarang,
    },
    {
      key: "kategoriName",
      header: "Kategori",
      pdfWidth: 75,
      exportValue: (r) => r.kategoriName ?? "-",
    },
    {
      key: "merekName",
      header: "Merek",
      pdfWidth: 70,
      exportValue: (r) => r.merekName ?? "-",
    },
    {
      key: "satuanName",
      header: "Satuan",
      pdfWidth: 50,
      exportValue: (r) => r.satuanName,
    },
  ];

  if (mode === "per_gudang") {
    cols.push({
      key: "gudangLabel",
      header: "Gudang",
      pdfWidth: 105,
      exportValue: (r) => r.gudangLabel ?? "-",
    });
  }

  cols.push(
    {
      key: "sisaStok",
      header: "Sisa Stok",
      pdfWidth: 65,
      align: "right",
      exportValue: (r) => toRawExportNumber(r.sisaStok),
      pdfValue: (r) => formatReportNumber(r.sisaStok),
    },
    {
      key: "stokMinimum",
      header: "Stok Minimum",
      pdfWidth: 65,
      align: "right",
      exportValue: (r) => toRawExportNumber(r.stokMinimum),
      pdfValue: (r) => formatReportNumber(r.stokMinimum),
    },
    {
      key: "status",
      header: "Status",
      pdfWidth: 60,
      exportValue: (r) => r.status,
    }
  );

  return cols;
}

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_inventaris:view");
    if (auth instanceof NextResponse) return auth;

    const url = new URL(req.url);
    const sp = url.searchParams;

    const mode = parseMode(sp.get("mode"));
    if (!mode) {
      return NextResponse.json(
        { error: "Parameter mode harus per_gudang atau global." },
        { status: 400 }
      );
    }

    const arsip = parseArsipFilter(sp.get("arsip"));
    if (!arsip) {
      return NextResponse.json(
        { error: "Parameter arsip harus aktif, diarsipkan, atau semua." },
        { status: 400 }
      );
    }

    const status = parseStatusFilter(sp.get("status"));
    if (!status) {
      return NextResponse.json(
        { error: "Parameter status tidak valid." },
        { status: 400 }
      );
    }

    const rawGudangId = sp.get("gudangId")?.trim() || "";
    const gudangId = rawGudangId ? parsePositiveIntId(rawGudangId) : null;
    if (rawGudangId && !gudangId) {
      return NextResponse.json({ error: "Parameter gudangId tidak valid." }, { status: 400 });
    }

    const rawKategoriId = sp.get("kategoriId")?.trim() || "";
    const kategoriId = rawKategoriId ? parsePositiveIntId(rawKategoriId) : null;
    if (rawKategoriId && !kategoriId) {
      return NextResponse.json({ error: "Parameter kategoriId tidak valid." }, { status: 400 });
    }

    const rawMerekId = sp.get("merekId")?.trim() || "";
    const merekId = rawMerekId ? parsePositiveIntId(rawMerekId) : null;
    if (rawMerekId && !merekId) {
      return NextResponse.json({ error: "Parameter merekId tidak valid." }, { status: 400 });
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const commonConditions: SQL[] = [];
    if (kategoriId) commonConditions.push(eq(barang.kategoriId, kategoriId));
    if (merekId) commonConditions.push(eq(barang.merekId, merekId));
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      commonConditions.push(
        or(ilike(barang.kodeSku, pattern), ilike(barang.namaBarang, pattern))!
      );
    }

    if (status === "diarsipkan") {
      commonConditions.push(eq(barang.isArchived, true));
    } else if (arsip === "aktif") {
      commonConditions.push(eq(barang.isArchived, false));
    } else if (arsip === "diarsipkan") {
      commonConditions.push(eq(barang.isArchived, true));
    }

    if (mode === "per_gudang") {
      const conditions: SQL[] = [...commonConditions];
      if (gudangId) {
        conditions.push(eq(stokGudang.gudangId, gudangId));
      } else if (arsip === "aktif") {
        conditions.push(eq(gudang.isArchived, false));
      }

      const effectiveMinExpr = sql`COALESCE(${stokGudang.stokMinimum}, ${barang.stokMinimum})`;
      if (status === "habis") {
        conditions.push(eq(barang.isArchived, false));
        conditions.push(sql`${stokGudang.sisaStok} <= 0`);
      } else if (status === "menipis") {
        conditions.push(eq(barang.isArchived, false));
        conditions.push(
          sql`${stokGudang.sisaStok} > 0 AND ${stokGudang.sisaStok} <= ${effectiveMinExpr}`
        );
      } else if (status === "aman") {
        conditions.push(eq(barang.isArchived, false));
        conditions.push(
          sql`${stokGudang.sisaStok} > 0 AND ${stokGudang.sisaStok} > ${effectiveMinExpr}`
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [agg] = await db
        .select({
          total: sql<number>`count(*)::int`,
          totalKuantitas: sql<string>`COALESCE(SUM(${stokGudang.sisaStok}), 0)::numeric(14,2)::text`,
          jumlahMenipis: sql<number>`COUNT(*) FILTER (WHERE NOT ${barang.isArchived} AND ${stokGudang.sisaStok} > 0 AND ${stokGudang.sisaStok} <= ${effectiveMinExpr})::int`,
          jumlahHabis: sql<number>`COUNT(*) FILTER (WHERE NOT ${barang.isArchived} AND ${stokGudang.sisaStok} <= 0)::int`,
        })
        .from(stokGudang)
        .innerJoin(gudang, eq(stokGudang.gudangId, gudang.id))
        .innerJoin(barang, eq(stokGudang.barangId, barang.id))
        .where(whereClause);

      const total = agg?.total ?? 0;

      const fetchRows = async (
        batchOffset: number,
        batchLimit: number
      ): Promise<SisaStokReportRow[]> => {
        const raw = await db
          .select({
            barangId: barang.id,
            gudangId: gudang.id,
            kodeSku: barang.kodeSku,
            namaBarang: barang.namaBarang,
            kategoriName: kategori.name,
            merekName: merek.name,
            satuanName: satuan.name,
            kodeGudang: gudang.kodeGudang,
            namaGudang: gudang.namaGudang,
            sisaStok: stokGudang.sisaStok,
            stokMinimum: sql<string>`COALESCE(${stokGudang.stokMinimum}, ${barang.stokMinimum})::text`,
            isArchived: barang.isArchived,
          })
          .from(stokGudang)
          .innerJoin(gudang, eq(stokGudang.gudangId, gudang.id))
          .innerJoin(barang, eq(stokGudang.barangId, barang.id))
          .innerJoin(satuan, eq(barang.satuanId, satuan.id))
          .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
          .leftJoin(merek, eq(barang.merekId, merek.id))
          .where(whereClause)
          .orderBy(asc(gudang.namaGudang), asc(barang.namaBarang), asc(stokGudang.id))
          .limit(batchLimit)
          .offset(batchOffset);

        return raw.map((r) => ({
          barangId: r.barangId,
          gudangId: r.gudangId,
          kodeSku: r.kodeSku,
          namaBarang: r.namaBarang,
          kategoriName: r.kategoriName,
          merekName: r.merekName,
          satuanName: r.satuanName,
          gudangLabel: `${r.kodeGudang} — ${r.namaGudang}`,
          sisaStok: r.sisaStok,
          stokMinimum: r.stokMinimum,
          isArchived: r.isArchived,
          status: computeStatus(r.sisaStok, r.stokMinimum, r.isArchived),
        }));
      };

      if (auth.format) {
        return buildUniformReportExport({
          format: auth.format,
          filenameBase: "laporan-sisa-stok-per-gudang",
          sheetName: "Sisa Stok Per Gudang",
          title: "Laporan Sisa Stok (Per Gudang)",
          landscape: true,
          includeValuation: auth.includeValuation,
          columns: getSisaStokColumns("per_gudang"),
          totalCount: total,
          fetchBatch: fetchRows,
        });
      }

      const items = await fetchRows(offset, pageSize);
      return NextResponse.json({
        mode,
        items,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
        summary: {
          totalBaris: total,
          totalKuantitas: agg?.totalKuantitas ?? "0.00",
          jumlahMenipis: agg?.jumlahMenipis ?? 0,
          jumlahHabis: agg?.jumlahHabis ?? 0,
        },
        meta: {
          canExport: auth.canExport,
          includeValuation: auth.includeValuation,
        },
      });
    }

    // Ringkasan Global mode (per Barang)
    const conditions: SQL[] = [...commonConditions];
    if (status === "habis") {
      conditions.push(eq(barang.isArchived, false));
      conditions.push(sql`${barang.sisaStok} <= 0`);
    } else if (status === "menipis") {
      conditions.push(eq(barang.isArchived, false));
      conditions.push(
        sql`${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum}`
      );
    } else if (status === "aman") {
      conditions.push(eq(barang.isArchived, false));
      conditions.push(
        sql`${barang.sisaStok} > 0 AND ${barang.sisaStok} > ${barang.stokMinimum}`
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [agg] = await db
      .select({
        total: sql<number>`count(*)::int`,
        totalKuantitas: sql<string>`COALESCE(SUM(${barang.sisaStok}), 0)::numeric(14,2)::text`,
        jumlahMenipis: sql<number>`COUNT(*) FILTER (WHERE NOT ${barang.isArchived} AND ${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum})::int`,
        jumlahHabis: sql<number>`COUNT(*) FILTER (WHERE NOT ${barang.isArchived} AND ${barang.sisaStok} <= 0)::int`,
      })
      .from(barang)
      .where(whereClause);

    const total = agg?.total ?? 0;

    const fetchRows = async (
      batchOffset: number,
      batchLimit: number
    ): Promise<SisaStokReportRow[]> => {
      const raw = await db
        .select({
          barangId: barang.id,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          kategoriName: kategori.name,
          merekName: merek.name,
          satuanName: satuan.name,
          sisaStok: barang.sisaStok,
          stokMinimum: barang.stokMinimum,
          isArchived: barang.isArchived,
        })
        .from(barang)
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
        .leftJoin(merek, eq(barang.merekId, merek.id))
        .where(whereClause)
        .orderBy(asc(barang.namaBarang), asc(barang.id))
        .limit(batchLimit)
        .offset(batchOffset);

      return raw.map((r) => ({
        barangId: r.barangId,
        gudangId: null,
        kodeSku: r.kodeSku,
        namaBarang: r.namaBarang,
        kategoriName: r.kategoriName,
        merekName: r.merekName,
        satuanName: r.satuanName,
        gudangLabel: null,
        sisaStok: r.sisaStok,
        stokMinimum: r.stokMinimum,
        isArchived: r.isArchived,
        status: computeStatus(r.sisaStok, r.stokMinimum, r.isArchived),
      }));
    };

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-sisa-stok-global",
        sheetName: "Sisa Stok Global",
        title: "Laporan Sisa Stok (Ringkasan Global)",
        landscape: false,
        includeValuation: auth.includeValuation,
        columns: getSisaStokColumns("global"),
        totalCount: total,
        fetchBatch: fetchRows,
      });
    }

    const items = await fetchRows(offset, pageSize);
    return NextResponse.json({
      mode,
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      summary: {
        totalBaris: total,
        totalKuantitas: agg?.totalKuantitas ?? "0.00",
        jumlahMenipis: agg?.jumlahMenipis ?? 0,
        jumlahHabis: agg?.jumlahHabis ?? 0,
      },
      meta: {
        canExport: auth.canExport,
        includeValuation: auth.includeValuation,
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
