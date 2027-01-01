import { and, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  barangMasuk,
  barangMasukItems,
  gudang,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  returPembelian,
  returPembelianItems,
} from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import { formatRatePercent } from "@/lib/kinerja-pemasok-constants";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  PO_STATUSES,
  PO_STATUS_LABELS,
  type PoStatus,
} from "@/lib/pesanan-pembelian-constants";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatIndonesianDate,
  formatReportIdr,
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

export interface PembelianReportRow {
  id: number;
  documentNumber: string;
  poDate: string;
  expectedDate: string;
  pemasokId: number;
  pemasokLabel: string;
  gudangId: number;
  gudangLabel: string;
  status: PoStatus;
  statusLabel: string;
  subtotalNet: string;
  ppnAmount: string;
  grandTotal: string;
  inbCount: number;
  orderedQty: string;
  receivedQty: string;
  receivedValueIdr: string;
  returnedQty: string;
  returnValueIdr: string;
  netPurchasingTotalIdr: string;
  fulfillmentRate: number | null;
}

const EXCLUDED_DEFAULT_SUMMARY_STATUSES = new Set<PoStatus>([
  "DRAFT",
  "DITOLAK",
  "DIBATALKAN",
]);

function computeRatePercent(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= 0n) return null;
  const scaled = (numerator * 10000n * 2n + denominator) / (denominator * 2n);
  return Number(scaled) / 100;
}

const PEMBELIAN_COLUMNS: readonly ReportColumnDef<PembelianReportRow>[] = [
  {
    key: "documentNumber",
    header: "Nomor PO",
    pdfWidth: 85,
    exportValue: (r) => r.documentNumber,
  },
  {
    key: "poDate",
    header: "Tanggal PO",
    pdfWidth: 68,
    exportValue: (r) => formatIndonesianDate(new Date(r.poDate)),
  },
  {
    key: "pemasokLabel",
    header: "Pemasok",
    pdfWidth: 105,
    exportValue: (r) => r.pemasokLabel,
  },
  {
    key: "gudangLabel",
    header: "Gudang",
    pdfWidth: 90,
    exportValue: (r) => r.gudangLabel,
  },
  {
    key: "statusLabel",
    header: "Status PO",
    pdfWidth: 72,
    exportValue: (r) => r.statusLabel,
  },
  {
    key: "subtotalNet",
    header: "Nilai Bersih (IDR)",
    pdfWidth: 78,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.subtotalNet),
    pdfValue: (r) => formatReportIdr(r.subtotalNet),
  },
  {
    key: "ppnAmount",
    header: "PPN (IDR)",
    pdfWidth: 68,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.ppnAmount),
    pdfValue: (r) => formatReportIdr(r.ppnAmount),
  },
  {
    key: "returnValueIdr",
    header: "Total Retur (IDR)",
    pdfWidth: 72,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.returnValueIdr),
    pdfValue: (r) => formatReportIdr(r.returnValueIdr),
  },
  {
    key: "netPurchasingTotalIdr",
    header: "Total Pembelian Bersih (IDR)",
    pdfWidth: 82,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.netPurchasingTotalIdr),
    pdfValue: (r) => formatReportIdr(r.netPurchasingTotalIdr),
  },
  {
    key: "fulfillmentRate",
    header: "Pemenuhan (%)",
    pdfWidth: 55,
    align: "right",
    exportValue: (r) => (r.fulfillmentRate === null ? "" : r.fulfillmentRate),
    pdfValue: (r) => formatRatePercent(r.fulfillmentRate),
  },
];

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_pembelian:view");
    if (auth instanceof NextResponse) return auth;

    const url = new URL(req.url);
    const sp = url.searchParams;

    const range = parseWibDateRange(sp, { defaultDaysAgo: 30 });
    if (!range.ok) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }

    const rawPemasokId = sp.get("pemasokId")?.trim() || "";
    const pemasokId = rawPemasokId ? parsePositiveIntId(rawPemasokId) : null;
    if (rawPemasokId && !pemasokId) {
      return NextResponse.json(
        { error: "Parameter pemasokId tidak valid." },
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

    const rawStatus = sp.get("status")?.trim().toUpperCase() || "";
    if (rawStatus && !(PO_STATUSES as readonly string[]).includes(rawStatus)) {
      return NextResponse.json(
        { error: "Parameter status PO tidak valid." },
        { status: 400 }
      );
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const poConditions: SQL[] = [
      gte(pesananPembelian.poDate, range.startAt),
      lte(pesananPembelian.poDate, range.endAt),
    ];
    if (pemasokId) poConditions.push(eq(pesananPembelian.pemasokId, pemasokId));
    if (gudangId) poConditions.push(eq(pesananPembelian.gudangId, gudangId));
    if (rawStatus) poConditions.push(eq(pesananPembelian.status, rawStatus));
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      poConditions.push(
        or(
          ilike(pesananPembelian.documentNumber, pattern),
          ilike(pemasok.kodePemasok, pattern),
          ilike(pemasok.namaPemasok, pattern),
          ilike(gudang.namaGudang, pattern)
        )!
      );
    }

    const poRows = await db
      .select({
        id: pesananPembelian.id,
        documentNumber: pesananPembelian.documentNumber,
        poDate: pesananPembelian.poDate,
        expectedDate: pesananPembelian.expectedDate,
        pemasokId: pesananPembelian.pemasokId,
        pemasokKode: pemasok.kodePemasok,
        pemasokNama: pemasok.namaPemasok,
        gudangId: pesananPembelian.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
        status: pesananPembelian.status,
        subtotalNet: pesananPembelian.subtotalNet,
        ppnAmount: pesananPembelian.ppnAmount,
        grandTotal: pesananPembelian.grandTotal,
      })
      .from(pesananPembelian)
      .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
      .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
      .where(and(...poConditions))
      .orderBy(desc(pesananPembelian.poDate), desc(pesananPembelian.id));

    const poIds = poRows.map((p) => p.id);

    const orderedByPo = new Map<number, bigint>();
    const receivedByPo = new Map<number, bigint>();
    const inbCountByPo = new Map<number, number>();
    const inbValueByPo = new Map<number, bigint>();
    const retQtyByPo = new Map<number, bigint>();
    const retValByPo = new Map<number, bigint>();

    if (poIds.length > 0) {
      const [poItemAgg, inbAgg, retAgg] = await Promise.all([
        db
          .select({
            pesananPembelianId: pesananPembelianItems.pesananPembelianId,
            orderedQty: sql<string>`COALESCE(SUM(${pesananPembelianItems.quantityOrdered}), 0)::numeric(14,2)::text`,
            receivedQty: sql<string>`COALESCE(SUM(${pesananPembelianItems.quantityReceived}), 0)::numeric(14,2)::text`,
          })
          .from(pesananPembelianItems)
          .where(inArray(pesananPembelianItems.pesananPembelianId, poIds))
          .groupBy(pesananPembelianItems.pesananPembelianId),
        db
          .select({
            pesananPembelianId: barangMasuk.pesananPembelianId,
            inbCount: sql<number>`COUNT(DISTINCT ${barangMasuk.id})::int`,
            receivedValue: sql<string>`COALESCE(SUM(${barangMasukItems.subtotal}), 0)::numeric(18,2)::text`,
          })
          .from(barangMasuk)
          .leftJoin(
            barangMasukItems,
            eq(barangMasukItems.barangMasukId, barangMasuk.id)
          )
          .where(
            and(
              inArray(barangMasuk.pesananPembelianId, poIds),
              eq(barangMasuk.status, "TERPOSTING")
            )
          )
          .groupBy(barangMasuk.pesananPembelianId),
        db
          .select({
            pesananPembelianId: returPembelian.pesananPembelianId,
            returnedQty: sql<string>`COALESCE(SUM(${returPembelianItems.quantity}), 0)::numeric(14,2)::text`,
            returnValue: sql<string>`COALESCE(SUM(COALESCE(${returPembelianItems.totalCostSnapshot}, 0)), 0)::numeric(18,2)::text`,
          })
          .from(returPembelian)
          .innerJoin(
            returPembelianItems,
            eq(returPembelianItems.returPembelianId, returPembelian.id)
          )
          .where(
            and(
              inArray(returPembelian.pesananPembelianId, poIds),
              eq(returPembelian.status, "TERPOSTING")
            )
          )
          .groupBy(returPembelian.pesananPembelianId),
      ]);

      for (const r of poItemAgg) {
        orderedByPo.set(
          r.pesananPembelianId,
          parseDecimalToCentsBigInt(r.orderedQty)
        );
        receivedByPo.set(
          r.pesananPembelianId,
          parseDecimalToCentsBigInt(r.receivedQty)
        );
      }
      for (const r of inbAgg) {
        if (r.pesananPembelianId === null) continue;
        inbCountByPo.set(r.pesananPembelianId, r.inbCount);
        inbValueByPo.set(
          r.pesananPembelianId,
          parseDecimalToCentsBigInt(r.receivedValue)
        );
      }
      for (const r of retAgg) {
        if (r.pesananPembelianId === null) continue;
        retQtyByPo.set(
          r.pesananPembelianId,
          parseDecimalToCentsBigInt(r.returnedQty)
        );
        retValByPo.set(
          r.pesananPembelianId,
          parseDecimalToCentsBigInt(r.returnValue)
        );
      }
    }

    // Standalone posted RET (not linked to any PO) within date range when no PO status/search filter is active
    let standaloneRetValCents = 0n;
    if (!rawStatus && !q) {
      const standaloneConditions: SQL[] = [
        eq(returPembelian.status, "TERPOSTING"),
        isNull(returPembelian.pesananPembelianId),
        gte(returPembelian.returnedAt, range.startAt),
        lte(returPembelian.returnedAt, range.endAt),
      ];
      if (pemasokId) {
        standaloneConditions.push(eq(returPembelian.pemasokId, pemasokId));
      }
      if (gudangId) {
        standaloneConditions.push(eq(returPembelian.gudangId, gudangId));
      }
      const [standaloneRow] = await db
        .select({
          totalRet: sql<string>`COALESCE(SUM(COALESCE(${returPembelianItems.totalCostSnapshot}, 0)), 0)::numeric(18,2)::text`,
        })
        .from(returPembelian)
        .innerJoin(
          returPembelianItems,
          eq(returPembelianItems.returPembelianId, returPembelian.id)
        )
        .where(and(...standaloneConditions));
      standaloneRetValCents = parseDecimalToCentsBigInt(
        standaloneRow?.totalRet ?? "0.00"
      );
    }

    let sumSubtotalCents = 0n;
    let sumPpnCents = 0n;
    let sumGrandTotalCents = 0n;
    let sumLinkedRetValCents = 0n;
    let sumOrderedCents = 0n;
    let sumReceivedCents = 0n;
    let sumInbCount = 0;

    const allRows: PembelianReportRow[] = poRows.map((po) => {
      const subtotalCents = parseDecimalToCentsBigInt(String(po.subtotalNet));
      const ppnCents = parseDecimalToCentsBigInt(String(po.ppnAmount));
      const grandTotalCents = parseDecimalToCentsBigInt(String(po.grandTotal));
      const orderedCents = orderedByPo.get(po.id) ?? 0n;
      const receivedCents = receivedByPo.get(po.id) ?? 0n;
      const inbCount = inbCountByPo.get(po.id) ?? 0;
      const inbValCents = inbValueByPo.get(po.id) ?? 0n;
      const retQtyCents = retQtyByPo.get(po.id) ?? 0n;
      const retValCents = retValByPo.get(po.id) ?? 0n;
      const netPurchaseCents = grandTotalCents - retValCents;

      const status = po.status as PoStatus;
      const includeInSummary =
        Boolean(rawStatus) || !EXCLUDED_DEFAULT_SUMMARY_STATUSES.has(status);
      if (includeInSummary) {
        sumSubtotalCents += subtotalCents;
        sumPpnCents += ppnCents;
        sumGrandTotalCents += grandTotalCents;
        sumLinkedRetValCents += retValCents;
        sumOrderedCents += orderedCents;
        sumReceivedCents += receivedCents;
        sumInbCount += inbCount;
      }

      return {
        id: po.id,
        documentNumber: po.documentNumber,
        poDate: po.poDate.toISOString(),
        expectedDate: po.expectedDate.toISOString(),
        pemasokId: po.pemasokId,
        pemasokLabel: `${po.pemasokKode} — ${po.pemasokNama}`,
        gudangId: po.gudangId,
        gudangLabel: `${po.gudangKode} — ${po.gudangNama}`,
        status,
        statusLabel: PO_STATUS_LABELS[status] ?? status,
        subtotalNet: formatCentsBigIntToDecimal(subtotalCents),
        ppnAmount: formatCentsBigIntToDecimal(ppnCents),
        grandTotal: formatCentsBigIntToDecimal(grandTotalCents),
        inbCount,
        orderedQty: formatCentsBigIntToDecimal(orderedCents),
        receivedQty: formatCentsBigIntToDecimal(receivedCents),
        receivedValueIdr: formatCentsBigIntToDecimal(inbValCents),
        returnedQty: formatCentsBigIntToDecimal(retQtyCents),
        returnValueIdr: formatCentsBigIntToDecimal(retValCents),
        netPurchasingTotalIdr: formatCentsBigIntToDecimal(netPurchaseCents),
        fulfillmentRate: computeRatePercent(receivedCents, orderedCents),
      };
    });

    const totalReturCents = sumLinkedRetValCents + standaloneRetValCents;
    const totalPembelianBersihCents = sumGrandTotalCents - totalReturCents;
    const total = allRows.length;

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-pembelian",
        sheetName: "Laporan Pembelian",
        title: "Laporan Pembelian",
        subtitle: `Periode: ${range.startDate} s.d. ${range.endDate} WIB`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: PEMBELIAN_COLUMNS,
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
        totalPo: total,
        totalInbTerkait: sumInbCount,
        totalNilaiBersihIdr: formatCentsBigIntToDecimal(sumSubtotalCents),
        totalPpnIdr: formatCentsBigIntToDecimal(sumPpnCents),
        totalNilaiBrutoIdr: formatCentsBigIntToDecimal(sumGrandTotalCents),
        totalReturIdr: formatCentsBigIntToDecimal(totalReturCents),
        totalPembelianBersihIdr: formatCentsBigIntToDecimal(
          totalPembelianBersihCents
        ),
        fulfillmentRate: computeRatePercent(sumReceivedCents, sumOrderedCents),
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
