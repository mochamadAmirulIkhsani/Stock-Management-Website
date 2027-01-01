import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  gudang,
  lokasiGudang,
  stokGudang,
  transferStok,
  zonaGudang,
} from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatReportIdr,
  formatReportNumber,
  parseReportPagination,
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import { escapeIlike } from "@/lib/sql-utils";

export interface GudangReportZoneBreakdown {
  id: number;
  kodeZona: string;
  namaZona: string;
  lokasiTerisi: number;
  totalLokasi: number;
  totalKuantitasUnit: string;
  utilisasiKapasitasPct: number | null;
}

export interface GudangReportLocationBreakdown {
  id: number;
  kodeLokasi: string;
  namaLokasi: string;
  zonaId: number | null;
  namaZona: string | null;
  jumlahBarangBerstok: number;
  totalKuantitasUnit: string;
  isOccupied: boolean;
}

export interface GudangReportRow {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  kodeDanNamaGudang: string;
  isDefault: boolean;
  isArchived: boolean;
  jumlahBarangBerstok: number;
  totalKuantitasUnit: string;
  lokasiTerisi: number;
  totalLokasi: number;
  utilisasiKapasitasPct: number | null;
  transferKeluarDalamPerjalanan: number;
  transferMasukDalamPerjalanan: number;
  totalValuasiStok?: string;
  zones: GudangReportZoneBreakdown[];
  locations: GudangReportLocationBreakdown[];
}

function computeUtilizationPct(
  totalUnits: number,
  kapasitasMaksUnit: string | null,
  lokasiTerisi: number,
  kapasitasMaksSlot: number | null,
  totalLokasi: number
): number | null {
  const maxUnit = kapasitasMaksUnit !== null ? Number(kapasitasMaksUnit) : null;
  if (maxUnit !== null && maxUnit > 0) {
    return Math.round((totalUnits / maxUnit) * 1000) / 10;
  }
  if (kapasitasMaksSlot !== null && kapasitasMaksSlot > 0) {
    return Math.round((lokasiTerisi / kapasitasMaksSlot) * 1000) / 10;
  }
  if (totalLokasi > 0) {
    return Math.round((lokasiTerisi / totalLokasi) * 1000) / 10;
  }
  return null;
}

const GUDANG_REPORT_COLUMNS: readonly ReportColumnDef<GudangReportRow>[] = [
  {
    key: "kodeDanNamaGudang",
    header: "Kode & Nama Gudang",
    pdfWidth: 145,
    exportValue: (r) => r.kodeDanNamaGudang,
  },
  {
    key: "jumlahBarangBerstok",
    header: "Jumlah Barang Berstok",
    pdfWidth: 80,
    align: "right",
    exportValue: (r) => r.jumlahBarangBerstok,
    pdfValue: (r) => formatReportNumber(r.jumlahBarangBerstok),
  },
  {
    key: "totalKuantitasUnit",
    header: "Total Kuantitas Unit",
    pdfWidth: 85,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.totalKuantitasUnit),
    pdfValue: (r) => formatReportNumber(r.totalKuantitasUnit),
  },
  {
    key: "lokasiSummary",
    header: "Lokasi Terisi / Total Lokasi",
    pdfWidth: 95,
    align: "center",
    exportValue: (r) => `${r.lokasiTerisi} / ${r.totalLokasi}`,
  },
  {
    key: "utilisasiKapasitasPct",
    header: "Utilisasi Kapasitas (%)",
    pdfWidth: 80,
    align: "right",
    exportValue: (r) =>
      r.utilisasiKapasitasPct !== null ? r.utilisasiKapasitasPct : "",
    pdfValue: (r) =>
      r.utilisasiKapasitasPct !== null ? `${r.utilisasiKapasitasPct.toFixed(1)}%` : "—",
  },
  {
    key: "transferSummary",
    header: "Transfer Dalam Perjalanan (Keluar/Masuk)",
    pdfWidth: 110,
    align: "center",
    exportValue: (r) =>
      `${r.transferKeluarDalamPerjalanan} Keluar / ${r.transferMasukDalamPerjalanan} Masuk`,
  },
  {
    key: "totalValuasiStok",
    header: "Total Valuasi Stok (IDR)",
    pdfWidth: 115,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.totalValuasiStok),
    pdfValue: (r) => formatReportIdr(r.totalValuasiStok),
  },
];

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_inventaris:view");
    if (auth instanceof NextResponse) return auth;

    const url = new URL(req.url);
    const sp = url.searchParams;

    const rawGudangId = sp.get("gudangId")?.trim() || "";
    const gudangId = rawGudangId ? parsePositiveIntId(rawGudangId) : null;
    if (rawGudangId && !gudangId) {
      return NextResponse.json({ error: "Parameter gudangId tidak valid." }, { status: 400 });
    }

    const arsip = (sp.get("arsip") ?? "aktif").trim().toLowerCase();
    if (arsip !== "aktif" && arsip !== "diarsipkan" && arsip !== "semua") {
      return NextResponse.json(
        { error: "Parameter arsip harus aktif, diarsipkan, atau semua." },
        { status: 400 }
      );
    }

    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    const conditions: SQL[] = [];
    if (gudangId) conditions.push(eq(gudang.id, gudangId));
    if (arsip === "aktif") conditions.push(eq(gudang.isArchived, false));
    if (arsip === "diarsipkan") conditions.push(eq(gudang.isArchived, true));
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      conditions.push(
        or(ilike(gudang.kodeGudang, pattern), ilike(gudang.namaGudang, pattern))!
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const warehouses = await db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        kapasitasMaksUnit: gudang.kapasitasMaksUnit,
        kapasitasMaksSlot: gudang.kapasitasMaksSlot,
        isDefault: gudang.isDefault,
        isArchived: gudang.isArchived,
      })
      .from(gudang)
      .where(whereClause)
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id));

    const warehouseIds = warehouses.map((w) => w.id);

    const stockByGudang = new Map<
      number,
      { stockedItems: number; totalUnits: string; totalValue: string; occupiedLokasi: number }
    >();
    const totalLokasiByGudang = new Map<number, number>();
    const transferOutByGudang = new Map<number, number>();
    const transferInByGudang = new Map<number, number>();
    const zonesByGudang = new Map<number, GudangReportZoneBreakdown[]>();
    const locationsByGudang = new Map<number, GudangReportLocationBreakdown[]>();

    if (warehouseIds.length > 0) {
      const [
        stockAggRows,
        locationRows,
        zoneRows,
        stockByLocationRows,
        transferOutRows,
        transferInRows,
      ] = await Promise.all([
        db
          .select({
            gudangId: stokGudang.gudangId,
            stockedItems: sql<number>`COUNT(*) FILTER (WHERE ${stokGudang.sisaStok} > 0)::int`,
            totalUnits: sql<string>`COALESCE(SUM(${stokGudang.sisaStok}), 0)::numeric(14,2)::text`,
            totalValue: sql<string>`COALESCE(SUM(${stokGudang.nilaiPersediaan}), 0)::numeric(18,2)::text`,
            occupiedLokasi: sql<number>`COUNT(DISTINCT ${stokGudang.lokasiId}) FILTER (WHERE ${stokGudang.sisaStok} > 0 AND ${stokGudang.lokasiId} IS NOT NULL)::int`,
          })
          .from(stokGudang)
          .where(inArray(stokGudang.gudangId, warehouseIds))
          .groupBy(stokGudang.gudangId),

        db
          .select({
            id: lokasiGudang.id,
            gudangId: lokasiGudang.gudangId,
            zonaId: lokasiGudang.zonaId,
            kodeLokasi: lokasiGudang.kodeLokasi,
            namaLokasi: lokasiGudang.namaLokasi,
            namaZona: zonaGudang.namaZona,
          })
          .from(lokasiGudang)
          .leftJoin(zonaGudang, eq(lokasiGudang.zonaId, zonaGudang.id))
          .where(inArray(lokasiGudang.gudangId, warehouseIds))
          .orderBy(asc(lokasiGudang.kodeLokasi), asc(lokasiGudang.id)),

        db
          .select({
            id: zonaGudang.id,
            gudangId: zonaGudang.gudangId,
            kodeZona: zonaGudang.kodeZona,
            namaZona: zonaGudang.namaZona,
            kapasitasMaksUnit: zonaGudang.kapasitasMaksUnit,
            kapasitasMaksSlot: zonaGudang.kapasitasMaksSlot,
          })
          .from(zonaGudang)
          .where(inArray(zonaGudang.gudangId, warehouseIds))
          .orderBy(asc(zonaGudang.kodeZona), asc(zonaGudang.id)),

        db
          .select({
            lokasiId: stokGudang.lokasiId,
            stockedItems: sql<number>`COUNT(*) FILTER (WHERE ${stokGudang.sisaStok} > 0)::int`,
            totalUnits: sql<string>`COALESCE(SUM(${stokGudang.sisaStok}), 0)::numeric(14,2)::text`,
          })
          .from(stokGudang)
          .where(
            and(
              inArray(stokGudang.gudangId, warehouseIds),
              sql`${stokGudang.lokasiId} IS NOT NULL`
            )
          )
          .groupBy(stokGudang.lokasiId),

        db
          .select({
            gudangId: transferStok.sourceGudangId,
            count: sql<number>`count(*)::int`,
          })
          .from(transferStok)
          .where(
            and(
              eq(transferStok.status, "DALAM_PERJALANAN"),
              inArray(transferStok.sourceGudangId, warehouseIds)
            )
          )
          .groupBy(transferStok.sourceGudangId),

        db
          .select({
            gudangId: transferStok.destGudangId,
            count: sql<number>`count(*)::int`,
          })
          .from(transferStok)
          .where(
            and(
              eq(transferStok.status, "DALAM_PERJALANAN"),
              inArray(transferStok.destGudangId, warehouseIds)
            )
          )
          .groupBy(transferStok.destGudangId),
      ]);

      for (const s of stockAggRows) {
        stockByGudang.set(s.gudangId, s);
      }
      for (const t of transferOutRows) {
        transferOutByGudang.set(t.gudangId, t.count);
      }
      for (const t of transferInRows) {
        transferInByGudang.set(t.gudangId, t.count);
      }

      const locStockMap = new Map<
        number,
        { stockedItems: number; totalUnits: string }
      >();
      for (const row of stockByLocationRows) {
        if (row.lokasiId !== null) {
          locStockMap.set(row.lokasiId, {
            stockedItems: row.stockedItems,
            totalUnits: row.totalUnits,
          });
        }
      }

      const zoneStatsMap = new Map<
        number,
        { totalLokasi: number; lokasiTerisi: number; totalUnits: number }
      >();

      for (const loc of locationRows) {
        totalLokasiByGudang.set(
          loc.gudangId,
          (totalLokasiByGudang.get(loc.gudangId) ?? 0) + 1
        );
        const st = locStockMap.get(loc.id);
        const stockedItems = st?.stockedItems ?? 0;
        const totalUnitsStr = st?.totalUnits ?? "0.00";
        const isOccupied = stockedItems > 0;

        const locList = locationsByGudang.get(loc.gudangId) ?? [];
        locList.push({
          id: loc.id,
          kodeLokasi: loc.kodeLokasi,
          namaLokasi: loc.namaLokasi,
          zonaId: loc.zonaId,
          namaZona: loc.namaZona,
          jumlahBarangBerstok: stockedItems,
          totalKuantitasUnit: totalUnitsStr,
          isOccupied,
        });
        locationsByGudang.set(loc.gudangId, locList);

        if (loc.zonaId !== null) {
          const zs = zoneStatsMap.get(loc.zonaId) ?? {
            totalLokasi: 0,
            lokasiTerisi: 0,
            totalUnits: 0,
          };
          zs.totalLokasi += 1;
          if (isOccupied) zs.lokasiTerisi += 1;
          zs.totalUnits += Number(totalUnitsStr);
          zoneStatsMap.set(loc.zonaId, zs);
        }
      }

      for (const z of zoneRows) {
        const zs = zoneStatsMap.get(z.id) ?? {
          totalLokasi: 0,
          lokasiTerisi: 0,
          totalUnits: 0,
        };
        const zList = zonesByGudang.get(z.gudangId) ?? [];
        zList.push({
          id: z.id,
          kodeZona: z.kodeZona,
          namaZona: z.namaZona,
          lokasiTerisi: zs.lokasiTerisi,
          totalLokasi: zs.totalLokasi,
          totalKuantitasUnit: zs.totalUnits.toFixed(2),
          utilisasiKapasitasPct: computeUtilizationPct(
            zs.totalUnits,
            z.kapasitasMaksUnit,
            zs.lokasiTerisi,
            z.kapasitasMaksSlot,
            zs.totalLokasi
          ),
        });
        zonesByGudang.set(z.gudangId, zList);
      }
    }

    const allRows: GudangReportRow[] = warehouses.map((w) => {
      const st = stockByGudang.get(w.id);
      const stockedItems = st?.stockedItems ?? 0;
      const totalUnitsStr = st?.totalUnits ?? "0.00";
      const lokasiTerisi = st?.occupiedLokasi ?? 0;
      const totalLokasi = totalLokasiByGudang.get(w.id) ?? 0;
      const row: GudangReportRow = {
        gudangId: w.id,
        kodeGudang: w.kodeGudang,
        namaGudang: w.namaGudang,
        kodeDanNamaGudang: `${w.kodeGudang} — ${w.namaGudang}`,
        isDefault: w.isDefault,
        isArchived: w.isArchived,
        jumlahBarangBerstok: stockedItems,
        totalKuantitasUnit: totalUnitsStr,
        lokasiTerisi,
        totalLokasi,
        utilisasiKapasitasPct: computeUtilizationPct(
          Number(totalUnitsStr),
          w.kapasitasMaksUnit,
          lokasiTerisi,
          w.kapasitasMaksSlot,
          totalLokasi
        ),
        transferKeluarDalamPerjalanan: transferOutByGudang.get(w.id) ?? 0,
        transferMasukDalamPerjalanan: transferInByGudang.get(w.id) ?? 0,
        zones: zonesByGudang.get(w.id) ?? [],
        locations: locationsByGudang.get(w.id) ?? [],
      };
      if (auth.includeValuation) {
        row.totalValuasiStok = st?.totalValue ?? "0.00";
      }
      return row;
    });

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: "laporan-gudang",
        sheetName: "Laporan Gudang",
        title: "Laporan Gudang",
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: GUDANG_REPORT_COLUMNS,
        totalCount: allRows.length,
        rows: allRows,
      });
    }

    const total = allRows.length;
    const pagedItems = allRows.slice(offset, offset + pageSize);

    const summary: Record<string, string | number> = {
      totalGudang: total,
      totalBarangBerstok: allRows.reduce((acc, r) => acc + r.jumlahBarangBerstok, 0),
      totalKuantitasUnit: allRows
        .reduce((acc, r) => acc + Number(r.totalKuantitasUnit), 0)
        .toFixed(2),
      totalTransferDalamPerjalanan: allRows.reduce(
        (acc, r) => acc + r.transferKeluarDalamPerjalanan,
        0
      ),
    };
    if (auth.includeValuation) {
      summary.totalValuasiStok = allRows
        .reduce((acc, r) => acc + Number(r.totalValuasiStok ?? "0"), 0)
        .toFixed(2);
    }

    return NextResponse.json({
      items: pagedItems,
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
