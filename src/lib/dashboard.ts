import { and, asc, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  barang,
  gudang,
  mutasiStok,
  pemasok,
  persetujuanRequests,
  pesananPembelian,
  satuan,
  stokGudang,
  transferStok,
  users,
} from "@/db/schema";
import { hasPermission, type SessionUser } from "@/lib/auth";
import type {
  DashboardAdaptiveKpi,
  DashboardCapacityBar,
  DashboardData,
  DashboardInTransitTransfersSummary,
  DashboardPendingApprovalsSummary,
  DashboardSecondaryChart,
  DashboardStockTrend,
  DashboardTrendDays,
  DashboardTrendPoint,
  DashboardUpcomingPoSummary,
  DashboardValuationGudangBar,
  DashboardValuationKategoriBar,
  DashboardWarehouseOption,
  LatestMutasiItem,
  LowStockBarangItem,
} from "@/lib/dashboard-types";
import { listGudangWithCapacity } from "@/lib/gudang";
import { parseDecimalToCents } from "@/lib/mutasi-stok";
import type {
  ApprovalDocumentType,
  ApprovalDomain,
} from "@/lib/persetujuan-constants";
import type { PoStatus } from "@/lib/pesanan-pembelian-constants";

export * from "@/lib/dashboard-types";

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ID_SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

export class DashboardError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DashboardError";
    this.status = status;
  }
}

export function getStartOfJakartaDay(now: Date = new Date()): Date {
  const jakartaMs = now.getTime() + JAKARTA_OFFSET_MS;
  const jakartaDate = new Date(jakartaMs);
  const startOfJakartaMs =
    Date.UTC(
      jakartaDate.getUTCFullYear(),
      jakartaDate.getUTCMonth(),
      jakartaDate.getUTCDate()
    ) - JAKARTA_OFFSET_MS;
  return new Date(startOfJakartaMs);
}

export function formatJakartaDateKey(date: Date): string {
  const jakarta = new Date(date.getTime() + JAKARTA_OFFSET_MS);
  const y = jakarta.getUTCFullYear();
  const m = String(jakarta.getUTCMonth() + 1).padStart(2, "0");
  const d = String(jakarta.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatJakartaShortLabel(date: Date): string {
  const jakarta = new Date(date.getTime() + JAKARTA_OFFSET_MS);
  const d = jakarta.getUTCDate();
  const month = ID_SHORT_MONTHS[jakarta.getUTCMonth()] ?? "";
  return `${d} ${month}`;
}

export interface DashboardQueryOptions {
  gudangId?: number | null;
  trendDays?: DashboardTrendDays;
  user?: Pick<SessionUser, "roleSlug" | "isSuperAdmin" | "permissions"> | null;
  now?: Date;
}

export async function getDashboardData(
  db: AppDatabase,
  options: DashboardQueryOptions = {}
): Promise<DashboardData> {
  const now = options.now ?? new Date();
  const selectedGudangId = options.gudangId ?? null;
  const trendDays: DashboardTrendDays = options.trendDays === 30 ? 30 : 7;
  const user = options.user ?? null;

  const canViewValuation = user ? hasPermission(user, "valuasi_stok:view") : false;
  const canViewApprovals = user ? hasPermission(user, "persetujuan:view") : false;
  const canViewTransfer = user ? hasPermission(user, "transfer_stok:view") : false;
  const canViewPo = user ? hasPermission(user, "pesanan_pembelian:view") : false;

  const startOfToday = getStartOfJakartaDay(now);
  const trendStart = new Date(startOfToday.getTime() - (trendDays - 1) * DAY_MS);

  // 1. Active warehouses list & optional gudangId validation
  const warehouses: DashboardWarehouseOption[] = await db
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      namaGudang: gudang.namaGudang,
      isDefault: gudang.isDefault,
    })
    .from(gudang)
    .where(eq(gudang.isArchived, false))
    .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id));

  if (
    selectedGudangId !== null &&
    !warehouses.some((w) => w.id === selectedGudangId)
  ) {
    throw new DashboardError(
      "Gudang tidak ditemukan atau sudah diarsipkan.",
      404
    );
  }

  // 2. Core stock counts & top 10 low/out-of-stock items
  let totalActiveBarang = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let lowStockItems: LowStockBarangItem[] = [];

  if (selectedGudangId === null) {
    const [[barangCountsRow], lowStockRows] = await Promise.all([
      db
        .select({
          totalActiveBarang: sql<number>`COUNT(*)::int`,
          lowStockCount: sql<number>`COUNT(*) FILTER (WHERE ${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum})::int`,
          outOfStockCount: sql<number>`COUNT(*) FILTER (WHERE ${barang.sisaStok} <= 0)::int`,
        })
        .from(barang)
        .where(eq(barang.isArchived, false)),
      db
        .select({
          id: barang.id,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          satuanName: satuan.name,
          sisaStok: barang.sisaStok,
          stokMinimum: barang.stokMinimum,
        })
        .from(barang)
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .where(
          and(eq(barang.isArchived, false), lte(barang.sisaStok, barang.stokMinimum))
        )
        .orderBy(asc(barang.sisaStok), asc(barang.namaBarang), asc(barang.id))
        .limit(10),
    ]);

    totalActiveBarang = barangCountsRow?.totalActiveBarang ?? 0;
    lowStockCount = barangCountsRow?.lowStockCount ?? 0;
    outOfStockCount = barangCountsRow?.outOfStockCount ?? 0;
    lowStockItems = lowStockRows.map((row) => ({
      ...row,
      status: parseDecimalToCents(row.sisaStok) <= 0 ? "HABIS" : "MENIPIS",
    }));
  } else {
    const [[warehouseCountsRow], lowStockRows] = await Promise.all([
      db
        .select({
          totalActiveBarang: sql<number>`COUNT(*)::int`,
          lowStockCount: sql<number>`COUNT(*) FILTER (WHERE ${stokGudang.sisaStok} > 0 AND ${stokGudang.stokMinimum} IS NOT NULL AND ${stokGudang.sisaStok} <= ${stokGudang.stokMinimum})::int`,
          outOfStockCount: sql<number>`COUNT(*) FILTER (WHERE ${stokGudang.sisaStok} <= 0)::int`,
        })
        .from(stokGudang)
        .innerJoin(barang, eq(stokGudang.barangId, barang.id))
        .where(
          and(
            eq(stokGudang.gudangId, selectedGudangId),
            eq(barang.isArchived, false)
          )
        ),
      db
        .select({
          id: barang.id,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          satuanName: satuan.name,
          sisaStok: stokGudang.sisaStok,
          stokMinimum: sql<string>`COALESCE(${stokGudang.stokMinimum}, 0)::numeric(12,2)::text`,
        })
        .from(stokGudang)
        .innerJoin(barang, eq(stokGudang.barangId, barang.id))
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .where(
          and(
            eq(stokGudang.gudangId, selectedGudangId),
            eq(barang.isArchived, false),
            or(
              lte(stokGudang.sisaStok, "0"),
              and(
                sql`${stokGudang.stokMinimum} IS NOT NULL`,
                lte(stokGudang.sisaStok, stokGudang.stokMinimum)
              )
            )
          )
        )
        .orderBy(asc(stokGudang.sisaStok), asc(barang.namaBarang), asc(barang.id))
        .limit(10),
    ]);

    totalActiveBarang = warehouseCountsRow?.totalActiveBarang ?? 0;
    lowStockCount = warehouseCountsRow?.lowStockCount ?? 0;
    outOfStockCount = warehouseCountsRow?.outOfStockCount ?? 0;
    lowStockItems = lowStockRows.map((row) => ({
      ...row,
      status: parseDecimalToCents(row.sisaStok) <= 0 ? "HABIS" : "MENIPIS",
    }));
  }

  // 3. Today's mutasi (WIB), 10 latest mutasi, and trend buckets
  const todayWhere = [
    gte(mutasiStok.createdAt, startOfToday),
    inArray(mutasiStok.type, ["MASUK", "KELUAR"]),
  ];
  const latestWhere = [];
  if (selectedGudangId !== null) {
    todayWhere.push(eq(mutasiStok.gudangId, selectedGudangId));
    latestWhere.push(eq(mutasiStok.gudangId, selectedGudangId));
  }

  const trendGudangSql =
    selectedGudangId !== null ? sql`AND gudang_id = ${selectedGudangId}` : sql``;

  const [[todayMutasiRow], latestMutasiRows, trendAggRes] = await Promise.all([
    db
      .select({
        todayMasukCount: sql<number>`COUNT(*) FILTER (WHERE ${mutasiStok.type} = 'MASUK')::int`,
        todayKeluarCount: sql<number>`COUNT(*) FILTER (WHERE ${mutasiStok.type} = 'KELUAR')::int`,
        todayMasukTotal: sql<string>`COALESCE(SUM(${mutasiStok.quantityDelta}) FILTER (WHERE ${mutasiStok.type} = 'MASUK'), 0)::numeric(12,2)::text`,
        todayKeluarTotal: sql<string>`COALESCE(SUM(ABS(${mutasiStok.quantityDelta})) FILTER (WHERE ${mutasiStok.type} = 'KELUAR'), 0)::numeric(12,2)::text`,
      })
      .from(mutasiStok)
      .where(and(...todayWhere)),
    db
      .select({
        id: mutasiStok.id,
        barangId: mutasiStok.barangId,
        gudangId: mutasiStok.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        type: mutasiStok.type,
        quantityDelta: mutasiStok.quantityDelta,
        resultingBalance: mutasiStok.resultingBalance,
        documentNumber: mutasiStok.documentNumber,
        note: mutasiStok.note,
        dibuatOlehUsername: users.username,
        createdAt: mutasiStok.createdAt,
      })
      .from(mutasiStok)
      .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
      .innerJoin(gudang, eq(mutasiStok.gudangId, gudang.id))
      .where(latestWhere.length > 0 ? and(...latestWhere) : undefined)
      .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
      .limit(10),
    db.execute<{
      day_key: string;
      masuk_total: string;
      keluar_total: string;
      masuk_count: number;
      keluar_count: number;
    }>(sql`
      SELECT
        TO_CHAR(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS day_key,
        COALESCE(SUM(quantity_delta) FILTER (WHERE type = 'MASUK'), 0)::numeric(12,2)::text AS masuk_total,
        COALESCE(SUM(ABS(quantity_delta)) FILTER (WHERE type = 'KELUAR'), 0)::numeric(12,2)::text AS keluar_total,
        COUNT(*) FILTER (WHERE type = 'MASUK')::int AS masuk_count,
        COUNT(*) FILTER (WHERE type = 'KELUAR')::int AS keluar_count
      FROM mutasi_stok
      WHERE created_at >= ${trendStart}
        AND type IN ('MASUK', 'KELUAR')
        ${trendGudangSql}
      GROUP BY day_key
      ORDER BY day_key ASC
    `),
  ]);

  const trendMap = new Map(trendAggRes.rows.map((r) => [r.day_key, r]));
  const trendPoints: DashboardTrendPoint[] = [];
  for (let i = 0; i < trendDays; i++) {
    const bucketDate = new Date(trendStart.getTime() + i * DAY_MS);
    const key = formatJakartaDateKey(bucketDate);
    const row = trendMap.get(key);
    trendPoints.push({
      date: key,
      label: formatJakartaShortLabel(bucketDate),
      masukTotal: row?.masuk_total ?? "0.00",
      keluarTotal: row?.keluar_total ?? "0.00",
      masukCount: row?.masuk_count ?? 0,
      keluarCount: row?.keluar_count ?? 0,
    });
  }
  const stockTrend: DashboardStockTrend = {
    days: trendDays,
    points: trendPoints,
  };

  // 4. Permission-filtered highlight panels + adaptive 4th KPI & 2nd chart
  const [
    pendingApprovals,
    inTransitTransfers,
    upcomingPurchaseOrders,
    valuationBundle,
    capacityBars,
  ] = await Promise.all([
    canViewApprovals
      ? loadPendingApprovals(db, selectedGudangId)
      : Promise.resolve(null),
    canViewTransfer
      ? loadInTransitTransfers(db, selectedGudangId)
      : Promise.resolve(null),
    canViewPo
      ? loadUpcomingPurchaseOrders(db, selectedGudangId, startOfToday)
      : Promise.resolve(null),
    canViewValuation
      ? loadValuationSummaryAndCharts(db, selectedGudangId)
      : Promise.resolve(null),
    !canViewValuation
      ? loadCapacityBars(db, selectedGudangId)
      : Promise.resolve(null),
  ]);

  let adaptiveKpi: DashboardAdaptiveKpi;
  if (canViewValuation && valuationBundle) {
    adaptiveKpi = {
      kind: "VALUASI",
      totalValuasiStok: valuationBundle.totalValuasiStok,
      unvaluedItemCount: valuationBundle.unvaluedItemCount,
    };
  } else if (canViewTransfer && inTransitTransfers) {
    adaptiveKpi = {
      kind: "TRANSFER_DALAM_PERJALANAN",
      inTransitCount: inTransitTransfers.totalCount,
    };
  } else if (canViewPo && upcomingPurchaseOrders) {
    adaptiveKpi = {
      kind: "PESANAN_PEMBELIAN_AKTIF",
      activePoCount: upcomingPurchaseOrders.totalCount,
      overduePoCount: upcomingPurchaseOrders.overdueCount,
    };
  } else {
    adaptiveKpi = {
      kind: "RINGKASAN_GUDANG",
      activeGudangCount: warehouses.length,
    };
  }

  const secondaryChart: DashboardSecondaryChart =
    canViewValuation && valuationBundle
      ? {
          kind: "VALUASI_DISTRIBUSI",
          byGudang: valuationBundle.byGudang,
          byKategori: valuationBundle.byKategori,
        }
      : {
          kind: "UTILISASI_KAPASITAS",
          warehouses: capacityBars ?? [],
        };

  const latestMutasi: LatestMutasiItem[] = latestMutasiRows;

  return {
    selectedGudangId,
    trendDays,
    warehouses,
    metrics: {
      totalActiveBarang,
      lowStockCount,
      outOfStockCount,
      todayMasukCount: todayMutasiRow?.todayMasukCount ?? 0,
      todayKeluarCount: todayMutasiRow?.todayKeluarCount ?? 0,
      todayMasukTotal: todayMutasiRow?.todayMasukTotal ?? "0.00",
      todayKeluarTotal: todayMutasiRow?.todayKeluarTotal ?? "0.00",
    },
    adaptiveKpi,
    stockTrend,
    secondaryChart,
    lowStockItems,
    latestMutasi,
    pendingApprovals,
    inTransitTransfers,
    upcomingPurchaseOrders,
  };
}

async function loadValuationSummaryAndCharts(
  db: AppDatabase,
  gudangId: number | null
): Promise<{
  totalValuasiStok: string;
  unvaluedItemCount: number;
  byGudang: DashboardValuationGudangBar[];
  byKategori: DashboardValuationKategoriBar[];
}> {
  const gudangFilterSql =
    gudangId !== null ? sql`AND sg.gudang_id = ${gudangId}` : sql``;
  const gudangTableFilterSql =
    gudangId !== null ? sql`AND g.id = ${gudangId}` : sql``;

  const [summaryRes, byGudangRes, byKategoriRes] = await Promise.all([
    db.execute<{ total_value: string; unvalued_count: number }>(sql`
      SELECT
        COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN sg.nilai_persediaan ELSE 0 END), 0)::numeric(18,2)::text AS total_value,
        COUNT(*) FILTER (WHERE sg.sisa_stok > 0 AND sg.biaya_rata_rata <= 0)::int AS unvalued_count
      FROM stok_gudang sg
      JOIN barang b ON b.id = sg.barang_id AND b.is_archived = false
      JOIN gudang g ON g.id = sg.gudang_id AND g.is_archived = false
      WHERE 1 = 1 ${gudangFilterSql}
    `),
    db.execute<{
      gudang_id: number;
      kode_gudang: string;
      nama_gudang: string;
      total_value: string;
    }>(sql`
      SELECT
        g.id AS gudang_id,
        g.kode_gudang,
        g.nama_gudang,
        COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN sg.nilai_persediaan ELSE 0 END), 0)::numeric(18,2)::text AS total_value
      FROM gudang g
      LEFT JOIN stok_gudang sg ON sg.gudang_id = g.id
      LEFT JOIN barang b ON b.id = sg.barang_id AND b.is_archived = false
      WHERE g.is_archived = false
        ${gudangTableFilterSql}
      GROUP BY g.id, g.kode_gudang, g.nama_gudang
      ORDER BY COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN sg.nilai_persediaan ELSE 0 END), 0) DESC, g.nama_gudang ASC
    `),
    db.execute<{
      kategori_id: number | null;
      label: string;
      total_value: string;
    }>(sql`
      SELECT
        b.kategori_id,
        COALESCE(k.name, 'Tanpa Kategori') AS label,
        COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN sg.nilai_persediaan ELSE 0 END), 0)::numeric(18,2)::text AS total_value
      FROM stok_gudang sg
      JOIN barang b ON b.id = sg.barang_id AND b.is_archived = false
      JOIN gudang g ON g.id = sg.gudang_id AND g.is_archived = false
      LEFT JOIN kategori k ON k.id = b.kategori_id
      WHERE sg.nilai_persediaan > 0 ${gudangFilterSql}
      GROUP BY b.kategori_id, COALESCE(k.name, 'Tanpa Kategori')
      ORDER BY SUM(sg.nilai_persediaan) DESC, label ASC
    `),
  ]);

  const totalValuasiStok = summaryRes.rows[0]?.total_value ?? "0.00";
  const unvaluedItemCount = summaryRes.rows[0]?.unvalued_count ?? 0;
  const grandTotalNum = Number(totalValuasiStok);

  const byGudang: DashboardValuationGudangBar[] = byGudangRes.rows.map((r) => {
    const val = Number(r.total_value);
    return {
      gudangId: r.gudang_id,
      kodeGudang: r.kode_gudang,
      namaGudang: r.nama_gudang,
      totalValue: r.total_value,
      percentage:
        grandTotalNum > 0 ? Math.round((val / grandTotalNum) * 1000) / 10 : 0,
    };
  });

  const rawKat = byKategoriRes.rows;
  let byKategori: DashboardValuationKategoriBar[];
  if (rawKat.length <= 8) {
    byKategori = rawKat.map((r) => {
      const val = Number(r.total_value);
      return {
        kategoriId: r.kategori_id,
        label: r.label,
        totalValue: r.total_value,
        percentage:
          grandTotalNum > 0 ? Math.round((val / grandTotalNum) * 1000) / 10 : 0,
      };
    });
  } else {
    const top7 = rawKat.slice(0, 7).map((r) => {
      const val = Number(r.total_value);
      return {
        kategoriId: r.kategori_id,
        label: r.label,
        totalValue: r.total_value,
        percentage:
          grandTotalNum > 0 ? Math.round((val / grandTotalNum) * 1000) / 10 : 0,
      };
    });
    const restSum = rawKat
      .slice(7)
      .reduce((acc, r) => acc + Number(r.total_value), 0);
    top7.push({
      kategoriId: null,
      label: "Lainnya",
      totalValue: restSum.toFixed(2),
      percentage:
        grandTotalNum > 0 ? Math.round((restSum / grandTotalNum) * 1000) / 10 : 0,
    });
    byKategori = top7;
  }

  return { totalValuasiStok, unvaluedItemCount, byGudang, byKategori };
}

async function loadCapacityBars(
  db: AppDatabase,
  gudangId: number | null
): Promise<DashboardCapacityBar[]> {
  const { items } = await listGudangWithCapacity(db, { archived: "false" });
  const filtered =
    gudangId !== null ? items.filter((g) => g.id === gudangId) : items;

  return filtered.map((g) => {
    let effectivePct: number | null = null;
    let basis: "UNIT" | "LOKASI" | "UNCONFIGURED" = "UNCONFIGURED";
    if (g.unitUtilization.pct !== null) {
      effectivePct = g.unitUtilization.pct;
      basis = "UNIT";
    } else if (g.slotUtilization.pct !== null) {
      effectivePct = g.slotUtilization.pct;
      basis = "LOKASI";
    }

    return {
      gudangId: g.id,
      kodeGudang: g.kodeGudang,
      namaGudang: g.namaGudang,
      totalUnits: g.totalUnits,
      maxUnits: g.kapasitasMaksUnit,
      unitPct: g.unitUtilization.pct,
      occupiedLocations: g.occupiedSlots,
      totalLocations: g.slotUtilization.max,
      locationPct: g.slotUtilization.pct,
      effectivePct,
      basis,
      status: g.overallCapacityStatus,
    };
  });
}

async function loadPendingApprovals(
  db: AppDatabase,
  gudangId: number | null
): Promise<DashboardPendingApprovalsSummary> {
  const whereConditions = [eq(persetujuanRequests.status, "MENUNGGU")];
  if (gudangId !== null) {
    whereConditions.push(eq(persetujuanRequests.gudangId, gudangId));
  }
  const whereClause = and(...whereConditions);

  const [[countsRow], rows] = await Promise.all([
    db
      .select({
        totalCount: sql<number>`COUNT(*)::int`,
        inventoryCount: sql<number>`COUNT(*) FILTER (WHERE ${persetujuanRequests.domain} = 'INVENTARIS')::int`,
        purchasingCount: sql<number>`COUNT(*) FILTER (WHERE ${persetujuanRequests.domain} = 'PEMBELIAN')::int`,
      })
      .from(persetujuanRequests)
      .where(whereClause),
    db
      .select({
        id: persetujuanRequests.id,
        documentType: persetujuanRequests.documentType,
        documentId: persetujuanRequests.documentId,
        documentNumber: persetujuanRequests.documentNumber,
        domain: persetujuanRequests.domain,
        submittedByUsername: users.username,
        submittedAt: persetujuanRequests.submittedAt,
        gudangNama: gudang.namaGudang,
      })
      .from(persetujuanRequests)
      .innerJoin(users, eq(persetujuanRequests.submittedBy, users.id))
      .leftJoin(gudang, eq(persetujuanRequests.gudangId, gudang.id))
      .where(whereClause)
      .orderBy(asc(persetujuanRequests.submittedAt), asc(persetujuanRequests.id))
      .limit(5),
  ]);

  return {
    totalCount: countsRow?.totalCount ?? 0,
    inventoryCount: countsRow?.inventoryCount ?? 0,
    purchasingCount: countsRow?.purchasingCount ?? 0,
    items: rows.map((r) => ({
      id: r.id,
      documentType: r.documentType as ApprovalDocumentType,
      documentId: r.documentId,
      documentNumber: r.documentNumber,
      domain: r.domain as ApprovalDomain,
      submittedByUsername: r.submittedByUsername,
      submittedAt: r.submittedAt.toISOString(),
      gudangNama: r.gudangNama,
    })),
  };
}

async function loadInTransitTransfers(
  db: AppDatabase,
  gudangId: number | null
): Promise<DashboardInTransitTransfersSummary> {
  const gudangFilterSql =
    gudangId !== null
      ? sql`AND (t.source_gudang_id = ${gudangId} OR t.dest_gudang_id = ${gudangId})`
      : sql``;

  const [countRes, rowsRes] = await Promise.all([
    db.execute<{ total_count: number }>(sql`
      SELECT COUNT(*)::int AS total_count
      FROM transfer_stok t
      WHERE t.status = 'DALAM_PERJALANAN'
        ${gudangFilterSql}
    `),
    db.execute<{
      id: number;
      document_number: string;
      source_gudang_nama: string;
      dest_gudang_nama: string;
      dispatched_at: Date | null;
      item_count: number;
    }>(sql`
      SELECT
        t.id,
        t.document_number,
        gs.nama_gudang AS source_gudang_nama,
        gd.nama_gudang AS dest_gudang_nama,
        t.dispatched_at,
        (SELECT COUNT(*)::int FROM transfer_stok_items ti WHERE ti.transfer_stok_id = t.id) AS item_count
      FROM transfer_stok t
      JOIN gudang gs ON gs.id = t.source_gudang_id
      JOIN gudang gd ON gd.id = t.dest_gudang_id
      WHERE t.status = 'DALAM_PERJALANAN'
        ${gudangFilterSql}
      ORDER BY t.dispatched_at ASC NULLS LAST, t.id DESC
      LIMIT 5
    `),
  ]);

  return {
    totalCount: countRes.rows[0]?.total_count ?? 0,
    items: rowsRes.rows.map((r) => ({
      id: r.id,
      documentNumber: r.document_number,
      sourceGudangNama: r.source_gudang_nama,
      destGudangNama: r.dest_gudang_nama,
      dispatchedAt: r.dispatched_at
        ? new Date(r.dispatched_at).toISOString()
        : null,
      itemCount: r.item_count,
    })),
  };
}

async function loadUpcomingPurchaseOrders(
  db: AppDatabase,
  gudangId: number | null,
  startOfToday: Date
): Promise<DashboardUpcomingPoSummary> {
  const whereConditions = [
    inArray(pesananPembelian.status, ["DITERBITKAN", "DITERIMA_SEBAGIAN"]),
  ];
  if (gudangId !== null) {
    whereConditions.push(eq(pesananPembelian.gudangId, gudangId));
  }
  const whereClause = and(...whereConditions);

  const [[countsRow], rows] = await Promise.all([
    db
      .select({
        totalCount: sql<number>`COUNT(*)::int`,
        overdueCount: sql<number>`COUNT(*) FILTER (WHERE ${pesananPembelian.expectedDate} < ${startOfToday})::int`,
      })
      .from(pesananPembelian)
      .where(whereClause),
    db
      .select({
        id: pesananPembelian.id,
        documentNumber: pesananPembelian.documentNumber,
        pemasokNama: pemasok.namaPemasok,
        gudangNama: gudang.namaGudang,
        expectedDate: pesananPembelian.expectedDate,
        status: pesananPembelian.status,
      })
      .from(pesananPembelian)
      .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
      .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
      .where(whereClause)
      .orderBy(asc(pesananPembelian.expectedDate), asc(pesananPembelian.id))
      .limit(5),
  ]);

  return {
    totalCount: countsRow?.totalCount ?? 0,
    overdueCount: countsRow?.overdueCount ?? 0,
    items: rows.map((r) => ({
      id: r.id,
      documentNumber: r.documentNumber,
      pemasokNama: r.pemasokNama,
      gudangNama: r.gudangNama,
      expectedDate: r.expectedDate.toISOString(),
      status: r.status as PoStatus,
      isOverdue: r.expectedDate.getTime() < startOfToday.getTime(),
    })),
  };
}
