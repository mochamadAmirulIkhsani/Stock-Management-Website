import { and, asc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  barangMasuk,
  barangMasukItems,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  returPembelian,
  returPembelianItems,
} from "@/db/schema";
import type {
  KinerjaPemasokResponse,
  KinerjaPemasokRow,
} from "@/lib/kinerja-pemasok-constants";
import { escapeIlike } from "@/lib/sql-utils";
import { getUmumSettings } from "@/lib/system-settings";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";

export interface KinerjaPemasokFilters {
  from?: string;
  to?: string;
  q?: string;
  pemasokId?: number;
}

const VOLUME_QUALIFYING_PO_STATUSES = [
  "DITERBITKAN",
  "DITERIMA_SEBAGIAN",
  "SELESAI",
] as const;

const DELIVERY_QUALIFYING_PO_STATUSES = [
  "DITERIMA_SEBAGIAN",
  "SELESAI",
] as const;

export function parseDateBound(
  raw: string | undefined,
  endOfDay: boolean
): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
    const parsed = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function computeRatePercent(
  numerator: bigint,
  denominator: bigint
): number | null {
  if (denominator <= 0n) return null;
  const scaled = (numerator * 10000n * 2n + denominator) / (denominator * 2n);
  return Number(scaled) / 100;
}

export async function getKinerjaPemasok(
  filters: KinerjaPemasokFilters = {},
  db: AppDatabase = getDb()
): Promise<KinerjaPemasokResponse> {
  const fromDate = parseDateBound(filters.from, false);
  const toDate = parseDateBound(filters.to, true);
  const trimmedQ = (filters.q ?? "").trim();

  const supplierConditions: SQL[] = [];
  if (filters.pemasokId) {
    supplierConditions.push(eq(pemasok.id, filters.pemasokId));
  }
  if (trimmedQ) {
    const pattern = `%${escapeIlike(trimmedQ)}%`;
    supplierConditions.push(
      or(
        ilike(pemasok.kodePemasok, pattern),
        ilike(pemasok.namaPemasok, pattern)
      )!
    );
  }

  const suppliers = await db
    .select({
      id: pemasok.id,
      kodePemasok: pemasok.kodePemasok,
      namaPemasok: pemasok.namaPemasok,
      isArchived: pemasok.isArchived,
    })
    .from(pemasok)
    .where(supplierConditions.length > 0 ? and(...supplierConditions) : undefined)
    .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id));

  if (suppliers.length === 0) {
    return {
      items: [],
      summary: {
        supplierCount: 0,
        totalActiveCompletedPoCount: 0,
        totalPoValueIdr: "0.00",
      },
      filters: {
        from: filters.from?.trim() || null,
        to: filters.to?.trim() || null,
        q: trimmedQ || null,
        pemasokId: filters.pemasokId ?? null,
      },
    };
  }

  const supplierIds = suppliers.map((s) => s.id);

  // 1. Qualifying POs (DITERBITKAN, DITERIMA_SEBAGIAN, SELESAI) in date range
  const poConditions: SQL[] = [
    inArray(pesananPembelian.pemasokId, supplierIds),
    inArray(pesananPembelian.status, [...VOLUME_QUALIFYING_PO_STATUSES]),
  ];
  if (fromDate) poConditions.push(gte(pesananPembelian.poDate, fromDate));
  if (toDate) poConditions.push(lte(pesananPembelian.poDate, toDate));

  const qualifyingPos = await db
    .select({
      id: pesananPembelian.id,
      pemasokId: pesananPembelian.pemasokId,
      status: pesananPembelian.status,
      expectedDate: pesananPembelian.expectedDate,
      grandTotal: pesananPembelian.grandTotal,
    })
    .from(pesananPembelian)
    .where(and(...poConditions));

  const volumeCountBySupplier = new Map<number, number>();
  const volumeValueBySupplier = new Map<number, bigint>();
  const deliveryPos: Array<{
    id: number;
    pemasokId: number;
    expectedDate: Date;
  }> = [];

  for (const po of qualifyingPos) {
    volumeCountBySupplier.set(
      po.pemasokId,
      (volumeCountBySupplier.get(po.pemasokId) ?? 0) + 1
    );
    volumeValueBySupplier.set(
      po.pemasokId,
      (volumeValueBySupplier.get(po.pemasokId) ?? 0n) +
        parseDecimalToCentsBigInt(String(po.grandTotal))
    );
    if (
      (DELIVERY_QUALIFYING_PO_STATUSES as readonly string[]).includes(po.status)
    ) {
      deliveryPos.push({
        id: po.id,
        pemasokId: po.pemasokId,
        expectedDate: po.expectedDate,
      });
    }
  }

  // 2. Latest posted Barang Masuk per delivery PO (for On-Time Delivery) & PO items (for Fulfillment)
  const onTimeCountBySupplier = new Map<number, number>();
  const deliveredPoCountBySupplier = new Map<number, number>();
  const orderedQtyBySupplier = new Map<number, bigint>();
  const receivedPoQtyBySupplier = new Map<number, bigint>();

  if (deliveryPos.length > 0) {
    const deliveryPoIds = deliveryPos.map((p) => p.id);
    const poToSupplier = new Map<number, number>(
      deliveryPos.map((p) => [p.id, p.pemasokId])
    );

    const [latestReceiptRows, poItemRows, umumSettings] = await Promise.all([
      db
        .select({
          pesananPembelianId: barangMasuk.pesananPembelianId,
          latestReceivedAt: sql<Date>`MAX(${barangMasuk.receivedAt})`,
        })
        .from(barangMasuk)
        .where(
          and(
            inArray(barangMasuk.pesananPembelianId, deliveryPoIds),
            eq(barangMasuk.status, "TERPOSTING")
          )
        )
        .groupBy(barangMasuk.pesananPembelianId),
      db
        .select({
          pesananPembelianId: pesananPembelianItems.pesananPembelianId,
          quantityOrdered: pesananPembelianItems.quantityOrdered,
          quantityReceived: pesananPembelianItems.quantityReceived,
        })
        .from(pesananPembelianItems)
        .where(inArray(pesananPembelianItems.pesananPembelianId, deliveryPoIds)),
      getUmumSettings(db),
    ]);

    const latestByPo = new Map<number, Date>();
    for (const row of latestReceiptRows) {
      if (row.pesananPembelianId !== null && row.latestReceivedAt) {
        const dt =
          row.latestReceivedAt instanceof Date
            ? row.latestReceivedAt
            : new Date(row.latestReceivedAt);
        latestByPo.set(row.pesananPembelianId, dt);
      }
    }

    const calendarDateFmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: umumSettings.timezone || "Asia/Jakarta",
    });

    for (const po of deliveryPos) {
      const latest = latestByPo.get(po.id);
      if (!latest) continue;
      deliveredPoCountBySupplier.set(
        po.pemasokId,
        (deliveredPoCountBySupplier.get(po.pemasokId) ?? 0) + 1
      );
      // Compare calendar dates (YYYY-MM-DD) in the configured business timezone
      const latestDateStr = calendarDateFmt.format(latest);
      const expectedDateStr = calendarDateFmt.format(po.expectedDate);
      if (latestDateStr <= expectedDateStr) {
        onTimeCountBySupplier.set(
          po.pemasokId,
          (onTimeCountBySupplier.get(po.pemasokId) ?? 0) + 1
        );
      }
    }

    for (const item of poItemRows) {
      const pemasokId = poToSupplier.get(item.pesananPembelianId);
      if (!pemasokId) continue;
      orderedQtyBySupplier.set(
        pemasokId,
        (orderedQtyBySupplier.get(pemasokId) ?? 0n) +
          parseDecimalToCentsBigInt(String(item.quantityOrdered))
      );
      receivedPoQtyBySupplier.set(
        pemasokId,
        (receivedPoQtyBySupplier.get(pemasokId) ?? 0n) +
          parseDecimalToCentsBigInt(String(item.quantityReceived))
      );
    }
  }

  // 3. Return Rate: SUM(returned from posted RET) / SUM(received from posted INB) in date range
  const inbConditions: SQL[] = [
    inArray(barangMasuk.pemasokId, supplierIds),
    eq(barangMasuk.status, "TERPOSTING"),
  ];
  if (fromDate) inbConditions.push(gte(barangMasuk.receivedAt, fromDate));
  if (toDate) inbConditions.push(lte(barangMasuk.receivedAt, toDate));

  const retConditions: SQL[] = [
    inArray(returPembelian.pemasokId, supplierIds),
    eq(returPembelian.status, "TERPOSTING"),
  ];
  if (fromDate) retConditions.push(gte(returPembelian.returnedAt, fromDate));
  if (toDate) retConditions.push(lte(returPembelian.returnedAt, toDate));

  const [inbQtyRows, retQtyRows] = await Promise.all([
    db
      .select({
        pemasokId: barangMasuk.pemasokId,
        quantity: barangMasukItems.quantity,
      })
      .from(barangMasukItems)
      .innerJoin(barangMasuk, eq(barangMasukItems.barangMasukId, barangMasuk.id))
      .where(and(...inbConditions)),
    db
      .select({
        pemasokId: returPembelian.pemasokId,
        quantity: returPembelianItems.quantity,
      })
      .from(returPembelianItems)
      .innerJoin(
        returPembelian,
        eq(returPembelianItems.returPembelianId, returPembelian.id)
      )
      .where(and(...retConditions)),
  ]);

  const receivedInbQtyBySupplier = new Map<number, bigint>();
  for (const row of inbQtyRows) {
    if (row.pemasokId === null) continue;
    receivedInbQtyBySupplier.set(
      row.pemasokId,
      (receivedInbQtyBySupplier.get(row.pemasokId) ?? 0n) +
        parseDecimalToCentsBigInt(String(row.quantity))
    );
  }

  const returnedQtyBySupplier = new Map<number, bigint>();
  for (const row of retQtyRows) {
    returnedQtyBySupplier.set(
      row.pemasokId,
      (returnedQtyBySupplier.get(row.pemasokId) ?? 0n) +
        parseDecimalToCentsBigInt(String(row.quantity))
    );
  }

  let totalActiveCompletedPoCount = 0;
  let totalPoValueCents = 0n;

  const items: KinerjaPemasokRow[] = suppliers.map((s) => {
    const onTimePoCount = onTimeCountBySupplier.get(s.id) ?? 0;
    const deliveredPoCount = deliveredPoCountBySupplier.get(s.id) ?? 0;
    const orderedCents = orderedQtyBySupplier.get(s.id) ?? 0n;
    const receivedPoCents = receivedPoQtyBySupplier.get(s.id) ?? 0n;
    const returnedCents = returnedQtyBySupplier.get(s.id) ?? 0n;
    const receivedInbCents = receivedInbQtyBySupplier.get(s.id) ?? 0n;
    const activeCompletedPoCount = volumeCountBySupplier.get(s.id) ?? 0;
    const supplierPoValueCents = volumeValueBySupplier.get(s.id) ?? 0n;

    totalActiveCompletedPoCount += activeCompletedPoCount;
    totalPoValueCents += supplierPoValueCents;

    return {
      pemasokId: s.id,
      kodePemasok: s.kodePemasok,
      namaPemasok: s.namaPemasok,
      isArchived: s.isArchived,
      onTimeDeliveryRate: computeRatePercent(
        BigInt(onTimePoCount),
        BigInt(deliveredPoCount)
      ),
      onTimePoCount,
      deliveredPoCount,
      fulfillmentRate: computeRatePercent(receivedPoCents, orderedCents),
      totalOrderedQty: formatCentsBigIntToDecimal(orderedCents),
      totalReceivedQtyPo: formatCentsBigIntToDecimal(receivedPoCents),
      returnRate: computeRatePercent(returnedCents, receivedInbCents),
      totalReturnedQty: formatCentsBigIntToDecimal(returnedCents),
      totalReceivedQtyInb: formatCentsBigIntToDecimal(receivedInbCents),
      activeCompletedPoCount,
      totalPoValueIdr: formatCentsBigIntToDecimal(supplierPoValueCents),
    };
  });

  return {
    items,
    summary: {
      supplierCount: items.length,
      totalActiveCompletedPoCount,
      totalPoValueIdr: formatCentsBigIntToDecimal(totalPoValueCents),
    },
    filters: {
      from: filters.from?.trim() || null,
      to: filters.to?.trim() || null,
      q: trimmedQ || null,
      pemasokId: filters.pemasokId ?? null,
    },
  };
}
