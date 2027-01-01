import { and, asc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, gudang, kategori, merek, satuan, stokGudang } from "@/db/schema";
import { authErrorResponse } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  authorizeReportRequest,
  buildUniformReportExport,
  formatReportIdr,
  formatReportNumber,
  getWibTodayDateString,
  parseReportPagination,
  parseWibDateEnd,
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import { escapeIlike } from "@/lib/sql-utils";
import { formatUnitCostIdr } from "@/lib/valuasi-stok-constants";

export interface ValuasiStokReportRow {
  gudangId: number;
  gudangLabel: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  sisaStok: string;
  biayaRataRata: string;
  nilaiPersediaan: string;
  isCostUnset: boolean;
  statusBiaya: "Biaya Belum Diatur" | "Terhitung" | "Stok Kosong";
}

function computeStatusBiaya(
  sisaStok: string,
  biayaRataRata: string
): { isCostUnset: boolean; statusBiaya: ValuasiStokReportRow["statusBiaya"] } {
  const qty = Number(sisaStok);
  const cost = Number(biayaRataRata);
  if (qty <= 0) {
    return { isCostUnset: false, statusBiaya: "Stok Kosong" };
  }
  if (cost <= 0) {
    return { isCostUnset: true, statusBiaya: "Biaya Belum Diatur" };
  }
  return { isCostUnset: false, statusBiaya: "Terhitung" };
}

const VALUASI_COLUMNS: readonly ReportColumnDef<ValuasiStokReportRow>[] = [
  {
    key: "gudangLabel",
    header: "Gudang",
    pdfWidth: 95,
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
    pdfWidth: 120,
    exportValue: (r) => r.namaBarang,
  },
  {
    key: "kategoriName",
    header: "Kategori",
    pdfWidth: 65,
    exportValue: (r) => r.kategoriName ?? "-",
  },
  {
    key: "merekName",
    header: "Merek",
    pdfWidth: 60,
    exportValue: (r) => r.merekName ?? "-",
  },
  {
    key: "satuanName",
    header: "Satuan",
    pdfWidth: 42,
    exportValue: (r) => r.satuanName,
  },
  {
    key: "sisaStok",
    header: "Sisa Stok",
    pdfWidth: 55,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.sisaStok),
    pdfValue: (r) => formatReportNumber(r.sisaStok),
  },
  {
    key: "biayaRataRata",
    header: "Biaya Rata-Rata Satuan (IDR)",
    pdfWidth: 85,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.biayaRataRata),
    pdfValue: (r) => formatUnitCostIdr(r.biayaRataRata),
  },
  {
    key: "nilaiPersediaan",
    header: "Valuasi Stok (IDR)",
    pdfWidth: 90,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.nilaiPersediaan),
    pdfValue: (r) => formatReportIdr(r.nilaiPersediaan),
  },
  {
    key: "statusBiaya",
    header: "Status Biaya",
    pdfWidth: 75,
    exportValue: (r) => r.statusBiaya,
  },
];

type RawHistoricalRow = {
  gudang_id: number;
  kode_gudang: string;
  nama_gudang: string;
  barang_id: number;
  kode_sku: string;
  nama_barang: string;
  kategori_name: string | null;
  merek_name: string | null;
  satuan_name: string;
  sisa_stok: string;
  biaya_rata_rata: string;
  nilai_persediaan: string;
};

export async function GET(req: Request) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_valuasi:view");
    if (auth instanceof NextResponse) return auth;

    if (!auth.includeValuation) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Laporan Valuasi Stok memerlukan hak akses valuasi_stok:view.",
        },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const sp = url.searchParams;

    const todayWib = getWibTodayDateString();
    const rawAsOf = sp.get("asOfDate")?.trim() || todayWib;
    const asOfEnd = parseWibDateEnd(rawAsOf);
    if (!asOfEnd) {
      return NextResponse.json(
        { error: "Format tanggal acuan tidak valid (gunakan YYYY-MM-DD)." },
        { status: 400 }
      );
    }
    if (rawAsOf > todayWib) {
      return NextResponse.json(
        { error: "Tanggal acuan tidak boleh melebihi hari ini (WIB)." },
        { status: 400 }
      );
    }

    const isLive = rawAsOf === todayWib;

    const rawGudangId = sp.get("gudangId")?.trim() || "";
    const gudangId = rawGudangId ? parsePositiveIntId(rawGudangId) : null;
    if (rawGudangId && !gudangId) {
      return NextResponse.json(
        { error: "Parameter gudangId tidak valid." },
        { status: 400 }
      );
    }

    const rawKategoriId = sp.get("kategoriId")?.trim() || "";
    const kategoriId = rawKategoriId ? parsePositiveIntId(rawKategoriId) : null;
    if (rawKategoriId && !kategoriId) {
      return NextResponse.json(
        { error: "Parameter kategoriId tidak valid." },
        { status: 400 }
      );
    }

    const rawMerekId = sp.get("merekId")?.trim() || "";
    const merekId = rawMerekId ? parsePositiveIntId(rawMerekId) : null;
    if (rawMerekId && !merekId) {
      return NextResponse.json(
        { error: "Parameter merekId tidak valid." },
        { status: 400 }
      );
    }

    const onlyUnsetCost =
      sp.get("onlyUnsetCost") === "true" || sp.get("onlyUnsetCost") === "1";
    const q = sp.get("q")?.trim() || "";
    const { page, pageSize, offset } = parseReportPagination(sp);
    const db = getDb();

    if (isLive) {
      const conditions: SQL[] = [eq(barang.isArchived, false)];
      if (gudangId) {
        conditions.push(eq(stokGudang.gudangId, gudangId));
      } else {
        conditions.push(eq(gudang.isArchived, false));
      }
      if (kategoriId) conditions.push(eq(barang.kategoriId, kategoriId));
      if (merekId) conditions.push(eq(barang.merekId, merekId));
      if (q) {
        const pattern = `%${escapeIlike(q)}%`;
        conditions.push(
          or(ilike(barang.kodeSku, pattern), ilike(barang.namaBarang, pattern))!
        );
      }
      if (onlyUnsetCost) {
        conditions.push(
          sql`${stokGudang.sisaStok} > 0 AND ${stokGudang.biayaRataRata} = 0`
        );
      }

      const whereClause = and(...conditions);

      const [agg] = await db
        .select({
          total: sql<number>`count(*)::int`,
          totalSisaStok: sql<string>`COALESCE(SUM(${stokGudang.sisaStok}), 0)::numeric(14,2)::text`,
          totalValuasiIdr: sql<string>`COALESCE(SUM(${stokGudang.nilaiPersediaan}), 0)::numeric(18,2)::text`,
          jumlahBiayaBelumDiatur: sql<number>`COUNT(*) FILTER (WHERE ${stokGudang.sisaStok} > 0 AND ${stokGudang.biayaRataRata} = 0)::int`,
        })
        .from(stokGudang)
        .innerJoin(gudang, eq(stokGudang.gudangId, gudang.id))
        .innerJoin(barang, eq(stokGudang.barangId, barang.id))
        .where(whereClause);

      const total = agg?.total ?? 0;

      const fetchRows = async (
        batchOffset: number,
        batchLimit: number
      ): Promise<ValuasiStokReportRow[]> => {
        const rows = await db
          .select({
            gudangId: gudang.id,
            kodeGudang: gudang.kodeGudang,
            namaGudang: gudang.namaGudang,
            barangId: barang.id,
            kodeSku: barang.kodeSku,
            namaBarang: barang.namaBarang,
            kategoriName: kategori.name,
            merekName: merek.name,
            satuanName: satuan.name,
            sisaStok: stokGudang.sisaStok,
            biayaRataRata: stokGudang.biayaRataRata,
            nilaiPersediaan: stokGudang.nilaiPersediaan,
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

        return rows.map((r) => {
          const { isCostUnset, statusBiaya } = computeStatusBiaya(
            r.sisaStok,
            r.biayaRataRata
          );
          return {
            gudangId: r.gudangId,
            gudangLabel: `${r.kodeGudang} — ${r.namaGudang}`,
            barangId: r.barangId,
            kodeSku: r.kodeSku,
            namaBarang: r.namaBarang,
            kategoriName: r.kategoriName,
            merekName: r.merekName,
            satuanName: r.satuanName,
            sisaStok: r.sisaStok,
            biayaRataRata: r.biayaRataRata,
            nilaiPersediaan: r.nilaiPersediaan,
            isCostUnset,
            statusBiaya,
          };
        });
      };

      if (auth.format) {
        return buildUniformReportExport({
          format: auth.format,
          filenameBase: `laporan-valuasi-stok-${rawAsOf}`,
          sheetName: "Valuasi Stok",
          title: "Laporan Valuasi Stok",
          subtitle: `Tanggal Acuan: ${rawAsOf} WIB (Data Terkini)`,
          landscape: true,
          includeValuation: true,
          columns: VALUASI_COLUMNS,
          totalCount: total,
          fetchBatch: fetchRows,
        });
      }

      const items = await fetchRows(offset, pageSize);
      return NextResponse.json({
        asOfDate: rawAsOf,
        asOfMode: "live" as const,
        items,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
        summary: {
          totalBaris: total,
          totalSisaStok: agg?.totalSisaStok ?? "0.00",
          totalValuasiIdr: agg?.totalValuasiIdr ?? "0.00",
          jumlahBiayaBelumDiatur: agg?.jumlahBiayaBelumDiatur ?? 0,
        },
        meta: {
          canExport: auth.canExport,
          includeValuation: true,
        },
      });
    }

    // Historical As-of Date reconstruction from immutable mutasi_stok snapshots (ADR-0004)
    const asOfEndIso = asOfEnd.toISOString();
    const filterClauses: SQL[] = [sql`b.is_archived = false`];
    if (gudangId) filterClauses.push(sql`snap.gudang_id = ${gudangId}`);
    if (kategoriId) filterClauses.push(sql`b.kategori_id = ${kategoriId}`);
    if (merekId) filterClauses.push(sql`b.merek_id = ${merekId}`);
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      filterClauses.push(
        sql`(b.kode_sku ILIKE ${pattern} OR b.nama_barang ILIKE ${pattern})`
      );
    }
    if (onlyUnsetCost) {
      filterClauses.push(
        sql`snap.sisa_stok > 0 AND snap.biaya_rata_rata = 0`
      );
    }
    const whereSql = sql.join(filterClauses, sql` AND `);
    const gudangInnerFilter = gudangId
      ? sql`AND m.gudang_id = ${gudangId}`
      : sql``;

    const baseCte = sql`
      WITH snap AS (
        SELECT DISTINCT ON (m.gudang_id, m.barang_id)
          m.gudang_id,
          m.barang_id,
          m.resulting_balance AS sisa_stok,
          COALESCE(m.resulting_unit_cost, 0.0000)::numeric(18, 4) AS biaya_rata_rata,
          COALESCE(m.resulting_total_value, 0.00)::numeric(18, 2) AS nilai_persediaan
        FROM mutasi_stok m
        WHERE m.created_at <= ${asOfEndIso}::timestamptz
          ${gudangInnerFilter}
        ORDER BY m.gudang_id ASC, m.barang_id ASC, m.created_at DESC, m.id DESC
      )
    `;

    const aggRes = await db.execute<{
      total: number;
      total_sisa_stok: string;
      total_valuasi_idr: string;
      jumlah_biaya_belum_diatur: number;
    }>(sql`
      ${baseCte}
      SELECT
        count(*)::int AS total,
        COALESCE(SUM(snap.sisa_stok), 0)::numeric(14, 2)::text AS total_sisa_stok,
        COALESCE(SUM(snap.nilai_persediaan), 0)::numeric(18, 2)::text AS total_valuasi_idr,
        COUNT(*) FILTER (WHERE snap.sisa_stok > 0 AND snap.biaya_rata_rata = 0)::int AS jumlah_biaya_belum_diatur
      FROM snap
      INNER JOIN gudang g ON g.id = snap.gudang_id
      INNER JOIN barang b ON b.id = snap.barang_id
      WHERE ${whereSql}
    `);

    const aggRow = aggRes.rows[0];
    const total = aggRow?.total ?? 0;

    const fetchHistoricalRows = async (
      batchOffset: number,
      batchLimit: number
    ): Promise<ValuasiStokReportRow[]> => {
      const res = await db.execute<RawHistoricalRow>(sql`
        ${baseCte}
        SELECT
          g.id AS gudang_id,
          g.kode_gudang,
          g.nama_gudang,
          b.id AS barang_id,
          b.kode_sku,
          b.nama_barang,
          k.name AS kategori_name,
          mr.name AS merek_name,
          s.name AS satuan_name,
          snap.sisa_stok::numeric(14, 2)::text AS sisa_stok,
          snap.biaya_rata_rata::numeric(18, 4)::text AS biaya_rata_rata,
          snap.nilai_persediaan::numeric(18, 2)::text AS nilai_persediaan
        FROM snap
        INNER JOIN gudang g ON g.id = snap.gudang_id
        INNER JOIN barang b ON b.id = snap.barang_id
        INNER JOIN satuan s ON s.id = b.satuan_id
        LEFT JOIN kategori k ON k.id = b.kategori_id
        LEFT JOIN merek mr ON mr.id = b.merek_id
        WHERE ${whereSql}
        ORDER BY g.nama_gudang ASC, b.nama_barang ASC, g.id ASC, b.id ASC
        LIMIT ${batchLimit}
        OFFSET ${batchOffset}
      `);

      return res.rows.map((r) => {
        const { isCostUnset, statusBiaya } = computeStatusBiaya(
          r.sisa_stok,
          r.biaya_rata_rata
        );
        return {
          gudangId: r.gudang_id,
          gudangLabel: `${r.kode_gudang} — ${r.nama_gudang}`,
          barangId: r.barang_id,
          kodeSku: r.kode_sku,
          namaBarang: r.nama_barang,
          kategoriName: r.kategori_name,
          merekName: r.merek_name,
          satuanName: r.satuan_name,
          sisaStok: r.sisa_stok,
          biayaRataRata: r.biaya_rata_rata,
          nilaiPersediaan: r.nilai_persediaan,
          isCostUnset,
          statusBiaya,
        };
      });
    };

    if (auth.format) {
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: `laporan-valuasi-stok-${rawAsOf}`,
        sheetName: "Valuasi Stok",
        title: "Laporan Valuasi Stok",
        subtitle: `Tanggal Acuan: ${rawAsOf} WIB (Snapshot Historis)`,
        landscape: true,
        includeValuation: true,
        columns: VALUASI_COLUMNS,
        totalCount: total,
        fetchBatch: fetchHistoricalRows,
      });
    }

    const items = await fetchHistoricalRows(offset, pageSize);
    return NextResponse.json({
      asOfDate: rawAsOf,
      asOfMode: "historical" as const,
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      summary: {
        totalBaris: total,
        totalSisaStok: aggRow?.total_sisa_stok ?? "0.00",
        totalValuasiIdr: aggRow?.total_valuasi_idr ?? "0.00",
        jumlahBiayaBelumDiatur: aggRow?.jumlah_biaya_belum_diatur ?? 0,
      },
      meta: {
        canExport: auth.canExport,
        includeValuation: true,
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
