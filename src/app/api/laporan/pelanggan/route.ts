import { and, asc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barangKeluar, barangKeluarItems, pelanggan } from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatIndonesianDate,
  formatReportIdr,
  formatReportNumber,
  parseReportPagination,
  parseWibDateRange,
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import { escapeIlike } from "@/lib/sql-utils";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";

export interface PelangganReportRow {
  pelangganId: number;
  kodePelanggan: string;
  namaPelanggan: string;
  isArchived: boolean;
  jumlahDokumenOut: number;
  totalKuantitasKeluar: string;
  estimasiNilaiPenjualanIdr: string;
  tanggalPengirimanTerakhir: string | null;
}

function parseArsipFilter(
  raw: string | null
): "aktif" | "diarsipkan" | "semua" | null {
  const normalized = (raw ?? "aktif").trim().toLowerCase();
  if (
    normalized === "aktif" ||
    normalized === "diarsipkan" ||
    normalized === "semua"
  ) {
    return normalized;
  }
  return null;
}

const PELANGGAN_COLUMNS: readonly ReportColumnDef<PelangganReportRow>[] = [
  {
    key: "kodePelanggan",
    header: "Kode Pelanggan",
    pdfWidth: 80,
    exportValue: (r) => r.kodePelanggan,
  },
  {
    key: "namaPelanggan",
    header: "Nama Pelanggan",
    pdfWidth: 150,
    exportValue: (r) => r.namaPelanggan,
  },
  {
    key: "status",
    header: "Status",
    pdfWidth: 62,
    exportValue: (r) => (r.isArchived ? "Diarsipkan" : "Aktif"),
  },
  {
    key: "jumlahDokumenOut",
    header: "Jumlah Pengiriman (OUT)",
    pdfWidth: 85,
    align: "right",
    exportValue: (r) => r.jumlahDokumenOut,
  },
  {
    key: "totalKuantitasKeluar",
    header: "Total Kuantitas Keluar",
    pdfWidth: 85,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.totalKuantitasKeluar),
    pdfValue: (r) => formatReportNumber(r.totalKuantitasKeluar),
  },
  {
    key: "estimasiNilaiPenjualanIdr",
    header: "Estimasi Penjualan (IDR)",
    pdfWidth: 105,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.estimasiNilaiPenjualanIdr),
    pdfValue: (r) => formatReportIdr(r.estimasiNilaiPenjualanIdr),
  },
  {
    key: "tanggalPengirimanTerakhir",
    header: "Pengiriman Terakhir",
    pdfWidth: 88,
    exportValue: (r) =>
      r.tanggalPengirimanTerakhir
        ? formatIndonesianDate(new Date(r.tanggalPengirimanTerakhir))
        : "-",
  },
];

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_penjualan:view");
    if (auth instanceof NextResponse) return auth;

    const url = new URL(req.url);
    const sp = url.searchParams;

    const range = parseWibDateRange(sp, { defaultDaysAgo: 30 });
    if (!range.ok) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }

    const arsip = parseArsipFilter(sp.get("arsip"));
    if (!arsip) {
      return NextResponse.json(
        { error: "Parameter arsip harus aktif, diarsipkan, atau semua." },
        { status: 400 }
      );
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const custConditions: SQL[] = [];
    if (arsip === "aktif") custConditions.push(eq(pelanggan.isArchived, false));
    if (arsip === "diarsipkan") {
      custConditions.push(eq(pelanggan.isArchived, true));
    }
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      custConditions.push(
        or(
          ilike(pelanggan.kodePelanggan, pattern),
          ilike(pelanggan.namaPelanggan, pattern)
        )!
      );
    }

    const customers = await db
      .select({
        id: pelanggan.id,
        kodePelanggan: pelanggan.kodePelanggan,
        namaPelanggan: pelanggan.namaPelanggan,
        isArchived: pelanggan.isArchived,
      })
      .from(pelanggan)
      .where(custConditions.length > 0 ? and(...custConditions) : undefined)
      .orderBy(asc(pelanggan.namaPelanggan), asc(pelanggan.id));

    const custIds = customers.map((c) => c.id);

    const metricsByCust = new Map<
      number,
      {
        docCount: number;
        totalQty: string;
        salesIdr: string;
        lastDeliveryAt: string | null;
      }
    >();

    if (custIds.length > 0) {
      const outAgg = await db
        .select({
          pelangganId: barangKeluar.pelangganId,
          docCount: sql<number>`COUNT(DISTINCT ${barangKeluar.id})::int`,
          totalQty: sql<string>`COALESCE(SUM(${barangKeluarItems.quantity}), 0)::numeric(14,2)::text`,
          salesIdr: sql<string>`COALESCE(SUM(COALESCE(${barangKeluarItems.subtotalJual}, 0)), 0)::numeric(18,2)::text`,
          lastDeliveryAt: sql<Date | null>`MAX(${barangKeluar.issuedAt})`,
        })
        .from(barangKeluar)
        .innerJoin(
          barangKeluarItems,
          eq(barangKeluarItems.barangKeluarId, barangKeluar.id)
        )
        .where(
          and(
            inArray(barangKeluar.pelangganId, custIds),
            eq(barangKeluar.status, "TERPOSTING"),
            gte(barangKeluar.issuedAt, range.startAt),
            lte(barangKeluar.issuedAt, range.endAt)
          )
        )
        .groupBy(barangKeluar.pelangganId);

      for (const r of outAgg) {
        if (r.pelangganId === null) continue;
        const lastDt = r.lastDeliveryAt
          ? r.lastDeliveryAt instanceof Date
            ? r.lastDeliveryAt.toISOString()
            : new Date(r.lastDeliveryAt).toISOString()
          : null;
        metricsByCust.set(r.pelangganId, {
          docCount: r.docCount,
          totalQty: r.totalQty,
          salesIdr: r.salesIdr,
          lastDeliveryAt: lastDt,
        });
      }
    }

    let pelangganAktifTransaksi = 0;
    let totalDokumenOut = 0;
    let sumQtyCents = 0n;
    let sumSalesCents = 0n;

    const allRows: PelangganReportRow[] = customers.map((c) => {
      const m = metricsByCust.get(c.id);
      const docCount = m?.docCount ?? 0;
      const qtyCents = parseDecimalToCentsBigInt(m?.totalQty ?? "0.00");
      const salesCents = parseDecimalToCentsBigInt(m?.salesIdr ?? "0.00");

      if (docCount > 0) pelangganAktifTransaksi++;
      totalDokumenOut += docCount;
      sumQtyCents += qtyCents;
      sumSalesCents += salesCents;

      return {
        pelangganId: c.id,
        kodePelanggan: c.kodePelanggan,
        namaPelanggan: c.namaPelanggan,
        isArchived: c.isArchived,
        jumlahDokumenOut: docCount,
        totalKuantitasKeluar: formatCentsBigIntToDecimal(qtyCents),
        estimasiNilaiPenjualanIdr: formatCentsBigIntToDecimal(salesCents),
        tanggalPengirimanTerakhir: m?.lastDeliveryAt ?? null,
      };
    });

    const total = allRows.length;

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-pelanggan",
        sheetName: "Laporan Pelanggan",
        title: "Laporan Pelanggan",
        subtitle: `Periode: ${range.startDate} s.d. ${range.endDate} WIB`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: PELANGGAN_COLUMNS,
        totalCount: total,
        rows: allRows,
      });
    }

    const items = allRows.slice(offset, offset + pageSize);
    return NextResponse.json({
      dateRange: { startDate: range.startDate, endDate: range.endDate },
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      summary: {
        totalPelanggan: total,
        pelangganAktifTransaksi,
        totalDokumenOut,
        totalKuantitasKeluar: formatCentsBigIntToDecimal(sumQtyCents),
        totalEstimasiPenjualanIdr: formatCentsBigIntToDecimal(sumSalesCents),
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
