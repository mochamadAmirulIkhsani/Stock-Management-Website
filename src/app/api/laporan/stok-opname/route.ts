import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  gudang,
  mutasiStok,
  stokOpname,
  stokOpnameItems,
  users,
} from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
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
  STOK_OPNAME_STATUSES,
  STOK_OPNAME_STATUS_LABELS,
  type StokOpnameStatus,
} from "@/lib/stok-opname-constants";

const VALID_OPNAME_STATUSES = new Set<string>(STOK_OPNAME_STATUSES);

export interface StokOpnameReportRow {
  id: number;
  documentNumber: string;
  tanggal: string;
  snapshotAt: string;
  gudangId: number;
  gudangLabel: string;
  status: StokOpnameStatus;
  statusLabel: string;
  jumlahBarangDihitung: number;
  jumlahBarangBerselisih: number;
  totalSelisih: string;
  dampakNilaiIdr?: string;
  pembuatUsername: string;
  finalisatorUsername: string | null;
  pembuatDanFinalisator: string;
  notes: string | null;
}

const STOK_OPNAME_REPORT_COLUMNS: readonly ReportColumnDef<StokOpnameReportRow>[] = [
  {
    key: "documentNumber",
    header: "Nomor Dokumen",
    pdfWidth: 90,
    exportValue: (r) => r.documentNumber,
  },
  {
    key: "tanggal",
    header: "Tanggal",
    pdfWidth: 70,
    exportValue: (r) => r.tanggal,
  },
  {
    key: "gudangLabel",
    header: "Gudang",
    pdfWidth: 100,
    exportValue: (r) => r.gudangLabel,
  },
  {
    key: "statusLabel",
    header: "Status",
    pdfWidth: 75,
    exportValue: (r) => r.statusLabel,
  },
  {
    key: "jumlahBarangDihitung",
    header: "Jumlah Barang Dihitung",
    pdfWidth: 75,
    align: "right",
    exportValue: (r) => r.jumlahBarangDihitung,
    pdfValue: (r) => formatReportNumber(r.jumlahBarangDihitung),
  },
  {
    key: "jumlahBarangBerselisih",
    header: "Jumlah Barang Berselisih",
    pdfWidth: 75,
    align: "right",
    exportValue: (r) => r.jumlahBarangBerselisih,
    pdfValue: (r) => formatReportNumber(r.jumlahBarangBerselisih),
  },
  {
    key: "totalSelisih",
    header: "Total Selisih +/-",
    pdfWidth: 68,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.totalSelisih),
    pdfValue: (r) => formatReportNumber(r.totalSelisih),
  },
  {
    key: "dampakNilaiIdr",
    header: "Dampak Nilai IDR",
    pdfWidth: 95,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.dampakNilaiIdr),
    pdfValue: (r) => formatReportIdr(r.dampakNilaiIdr),
  },
  {
    key: "pembuatDanFinalisator",
    header: "Pembuat & Finalisator",
    pdfWidth: 105,
    exportValue: (r) => r.pembuatDanFinalisator,
  },
];

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_inventaris:view");
    if (auth instanceof NextResponse) return auth;

    const url = new URL(req.url);
    const sp = url.searchParams;

    const range = parseWibDateRange(sp, { defaultDaysAgo: 90 });
    if (!range.ok) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }

    const rawGudangId = sp.get("gudangId")?.trim() || "";
    const gudangId = rawGudangId ? parsePositiveIntId(rawGudangId) : null;
    if (rawGudangId && !gudangId) {
      return NextResponse.json({ error: "Parameter gudangId tidak valid." }, { status: 400 });
    }

    const rawStatus = sp.get("status")?.trim().toUpperCase() || "";
    if (rawStatus && !VALID_OPNAME_STATUSES.has(rawStatus)) {
      return NextResponse.json({ error: "Parameter status tidak valid." }, { status: 400 });
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const conditions: SQL[] = [
      gte(stokOpname.snapshotAt, range.startAt),
      lte(stokOpname.snapshotAt, range.endAt),
    ];
    if (gudangId) conditions.push(eq(stokOpname.gudangId, gudangId));
    if (rawStatus) conditions.push(eq(stokOpname.status, rawStatus));
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      conditions.push(
        or(ilike(stokOpname.documentNumber, pattern), ilike(stokOpname.notes, pattern))!
      );
    }

    const whereClause = and(...conditions);

    const [sessionAgg] = await db
      .select({
        total: sql<number>`count(*)::int`,
        totalSelesai: sql<number>`COUNT(*) FILTER (WHERE ${stokOpname.status} = 'SELESAI')::int`,
      })
      .from(stokOpname)
      .where(whereClause);

    const [itemSummaryAgg] = await db
      .select({
        totalBarangBerselisih: sql<number>`COUNT(*) FILTER (WHERE ${stokOpnameItems.variance} IS NOT NULL AND ${stokOpnameItems.variance} <> 0)::int`,
        totalDampakNilai: sql<string>`COALESCE(SUM(COALESCE(${mutasiStok.totalCostDelta}, ROUND(COALESCE(${stokOpnameItems.variance}, 0) * COALESCE(${stokOpnameItems.unitCost}, 0), 2))), 0)::numeric(18,2)::text`,
      })
      .from(stokOpnameItems)
      .innerJoin(stokOpname, eq(stokOpnameItems.stokOpnameId, stokOpname.id))
      .leftJoin(mutasiStok, eq(stokOpnameItems.mutasiStokId, mutasiStok.id))
      .where(whereClause);

    const total = sessionAgg?.total ?? 0;
    const creatorUsers = alias(users, "opn_creator");
    const finalizerUsers = alias(users, "opn_finalizer");

    const fetchRows = async (
      batchOffset: number,
      batchLimit: number
    ): Promise<StokOpnameReportRow[]> => {
      const sessions = await db
        .select({
          id: stokOpname.id,
          documentNumber: stokOpname.documentNumber,
          snapshotAt: stokOpname.snapshotAt,
          gudangId: gudang.id,
          kodeGudang: gudang.kodeGudang,
          namaGudang: gudang.namaGudang,
          status: stokOpname.status,
          notes: stokOpname.notes,
          pembuatUsername: creatorUsers.username,
          finalisatorUsername: finalizerUsers.username,
        })
        .from(stokOpname)
        .innerJoin(gudang, eq(stokOpname.gudangId, gudang.id))
        .innerJoin(creatorUsers, eq(stokOpname.dibuatOleh, creatorUsers.id))
        .leftJoin(finalizerUsers, eq(stokOpname.difinalisasiOleh, finalizerUsers.id))
        .where(whereClause)
        .orderBy(desc(stokOpname.snapshotAt), desc(stokOpname.id))
        .limit(batchLimit)
        .offset(batchOffset);

      if (sessions.length === 0) return [];

      const sessionIds = sessions.map((s) => s.id);
      const itemAggs = await db
        .select({
          stokOpnameId: stokOpnameItems.stokOpnameId,
          countedItems: sql<number>`COUNT(*) FILTER (WHERE ${stokOpnameItems.countedStok} IS NOT NULL)::int`,
          varianceItems: sql<number>`COUNT(*) FILTER (WHERE ${stokOpnameItems.variance} IS NOT NULL AND ${stokOpnameItems.variance} <> 0)::int`,
          totalSelisih: sql<string>`COALESCE(SUM(${stokOpnameItems.variance}), 0)::numeric(14,2)::text`,
          dampakNilaiIdr: sql<string>`COALESCE(SUM(COALESCE(${mutasiStok.totalCostDelta}, ROUND(COALESCE(${stokOpnameItems.variance}, 0) * COALESCE(${stokOpnameItems.unitCost}, 0), 2))), 0)::numeric(18,2)::text`,
        })
        .from(stokOpnameItems)
        .leftJoin(mutasiStok, eq(stokOpnameItems.mutasiStokId, mutasiStok.id))
        .where(inArray(stokOpnameItems.stokOpnameId, sessionIds))
        .groupBy(stokOpnameItems.stokOpnameId);

      const aggById = new Map(itemAggs.map((a) => [a.stokOpnameId, a]));

      return sessions.map((s) => {
        const a = aggById.get(s.id);
        const statusKey = s.status as StokOpnameStatus;
        const row: StokOpnameReportRow = {
          id: s.id,
          documentNumber: s.documentNumber,
          tanggal: formatIndonesianDate(s.snapshotAt),
          snapshotAt: s.snapshotAt.toISOString(),
          gudangId: s.gudangId,
          gudangLabel: `${s.kodeGudang} — ${s.namaGudang}`,
          status: statusKey,
          statusLabel: STOK_OPNAME_STATUS_LABELS[statusKey] ?? s.status,
          jumlahBarangDihitung: a?.countedItems ?? 0,
          jumlahBarangBerselisih: a?.varianceItems ?? 0,
          totalSelisih: a?.totalSelisih ?? "0.00",
          pembuatUsername: s.pembuatUsername,
          finalisatorUsername: s.finalisatorUsername ?? null,
          pembuatDanFinalisator: `${s.pembuatUsername} / ${s.finalisatorUsername ?? "-"}`,
          notes: s.notes,
        };
        if (auth.includeValuation) {
          row.dampakNilaiIdr = a?.dampakNilaiIdr ?? "0.00";
        }
        return row;
      });
    };

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-stok-opname",
        sheetName: "Stok Opname",
        title: "Laporan Stok Opname",
        subtitle: `Periode ${range.startDate} s.d. ${range.endDate} (WIB)`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: STOK_OPNAME_REPORT_COLUMNS,
        totalCount: total,
        fetchBatch: fetchRows,
      });
    }

    const items = await fetchRows(offset, pageSize);
    const summary: Record<string, string | number> = {
      totalSesi: total,
      totalSesiSelesai: sessionAgg?.totalSelesai ?? 0,
      totalBarangBerselisih: itemSummaryAgg?.totalBarangBerselisih ?? 0,
    };
    if (auth.includeValuation) {
      summary.totalDampakNilai = itemSummaryAgg?.totalDampakNilai ?? "0.00";
    }

    return NextResponse.json({
      period: {
        startDate: range.startDate,
        endDate: range.endDate,
      },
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
