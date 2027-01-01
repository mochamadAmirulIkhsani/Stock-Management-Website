import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  barangKeluar,
  barangKeluarItems,
  gudang,
  mutasiStok,
  pelanggan,
} from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import {
  BARANG_KELUAR_REASONS,
  BARANG_KELUAR_REASON_LABELS,
  type BarangKeluarReason,
} from "@/lib/barang-keluar-constants";
import { formatRatePercent } from "@/lib/kinerja-pemasok-constants";
import { parsePositiveIntId } from "@/lib/master-data";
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

export interface PenjualanReportRow {
  id: number;
  documentNumber: string;
  issuedAt: string;
  reason: BarangKeluarReason;
  reasonLabel: string;
  pelangganId: number | null;
  pelangganLabel: string;
  gudangId: number;
  gudangLabel: string;
  totalQuantity: string;
  totalLines: number;
  missingPriceLineCount: number;
  hasMissingPrice: boolean;
  statusHarga: string;
  estimasiPendapatanIdr: string;
  estimasiBiayaValuasiIdr?: string;
  estimasiLabaKotorIdr?: string;
  marginLabaKotorPersen?: number | null;
}

function computeMarginPercent(
  profitCents: bigint,
  revenueCents: bigint
): number | null {
  if (revenueCents <= 0n) return null;
  const negative = profitCents < 0n;
  const absProfit = negative ? -profitCents : profitCents;
  const scaled =
    (absProfit * 10000n * 2n + revenueCents) / (revenueCents * 2n);
  const val = Number(scaled) / 100;
  return negative ? -val : val;
}

const PENJUALAN_COLUMNS: readonly ReportColumnDef<PenjualanReportRow>[] = [
  {
    key: "documentNumber",
    header: "Nomor Dokumen",
    pdfWidth: 80,
    exportValue: (r) => r.documentNumber,
  },
  {
    key: "issuedAt",
    header: "Tanggal",
    pdfWidth: 65,
    exportValue: (r) => formatIndonesianDate(new Date(r.issuedAt)),
  },
  {
    key: "reasonLabel",
    header: "Alasan",
    pdfWidth: 85,
    exportValue: (r) => r.reasonLabel,
  },
  {
    key: "pelangganLabel",
    header: "Pelanggan",
    pdfWidth: 90,
    exportValue: (r) => r.pelangganLabel,
  },
  {
    key: "gudangLabel",
    header: "Gudang",
    pdfWidth: 80,
    exportValue: (r) => r.gudangLabel,
  },
  {
    key: "totalQuantity",
    header: "Total Kuantitas",
    pdfWidth: 55,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.totalQuantity),
    pdfValue: (r) => formatReportNumber(r.totalQuantity),
  },
  {
    key: "estimasiPendapatanIdr",
    header: "Estimasi Pendapatan (IDR)",
    pdfWidth: 80,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.estimasiPendapatanIdr),
    pdfValue: (r) => formatReportIdr(r.estimasiPendapatanIdr),
  },
  {
    key: "statusHarga",
    header: "Status Harga Jual",
    pdfWidth: 70,
    exportValue: (r) => r.statusHarga,
  },
  {
    key: "estimasiBiayaValuasiIdr",
    header: "Estimasi Biaya Valuasi (IDR)",
    pdfWidth: 80,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.estimasiBiayaValuasiIdr),
    pdfValue: (r) => formatReportIdr(r.estimasiBiayaValuasiIdr),
  },
  {
    key: "estimasiLabaKotorIdr",
    header: "Estimasi Laba Kotor (IDR)",
    pdfWidth: 80,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.estimasiLabaKotorIdr),
    pdfValue: (r) => formatReportIdr(r.estimasiLabaKotorIdr),
  },
  {
    key: "marginLabaKotorPersen",
    header: "Margin Laba Kotor (%)",
    pdfWidth: 55,
    align: "right",
    valuationOnly: true,
    exportValue: (r) =>
      r.marginLabaKotorPersen === null || r.marginLabaKotorPersen === undefined
        ? ""
        : r.marginLabaKotorPersen,
    pdfValue: (r) => formatRatePercent(r.marginLabaKotorPersen ?? null),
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

    const rawReason = (sp.get("reason")?.trim() || "PENJUALAN").toUpperCase();
    if (
      rawReason !== "SEMUA" &&
      !(BARANG_KELUAR_REASONS as readonly string[]).includes(rawReason)
    ) {
      return NextResponse.json(
        { error: "Parameter alasan pengeluaran tidak valid." },
        { status: 400 }
      );
    }

    const rawPelangganId = sp.get("pelangganId")?.trim() || "";
    const pelangganId = rawPelangganId
      ? parsePositiveIntId(rawPelangganId)
      : null;
    if (rawPelangganId && !pelangganId) {
      return NextResponse.json(
        { error: "Parameter pelangganId tidak valid." },
        { status: 400 }
      );
    }

    const rawGudangId = sp.get("gudangId")?.trim() || "";
    const gudangId = rawGudangId ? parsePositiveIntId(rawGudangId) : null;
    if (rawGudangId && !gudangId) {
      return NextResponse.json(
        { error: "Parameter gudangId tidak valid." },
        { status: 400 }
      );
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const conditions: SQL[] = [
      eq(barangKeluar.status, "TERPOSTING"),
      gte(barangKeluar.issuedAt, range.startAt),
      lte(barangKeluar.issuedAt, range.endAt),
    ];
    if (rawReason !== "SEMUA") {
      conditions.push(eq(barangKeluar.reason, rawReason));
    }
    if (pelangganId) {
      conditions.push(eq(barangKeluar.pelangganId, pelangganId));
    }
    if (gudangId) {
      conditions.push(eq(barangKeluar.gudangId, gudangId));
    }
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      conditions.push(
        or(
          ilike(barangKeluar.documentNumber, pattern),
          ilike(barangKeluar.externalRef, pattern),
          ilike(pelanggan.kodePelanggan, pattern),
          ilike(pelanggan.namaPelanggan, pattern)
        )!
      );
    }

    const docs = await db
      .select({
        id: barangKeluar.id,
        documentNumber: barangKeluar.documentNumber,
        issuedAt: barangKeluar.issuedAt,
        reason: barangKeluar.reason,
        pelangganId: barangKeluar.pelangganId,
        pelangganKode: pelanggan.kodePelanggan,
        pelangganNama: pelanggan.namaPelanggan,
        gudangId: barangKeluar.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
      })
      .from(barangKeluar)
      .innerJoin(gudang, eq(barangKeluar.gudangId, gudang.id))
      .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
      .where(and(...conditions))
      .orderBy(desc(barangKeluar.issuedAt), desc(barangKeluar.id));

    const docIds = docs.map((d) => d.id);

    type LineAgg = {
      totalQty: string;
      totalLines: number;
      missingPriceLineCount: number;
      revenueIdr: string;
      valuationCostIdr: string;
    };
    const aggByDoc = new Map<number, LineAgg>();

    if (docIds.length > 0) {
      const lineAggRows = await db
        .select({
          barangKeluarId: barangKeluarItems.barangKeluarId,
          totalQty: sql<string>`COALESCE(SUM(${barangKeluarItems.quantity}), 0)::numeric(14,2)::text`,
          totalLines: sql<number>`COUNT(*)::int`,
          missingPriceLineCount: sql<number>`COUNT(*) FILTER (WHERE ${barangKeluarItems.hargaJualSatuan} IS NULL)::int`,
          revenueIdr: sql<string>`COALESCE(SUM(COALESCE(${barangKeluarItems.subtotalJual}, 0)), 0)::numeric(18,2)::text`,
          valuationCostIdr: sql<string>`COALESCE(SUM(ABS(COALESCE(${mutasiStok.totalCostDelta}, ${barangKeluarItems.quantity} * COALESCE(${mutasiStok.unitCost}, 0)))), 0)::numeric(18,2)::text`,
        })
        .from(barangKeluarItems)
        .leftJoin(mutasiStok, eq(barangKeluarItems.mutasiId, mutasiStok.id))
        .where(inArray(barangKeluarItems.barangKeluarId, docIds))
        .groupBy(barangKeluarItems.barangKeluarId);

      for (const r of lineAggRows) {
        aggByDoc.set(r.barangKeluarId, {
          totalQty: r.totalQty,
          totalLines: r.totalLines,
          missingPriceLineCount: r.missingPriceLineCount,
          revenueIdr: r.revenueIdr,
          valuationCostIdr: r.valuationCostIdr,
        });
      }
    }

    let sumQtyCents = 0n;
    let sumRevenueCents = 0n;
    let sumCostCents = 0n;
    let dokumenDenganHargaKosong = 0;
    let barisTanpaHarga = 0;

    const allRows: PenjualanReportRow[] = docs.map((d) => {
      const agg = aggByDoc.get(d.id);
      const qtyCents = parseDecimalToCentsBigInt(agg?.totalQty ?? "0.00");
      const revenueCents = parseDecimalToCentsBigInt(agg?.revenueIdr ?? "0.00");
      const costCents = parseDecimalToCentsBigInt(
        agg?.valuationCostIdr ?? "0.00"
      );
      const totalLines = agg?.totalLines ?? 0;
      const missingPriceLineCount = agg?.missingPriceLineCount ?? 0;
      const hasMissingPrice = missingPriceLineCount > 0;

      let statusHarga = "Lengkap";
      if (hasMissingPrice) {
        dokumenDenganHargaKosong++;
        barisTanpaHarga += missingPriceLineCount;
        statusHarga =
          missingPriceLineCount === totalLines
            ? "Tanpa Harga Jual"
            : `Sebagian Kosong (${missingPriceLineCount}/${totalLines})`;
      }

      sumQtyCents += qtyCents;
      sumRevenueCents += revenueCents;
      sumCostCents += costCents;

      const reason = d.reason as BarangKeluarReason;
      const row: PenjualanReportRow = {
        id: d.id,
        documentNumber: d.documentNumber,
        issuedAt: d.issuedAt.toISOString(),
        reason,
        reasonLabel: BARANG_KELUAR_REASON_LABELS[reason] ?? reason,
        pelangganId: d.pelangganId,
        pelangganLabel:
          d.pelangganKode && d.pelangganNama
            ? `${d.pelangganKode} — ${d.pelangganNama}`
            : "-",
        gudangId: d.gudangId,
        gudangLabel: `${d.gudangKode} — ${d.gudangNama}`,
        totalQuantity: formatCentsBigIntToDecimal(qtyCents),
        totalLines,
        missingPriceLineCount,
        hasMissingPrice,
        statusHarga,
        estimasiPendapatanIdr: formatCentsBigIntToDecimal(revenueCents),
      };

      if (auth.includeValuation) {
        const profitCents = revenueCents - costCents;
        row.estimasiBiayaValuasiIdr = formatCentsBigIntToDecimal(costCents);
        row.estimasiLabaKotorIdr = formatCentsBigIntToDecimal(profitCents);
        row.marginLabaKotorPersen = computeMarginPercent(
          profitCents,
          revenueCents
        );
      }

      return row;
    });

    const total = allRows.length;

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-penjualan",
        sheetName: "Laporan Penjualan",
        title: "Laporan Penjualan",
        subtitle: `Periode: ${range.startDate} s.d. ${range.endDate} WIB`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: PENJUALAN_COLUMNS,
        totalCount: total,
        rows: allRows,
      });
    }

    const items = allRows.slice(offset, offset + pageSize);
    const summary: Record<string, unknown> = {
      totalDokumen: total,
      totalKuantitas: formatCentsBigIntToDecimal(sumQtyCents),
      totalEstimasiPendapatanIdr: formatCentsBigIntToDecimal(sumRevenueCents),
      dokumenDenganHargaKosong,
      barisTanpaHarga,
    };

    if (auth.includeValuation) {
      const totalProfitCents = sumRevenueCents - sumCostCents;
      summary.totalEstimasiBiayaValuasiIdr =
        formatCentsBigIntToDecimal(sumCostCents);
      summary.totalEstimasiLabaKotorIdr =
        formatCentsBigIntToDecimal(totalProfitCents);
      summary.marginLabaKotorPersen = computeMarginPercent(
        totalProfitCents,
        sumRevenueCents
      );
    }

    return NextResponse.json({
      dateRange: { startDate: range.startDate, endDate: range.endDate },
      reason: rawReason,
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      summary,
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
