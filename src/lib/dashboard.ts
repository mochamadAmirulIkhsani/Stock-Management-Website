import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { barang, mutasiStok, satuan, users } from "@/db/schema";
import { parseDecimalToCents } from "@/lib/mutasi-stok";

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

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

export interface DashboardMetrics {
  totalActiveBarang: number;
  lowStockCount: number;
  outOfStockCount: number;
  todayMasukCount: number;
  todayKeluarCount: number;
  todayMasukTotal: string;
  todayKeluarTotal: string;
}

export interface LowStockBarangItem {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  sisaStok: string;
  stokMinimum: string;
  status: "HABIS" | "MENIPIS";
}

export interface LatestMutasiItem {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  type: "MASUK" | "KELUAR" | "OPNAME" | "VOID";
  quantityDelta: string;
  resultingBalance: string;
  note: string | null;
  dibuatOlehUsername: string;
  createdAt: Date;
}

export interface DashboardData {
  metrics: DashboardMetrics;
  lowStockItems: LowStockBarangItem[];
  latestMutasi: LatestMutasiItem[];
}

export async function getDashboardData(
  db: AppDatabase,
  now: Date = new Date()
): Promise<DashboardData> {
  const startOfToday = getStartOfJakartaDay(now);

  const [barangCountsRow] = await db
    .select({
      totalActiveBarang: sql<number>`COUNT(*)::int`,
      lowStockCount: sql<number>`COUNT(*) FILTER (WHERE ${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum})::int`,
      outOfStockCount: sql<number>`COUNT(*) FILTER (WHERE ${barang.sisaStok} <= 0)::int`,
    })
    .from(barang)
    .where(eq(barang.isArchived, false));

  const [todayMutasiRow] = await db
    .select({
      todayMasukCount: sql<number>`COUNT(*) FILTER (WHERE ${mutasiStok.type} = 'MASUK')::int`,
      todayKeluarCount: sql<number>`COUNT(*) FILTER (WHERE ${mutasiStok.type} = 'KELUAR')::int`,
      todayMasukTotal: sql<string>`COALESCE(SUM(${mutasiStok.quantityDelta}) FILTER (WHERE ${mutasiStok.type} = 'MASUK'), 0)::numeric(12,2)::text`,
      todayKeluarTotal: sql<string>`COALESCE(SUM(ABS(${mutasiStok.quantityDelta})) FILTER (WHERE ${mutasiStok.type} = 'KELUAR'), 0)::numeric(12,2)::text`,
    })
    .from(mutasiStok)
    .where(
      and(
        gte(mutasiStok.createdAt, startOfToday),
        inArray(mutasiStok.type, ["MASUK", "KELUAR"])
      )
    );

  const lowStockRows = await db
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
    .where(and(eq(barang.isArchived, false), lte(barang.sisaStok, barang.stokMinimum)))
    .orderBy(asc(barang.sisaStok), asc(barang.namaBarang), asc(barang.id))
    .limit(10);

  const lowStockItems: LowStockBarangItem[] = lowStockRows.map((row) => ({
    ...row,
    status: parseDecimalToCents(row.sisaStok) <= 0 ? "HABIS" : "MENIPIS",
  }));

  const latestMutasi = await db
    .select({
      id: mutasiStok.id,
      barangId: mutasiStok.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      type: mutasiStok.type,
      quantityDelta: mutasiStok.quantityDelta,
      resultingBalance: mutasiStok.resultingBalance,
      note: mutasiStok.note,
      dibuatOlehUsername: users.username,
      createdAt: mutasiStok.createdAt,
    })
    .from(mutasiStok)
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
    .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
    .limit(10);

  return {
    metrics: {
      totalActiveBarang: barangCountsRow?.totalActiveBarang ?? 0,
      lowStockCount: barangCountsRow?.lowStockCount ?? 0,
      outOfStockCount: barangCountsRow?.outOfStockCount ?? 0,
      todayMasukCount: todayMutasiRow?.todayMasukCount ?? 0,
      todayKeluarCount: todayMutasiRow?.todayKeluarCount ?? 0,
      todayMasukTotal: todayMutasiRow?.todayMasukTotal ?? "0.00",
      todayKeluarTotal: todayMutasiRow?.todayKeluarTotal ?? "0.00",
    },
    lowStockItems,
    latestMutasi,
  };
}
