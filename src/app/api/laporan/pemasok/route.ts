import { NextResponse } from "next/server";
import { authErrorResponse } from "@/lib/auth";
import { getKinerjaPemasok } from "@/lib/kinerja-pemasok";
import {
  formatRatePercent,
  type KinerjaPemasokRow,
} from "@/lib/kinerja-pemasok-constants";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatReportIdr,
  parseReportPagination,
  parseWibDateRange,
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";

export type PemasokReportRow = KinerjaPemasokRow;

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

function computeRatePercent(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= 0n) return null;
  const scaled = (numerator * 10000n * 2n + denominator) / (denominator * 2n);
  return Number(scaled) / 100;
}

const PEMASOK_COLUMNS: readonly ReportColumnDef<PemasokReportRow>[] = [
  {
    key: "kodePemasok",
    header: "Kode Pemasok",
    pdfWidth: 72,
    exportValue: (r) => r.kodePemasok,
  },
  {
    key: "namaPemasok",
    header: "Nama Pemasok",
    pdfWidth: 140,
    exportValue: (r) => r.namaPemasok,
  },
  {
    key: "status",
    header: "Status",
    pdfWidth: 58,
    exportValue: (r) => (r.isArchived ? "Diarsipkan" : "Aktif"),
  },
  {
    key: "activeCompletedPoCount",
    header: "PO Aktif/Selesai",
    pdfWidth: 68,
    align: "right",
    exportValue: (r) => r.activeCompletedPoCount,
  },
  {
    key: "totalPoValueIdr",
    header: "Total Pembelian (IDR)",
    pdfWidth: 95,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.totalPoValueIdr),
    pdfValue: (r) => formatReportIdr(r.totalPoValueIdr),
  },
  {
    key: "onTimeDeliveryRate",
    header: "Ketepatan Waktu (%)",
    pdfWidth: 72,
    align: "right",
    exportValue: (r) =>
      r.onTimeDeliveryRate === null ? "" : r.onTimeDeliveryRate,
    pdfValue: (r) => formatRatePercent(r.onTimeDeliveryRate),
  },
  {
    key: "fulfillmentRate",
    header: "Pemenuhan (%)",
    pdfWidth: 68,
    align: "right",
    exportValue: (r) => (r.fulfillmentRate === null ? "" : r.fulfillmentRate),
    pdfValue: (r) => formatRatePercent(r.fulfillmentRate),
  },
  {
    key: "returnRate",
    header: "Tingkat Retur (%)",
    pdfWidth: 68,
    align: "right",
    exportValue: (r) => (r.returnRate === null ? "" : r.returnRate),
    pdfValue: (r) => formatRatePercent(r.returnRate),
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

    const arsip = parseArsipFilter(sp.get("arsip"));
    if (!arsip) {
      return NextResponse.json(
        { error: "Parameter arsip harus aktif, diarsipkan, atau semua." },
        { status: 400 }
      );
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);

    const kinerja = await getKinerjaPemasok({
      from: range.startAt.toISOString(),
      to: range.endAt.toISOString(),
      q: q || undefined,
    });

    const filtered = kinerja.items.filter((row) => {
      if (arsip === "aktif") return !row.isArchived;
      if (arsip === "diarsipkan") return row.isArchived;
      return true;
    });

    let totalPoAktifSelesai = 0;
    let totalNilaiPembelianCents = 0n;
    let sumOnTime = 0n;
    let sumDelivered = 0n;
    let sumOrdered = 0n;
    let sumReceivedPo = 0n;
    let sumReturned = 0n;
    let sumReceivedInb = 0n;

    for (const r of filtered) {
      totalPoAktifSelesai += r.activeCompletedPoCount;
      totalNilaiPembelianCents += parseDecimalToCentsBigInt(r.totalPoValueIdr);
      sumOnTime += BigInt(r.onTimePoCount);
      sumDelivered += BigInt(r.deliveredPoCount);
      sumOrdered += parseDecimalToCentsBigInt(r.totalOrderedQty);
      sumReceivedPo += parseDecimalToCentsBigInt(r.totalReceivedQtyPo);
      sumReturned += parseDecimalToCentsBigInt(r.totalReturnedQty);
      sumReceivedInb += parseDecimalToCentsBigInt(r.totalReceivedQtyInb);
    }

    const total = filtered.length;

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-pemasok",
        sheetName: "Laporan Pemasok",
        title: "Laporan Kinerja Pemasok",
        subtitle: `Periode: ${range.startDate} s.d. ${range.endDate} WIB`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: PEMASOK_COLUMNS,
        totalCount: total,
        rows: filtered,
      });
    }

    const items = filtered.slice(offset, offset + pageSize);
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
        totalPemasok: total,
        totalPoAktifSelesai,
        totalNilaiPembelianIdr: formatCentsBigIntToDecimal(
          totalNilaiPembelianCents
        ),
        rataRataOnTimePersen: computeRatePercent(sumOnTime, sumDelivered),
        rataRataFulfillmentPersen: computeRatePercent(
          sumReceivedPo,
          sumOrdered
        ),
        rataRataReturPersen: computeRatePercent(sumReturned, sumReceivedInb),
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
