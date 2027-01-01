import { and, desc, eq, gte, ilike, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, gudang, mutasiStok, satuan, users } from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import type { MutasiType } from "@/lib/mutasi-stok";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatIndonesianDateTime,
  formatReportIdr,
  formatReportNumber,
  parseReportPagination,
  parseWibDateRange,
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import { escapeIlike } from "@/lib/sql-utils";

const VALID_MUTASI_TYPES = new Set<string>([
  "MASUK",
  "KELUAR",
  "OPNAME",
  "PENYESUAIAN",
  "TRANSFER_KELUAR",
  "TRANSFER_MASUK",
  "REVALUASI",
  "RETUR_PEMBELIAN",
  "VOID",
  "LEGACY_V1",
]);

export interface MutasiStokReportRow {
  id: number;
  createdAt: string;
  waktuWib: string;
  documentNumber: string | null;
  nomorDokumenDisplay: string;
  isLegacyV1: boolean;
  gudangId: number;
  gudangLabel: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  type: MutasiType;
  quantityDelta: string;
  resultingBalance: string;
  satuanName: string;
  note: string | null;
  dibuatOlehId: number;
  dibuatOlehUsername: string;
  unitCost?: string | null;
  totalCostDelta?: string | null;
}

const MUTASI_STOK_COLUMNS: readonly ReportColumnDef<MutasiStokReportRow>[] = [
  {
    key: "waktuWib",
    header: "Waktu (WIB)",
    pdfWidth: 85,
    exportValue: (r) => r.waktuWib,
  },
  {
    key: "nomorDokumenDisplay",
    header: "Nomor Dokumen",
    pdfWidth: 80,
    exportValue: (r) => r.nomorDokumenDisplay,
  },
  {
    key: "gudangLabel",
    header: "Gudang",
    pdfWidth: 80,
    exportValue: (r) => r.gudangLabel,
  },
  {
    key: "kodeSku",
    header: "Kode SKU",
    pdfWidth: 65,
    exportValue: (r) => r.kodeSku,
  },
  {
    key: "namaBarang",
    header: "Nama Barang",
    pdfWidth: 105,
    exportValue: (r) => r.namaBarang,
  },
  {
    key: "type",
    header: "Tipe",
    pdfWidth: 65,
    exportValue: (r) => r.type,
  },
  {
    key: "quantityDelta",
    header: "Perubahan",
    pdfWidth: 52,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.quantityDelta),
    pdfValue: (r) => formatReportNumber(r.quantityDelta),
  },
  {
    key: "resultingBalance",
    header: "Sisa Stok",
    pdfWidth: 52,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.resultingBalance),
    pdfValue: (r) => formatReportNumber(r.resultingBalance),
  },
  {
    key: "satuanName",
    header: "Satuan",
    pdfWidth: 42,
    exportValue: (r) => r.satuanName,
  },
  {
    key: "unitCost",
    header: "Biaya Satuan",
    pdfWidth: 72,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.unitCost),
    pdfValue: (r) => formatReportIdr(r.unitCost, { maxFractionDigits: 4 }),
  },
  {
    key: "totalCostDelta",
    header: "Perubahan Nilai",
    pdfWidth: 76,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.totalCostDelta),
    pdfValue: (r) => formatReportIdr(r.totalCostDelta),
  },
  {
    key: "note",
    header: "Catatan",
    pdfWidth: 95,
    exportValue: (r) => r.note ?? "-",
  },
  {
    key: "dibuatOlehUsername",
    header: "Dibuat Oleh",
    pdfWidth: 60,
    exportValue: (r) => r.dibuatOlehUsername,
  },
];

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_inventaris:view");
    if (auth instanceof NextResponse) return auth;

    const url = new URL(req.url);
    const sp = url.searchParams;

    const range = parseWibDateRange(sp, { defaultDaysAgo: 30 });
    if (!range.ok) {
      return NextResponse.json({ error: range.error }, { status: 400 });
    }

    const rawGudangId = sp.get("gudangId")?.trim() || "";
    const gudangId = rawGudangId ? parsePositiveIntId(rawGudangId) : null;
    if (rawGudangId && !gudangId) {
      return NextResponse.json({ error: "Parameter gudangId tidak valid." }, { status: 400 });
    }

    const rawBarangId = sp.get("barangId")?.trim() || "";
    const barangId = rawBarangId ? parsePositiveIntId(rawBarangId) : null;
    if (rawBarangId && !barangId) {
      return NextResponse.json({ error: "Parameter barangId tidak valid." }, { status: 400 });
    }

    const rawDibuatOleh = sp.get("dibuatOleh")?.trim() || "";
    const dibuatOleh = rawDibuatOleh ? parsePositiveIntId(rawDibuatOleh) : null;
    if (rawDibuatOleh && !dibuatOleh) {
      return NextResponse.json({ error: "Parameter dibuatOleh tidak valid." }, { status: 400 });
    }

    const rawType = sp.get("type")?.trim().toUpperCase() || "";
    if (rawType && !VALID_MUTASI_TYPES.has(rawType)) {
      return NextResponse.json({ error: "Parameter tipe mutasi tidak valid." }, { status: 400 });
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const conditions: SQL[] = [
      gte(mutasiStok.createdAt, range.startAt),
      lte(mutasiStok.createdAt, range.endAt),
    ];

    if (gudangId) conditions.push(eq(mutasiStok.gudangId, gudangId));
    if (barangId) conditions.push(eq(mutasiStok.barangId, barangId));
    if (dibuatOleh) conditions.push(eq(mutasiStok.dibuatOleh, dibuatOleh));
    if (rawType === "LEGACY_V1") {
      conditions.push(isNull(mutasiStok.documentNumber));
      conditions.push(isNull(mutasiStok.documentType));
    } else if (rawType) {
      conditions.push(eq(mutasiStok.type, rawType as MutasiType));
    }
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      conditions.push(
        or(
          ilike(barang.kodeSku, pattern),
          ilike(barang.namaBarang, pattern),
          ilike(mutasiStok.documentNumber, pattern),
          ilike(mutasiStok.note, pattern)
        )!
      );
    }

    const whereClause = and(...conditions);

    const [agg] = await db
      .select({
        total: sql<number>`count(*)::int`,
        totalMasuk: sql<string>`COALESCE(SUM(CASE WHEN ${mutasiStok.quantityDelta} > 0 THEN ${mutasiStok.quantityDelta} ELSE 0 END), 0)::numeric(14,2)::text`,
        totalKeluar: sql<string>`COALESCE(SUM(CASE WHEN ${mutasiStok.quantityDelta} < 0 THEN ABS(${mutasiStok.quantityDelta}) ELSE 0 END), 0)::numeric(14,2)::text`,
        totalPerubahanNilai: sql<string>`COALESCE(SUM(${mutasiStok.totalCostDelta}), 0)::numeric(18,2)::text`,
      })
      .from(mutasiStok)
      .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
      .where(whereClause);

    const total = agg?.total ?? 0;

    const fetchRows = async (
      batchOffset: number,
      batchLimit: number
    ): Promise<MutasiStokReportRow[]> => {
      const raw = await db
        .select({
          id: mutasiStok.id,
          createdAt: mutasiStok.createdAt,
          documentNumber: mutasiStok.documentNumber,
          documentType: mutasiStok.documentType,
          gudangId: gudang.id,
          kodeGudang: gudang.kodeGudang,
          namaGudang: gudang.namaGudang,
          barangId: barang.id,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          type: mutasiStok.type,
          quantityDelta: mutasiStok.quantityDelta,
          resultingBalance: mutasiStok.resultingBalance,
          satuanName: satuan.name,
          note: mutasiStok.note,
          dibuatOlehId: users.id,
          dibuatOlehUsername: users.username,
          unitCost: mutasiStok.unitCost,
          totalCostDelta: mutasiStok.totalCostDelta,
        })
        .from(mutasiStok)
        .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
        .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
        .where(whereClause)
        .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
        .limit(batchLimit)
        .offset(batchOffset);

      return raw.map((r) => {
        const isLegacyV1 = r.documentNumber === null && r.documentType === null;
        const base: MutasiStokReportRow = {
          id: r.id,
          createdAt: r.createdAt.toISOString(),
          waktuWib: formatIndonesianDateTime(r.createdAt),
          documentNumber: r.documentNumber,
          nomorDokumenDisplay: r.documentNumber ?? "Legacy v1",
          isLegacyV1,
          gudangId: r.gudangId,
          gudangLabel: `${r.kodeGudang} — ${r.namaGudang}`,
          barangId: r.barangId,
          kodeSku: r.kodeSku,
          namaBarang: r.namaBarang,
          type: r.type,
          quantityDelta: r.quantityDelta,
          resultingBalance: r.resultingBalance,
          satuanName: r.satuanName,
          note: r.note,
          dibuatOlehId: r.dibuatOlehId,
          dibuatOlehUsername: r.dibuatOlehUsername,
        };
        if (auth.includeValuation) {
          base.unitCost = r.unitCost;
          base.totalCostDelta = r.totalCostDelta;
        }
        return base;
      });
    };

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-mutasi-stok",
        sheetName: "Mutasi Stok",
        title: "Laporan Mutasi Stok",
        subtitle: `Periode ${range.startDate} s.d. ${range.endDate} (WIB)`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: MUTASI_STOK_COLUMNS,
        totalCount: total,
        fetchBatch: fetchRows,
      });
    }

    const items = await fetchRows(offset, pageSize);
    const summary: Record<string, string | number> = {
      totalMutasi: total,
      totalMasuk: agg?.totalMasuk ?? "0.00",
      totalKeluar: agg?.totalKeluar ?? "0.00",
    };
    if (auth.includeValuation) {
      summary.totalPerubahanNilai = agg?.totalPerubahanNilai ?? "0.00";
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
