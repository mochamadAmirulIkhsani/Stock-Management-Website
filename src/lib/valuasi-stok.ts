import { and, asc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  barang,
  gudang,
  kategori,
  merek,
  satuan,
  stokGudang,
} from "@/db/schema";
import { escapeIlike } from "@/lib/sql-utils";
import {
  divValueCentsByQtyCentsToUnitCostMicro,
  formatCentsBigIntToDecimal,
  formatMicroToUnitCost,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
  type ValuasiGlobalRow,
  type ValuasiPerGudangRow,
  type ValuasiStokResponse,
  type ValuasiWarehouseBreakdown,
} from "@/lib/valuasi-stok-constants";

export interface ListValuasiStokParams {
  gudangId?: number;
  asOf?: Date | null;
  asOfRaw?: string | null;
  kategoriId?: number;
  merekId?: number;
  onlyUnsetCost?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
}

type RawSnapshotRow = {
  gudang_id: number;
  kode_gudang: string;
  nama_gudang: string;
  barang_id: number;
  sisa_stok: string;
  biaya_rata_rata: string;
  nilai_persediaan: string;
};

export async function listValuasiStok(
  params: ListValuasiStokParams = {},
  db: AppDatabase = getDb()
): Promise<ValuasiStokResponse> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
  const mode: "global" | "per_gudang" = params.gudangId ? "per_gudang" : "global";

  // 1. Query active barang matching kategoriId / merekId / q
  const barangConditions: SQL[] = [eq(barang.isArchived, false)];
  if (params.kategoriId) {
    barangConditions.push(eq(barang.kategoriId, params.kategoriId));
  }
  if (params.merekId) {
    barangConditions.push(eq(barang.merekId, params.merekId));
  }
  const trimmedQ = params.q?.trim();
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    barangConditions.push(
      or(ilike(barang.kodeSku, pattern), ilike(barang.namaBarang, pattern))!
    );
  }

  const barangRows = await db
    .select({
      id: barang.id,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      kategoriName: kategori.name,
      merekName: merek.name,
      satuanName: satuan.name,
    })
    .from(barang)
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
    .leftJoin(merek, eq(barang.merekId, merek.id))
    .where(and(...barangConditions))
    .orderBy(asc(barang.namaBarang), asc(barang.id));

  if (barangRows.length === 0) {
    return {
      mode,
      asOf: params.asOfRaw ?? null,
      summary: {
        totalNilaiPersediaan: "0.00",
        totalBarangBernilai: 0,
        totalBiayaBelumDiatur: 0,
        totalUnitStok: "0.00",
      },
      items: [],
      total: 0,
      page,
      pageSize,
      totalPages: 1,
    };
  }

  const barangIds = barangRows.map((b) => b.id);

  // 2. Load per-(gudang, barang) stock & valuation either live (stok_gudang) or as-of-date (mutasi_stok snapshot)
  let snapshotRows: RawSnapshotRow[];

  if (params.asOf) {
    const asOfIso = params.asOf.toISOString();
    const gudangFilterSql = params.gudangId
      ? sql`AND m.gudang_id = ${params.gudangId}`
      : sql``;
    const res = await db.execute<RawSnapshotRow>(sql`
      SELECT
        snap.gudang_id,
        g.kode_gudang,
        g.nama_gudang,
        snap.barang_id,
        snap.resulting_balance::text AS sisa_stok,
        COALESCE(snap.resulting_unit_cost, 0.0000)::numeric(18, 4)::text AS biaya_rata_rata,
        COALESCE(snap.resulting_total_value, 0.00)::numeric(18, 2)::text AS nilai_persediaan
      FROM (
        SELECT DISTINCT ON (m.gudang_id, m.barang_id)
          m.gudang_id,
          m.barang_id,
          m.resulting_balance,
          m.resulting_unit_cost,
          m.resulting_total_value
        FROM mutasi_stok m
        WHERE m.created_at <= ${asOfIso}::timestamptz
          AND m.barang_id IN (${sql.join(
            barangIds.map((id) => sql`${id}`),
            sql`, `
          )})
          ${gudangFilterSql}
        ORDER BY m.gudang_id ASC, m.barang_id ASC, m.created_at DESC, m.id DESC
      ) snap
      INNER JOIN gudang g ON g.id = snap.gudang_id
      ORDER BY g.is_default DESC, g.nama_gudang ASC, g.id ASC
    `);
    snapshotRows = res.rows;
  } else {
    const gudangConditions: SQL[] = [
      eq(gudang.isArchived, false),
      sql`${stokGudang.barangId} IN (${sql.join(
        barangIds.map((id) => sql`${id}`),
        sql`, `
      )})`,
    ];
    if (params.gudangId) {
      gudangConditions.push(eq(stokGudang.gudangId, params.gudangId));
    }

    const liveRows = await db
      .select({
        gudang_id: stokGudang.gudangId,
        kode_gudang: gudang.kodeGudang,
        nama_gudang: gudang.namaGudang,
        barang_id: stokGudang.barangId,
        sisa_stok: stokGudang.sisaStok,
        biaya_rata_rata: stokGudang.biayaRataRata,
        nilai_persediaan: stokGudang.nilaiPersediaan,
      })
      .from(stokGudang)
      .innerJoin(gudang, eq(stokGudang.gudangId, gudang.id))
      .where(and(...gudangConditions))
      .orderBy(asc(gudang.namaGudang), asc(gudang.id));

    snapshotRows = liveRows.map((r) => ({
      gudang_id: r.gudang_id,
      kode_gudang: r.kode_gudang,
      nama_gudang: r.nama_gudang,
      barang_id: r.barang_id,
      sisa_stok: String(r.sisa_stok),
      biaya_rata_rata: String(r.biaya_rata_rata),
      nilai_persediaan: String(r.nilai_persediaan),
    }));
  }

  const byBarangId = new Map<number, RawSnapshotRow[]>();
  for (const row of snapshotRows) {
    const list = byBarangId.get(row.barang_id) ?? [];
    list.push(row);
    byBarangId.set(row.barang_id, list);
  }

  let totalNilaiCents = 0n;
  let totalUnitCents = 0n;
  let totalBarangBernilai = 0;
  let totalBiayaBelumDiatur = 0;

  if (mode === "per_gudang") {
    const [targetGudang] = await db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
      })
      .from(gudang)
      .where(eq(gudang.id, params.gudangId!))
      .limit(1);

    const allRows: ValuasiPerGudangRow[] = [];
    for (const b of barangRows) {
      const snap = byBarangId.get(b.id)?.[0];
      const qtyCents = snap ? parseDecimalToCentsBigInt(snap.sisa_stok) : 0n;
      const unitCostMicro = snap
        ? parseUnitCostToMicro(snap.biaya_rata_rata)
        : 0n;
      const valCents = snap
        ? parseDecimalToCentsBigInt(snap.nilai_persediaan)
        : 0n;
      const isCostUnset = qtyCents > 0n && unitCostMicro === 0n;

      if (params.onlyUnsetCost && !isCostUnset) {
        continue;
      }

      totalNilaiCents += valCents;
      totalUnitCents += qtyCents;
      if (valCents > 0n) totalBarangBernilai++;
      if (isCostUnset) totalBiayaBelumDiatur++;

      allRows.push({
        gudangId: targetGudang?.id ?? params.gudangId!,
        kodeGudang: targetGudang?.kodeGudang ?? "-",
        namaGudang: targetGudang?.namaGudang ?? "-",
        barangId: b.id,
        kodeSku: b.kodeSku,
        namaBarang: b.namaBarang,
        kategoriName: b.kategoriName ?? null,
        merekName: b.merekName ?? null,
        satuanName: b.satuanName,
        sisaStok: formatCentsBigIntToDecimal(qtyCents),
        biayaRataRata: formatMicroToUnitCost(unitCostMicro),
        nilaiPersediaan: formatCentsBigIntToDecimal(valCents),
        isCostUnset,
      });
    }

    const total = allRows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const paged = allRows.slice((page - 1) * pageSize, page * pageSize);

    return {
      mode: "per_gudang",
      asOf: params.asOfRaw ?? null,
      summary: {
        totalNilaiPersediaan: formatCentsBigIntToDecimal(totalNilaiCents),
        totalBarangBernilai,
        totalBiayaBelumDiatur,
        totalUnitStok: formatCentsBigIntToDecimal(totalUnitCents),
      },
      items: paged,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  // Global mode
  const allGlobalRows: ValuasiGlobalRow[] = [];
  for (const b of barangRows) {
    const whSnaps = byBarangId.get(b.id) ?? [];
    let sumQtyCents = 0n;
    let sumValCents = 0n;
    let anyWhCostUnset = false;

    const warehouses: ValuasiWarehouseBreakdown[] = [];
    for (const s of whSnaps) {
      const qtyCents = parseDecimalToCentsBigInt(s.sisa_stok);
      const unitCostMicro = parseUnitCostToMicro(s.biaya_rata_rata);
      const valCents = parseDecimalToCentsBigInt(s.nilai_persediaan);
      const whUnset = qtyCents > 0n && unitCostMicro === 0n;
      if (whUnset) anyWhCostUnset = true;

      sumQtyCents += qtyCents;
      sumValCents += valCents;

      if (qtyCents > 0n || valCents > 0n) {
        warehouses.push({
          gudangId: s.gudang_id,
          kodeGudang: s.kode_gudang,
          namaGudang: s.nama_gudang,
          sisaStok: formatCentsBigIntToDecimal(qtyCents),
          biayaRataRata: formatMicroToUnitCost(unitCostMicro),
          nilaiPersediaan: formatCentsBigIntToDecimal(valCents),
          isCostUnset: whUnset,
        });
      }
    }

    const globalAvgMicro =
      sumQtyCents > 0n
        ? divValueCentsByQtyCentsToUnitCostMicro(sumValCents, sumQtyCents)
        : 0n;
    const isCostUnset =
      anyWhCostUnset || (sumQtyCents > 0n && globalAvgMicro === 0n);

    if (params.onlyUnsetCost && !isCostUnset) {
      continue;
    }

    totalNilaiCents += sumValCents;
    totalUnitCents += sumQtyCents;
    if (sumValCents > 0n) totalBarangBernilai++;
    if (isCostUnset) totalBiayaBelumDiatur++;

    allGlobalRows.push({
      barangId: b.id,
      kodeSku: b.kodeSku,
      namaBarang: b.namaBarang,
      kategoriName: b.kategoriName ?? null,
      merekName: b.merekName ?? null,
      satuanName: b.satuanName,
      sisaStok: formatCentsBigIntToDecimal(sumQtyCents),
      biayaRataRata: formatMicroToUnitCost(globalAvgMicro),
      nilaiPersediaan: formatCentsBigIntToDecimal(sumValCents),
      isCostUnset,
      warehouses,
    });
  }

  const total = allGlobalRows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const paged = allGlobalRows.slice((page - 1) * pageSize, page * pageSize);

  return {
    mode: "global",
    asOf: params.asOfRaw ?? null,
    summary: {
      totalNilaiPersediaan: formatCentsBigIntToDecimal(totalNilaiCents),
      totalBarangBernilai,
      totalBiayaBelumDiatur,
      totalUnitStok: formatCentsBigIntToDecimal(totalUnitCents),
    },
    items: paged,
    total,
    page,
    pageSize,
    totalPages,
  };
}
