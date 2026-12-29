import {
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  barangMasuk,
  gudang,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  returPembelian,
  returPembelianItems,
  users,
} from "@/db/schema";
import { parseDateBound } from "@/lib/kinerja-pemasok";
import {
  getRiwayatPembelianStatusLabel,
  type RiwayatPembelianDocType,
  type RiwayatPembelianResponse,
  type RiwayatPembelianRow,
} from "@/lib/riwayat-pembelian-constants";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";

export interface ListRiwayatPembelianFilters {
  from?: string;
  to?: string;
  pemasokId?: number;
  gudangId?: number;
  barangId?: number;
  documentType?: RiwayatPembelianDocType;
  allowedDocumentTypes?: readonly RiwayatPembelianDocType[];
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
}

function escapeIlike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export async function listRiwayatPembelian(
  filters: ListRiwayatPembelianFilters = {},
  db: AppDatabase = getDb()
): Promise<RiwayatPembelianResponse> {
  const exportAll = filters.exportAll === true;
  const page = exportAll ? 1 : Math.max(1, filters.page ?? 1);
  const pageSize = exportAll
    ? 10000
    : Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const allowedTypes = new Set<RiwayatPembelianDocType>(
    filters.allowedDocumentTypes ?? ["PO", "RET"]
  );
  const includePo =
    allowedTypes.has("PO") &&
    (!filters.documentType || filters.documentType === "PO");
  const includeRet =
    allowedTypes.has("RET") &&
    (!filters.documentType || filters.documentType === "RET");

  const fromDate = parseDateBound(filters.from, false);
  const toDate = parseDateBound(filters.to, true);
  const trimmedQ = (filters.q ?? "").trim();
  const normalizedStatus = (filters.status ?? "").trim().toUpperCase();

  const combined: RiwayatPembelianRow[] = [];

  if (includePo) {
    const poConditions: SQL[] = [];
    if (fromDate) poConditions.push(gte(pesananPembelian.poDate, fromDate));
    if (toDate) poConditions.push(lte(pesananPembelian.poDate, toDate));
    if (filters.pemasokId) {
      poConditions.push(eq(pesananPembelian.pemasokId, filters.pemasokId));
    }
    if (filters.gudangId) {
      poConditions.push(eq(pesananPembelian.gudangId, filters.gudangId));
    }
    if (normalizedStatus) {
      poConditions.push(eq(pesananPembelian.status, normalizedStatus));
    }
    if (filters.barangId) {
      poConditions.push(
        sql`EXISTS (SELECT 1 FROM pesanan_pembelian_items ppi WHERE ppi.pesanan_pembelian_id = ${pesananPembelian.id} AND ppi.barang_id = ${filters.barangId})`
      );
    }
    if (trimmedQ) {
      const pattern = `%${escapeIlike(trimmedQ)}%`;
      poConditions.push(
        or(
          ilike(pesananPembelian.documentNumber, pattern),
          ilike(pemasok.namaPemasok, pattern),
          ilike(pemasok.kodePemasok, pattern),
          ilike(gudang.namaGudang, pattern),
          ilike(pesananPembelian.notes, pattern),
          sql`EXISTS (
            SELECT 1 FROM pesanan_pembelian_items ppi
            INNER JOIN barang b ON b.id = ppi.barang_id
            WHERE ppi.pesanan_pembelian_id = ${pesananPembelian.id}
              AND (b.kode_sku ILIKE ${pattern} OR b.nama_barang ILIKE ${pattern})
          )`
        )!
      );
    }

    const poRows = await db
      .select({
        id: pesananPembelian.id,
        documentNumber: pesananPembelian.documentNumber,
        poDate: pesananPembelian.poDate,
        pemasokId: pesananPembelian.pemasokId,
        pemasokKode: pemasok.kodePemasok,
        pemasokNama: pemasok.namaPemasok,
        gudangId: pesananPembelian.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
        status: pesananPembelian.status,
        grandTotal: pesananPembelian.grandTotal,
        notes: pesananPembelian.notes,
        createdByUsername: users.username,
        createdAt: pesananPembelian.createdAt,
      })
      .from(pesananPembelian)
      .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
      .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
      .innerJoin(users, eq(pesananPembelian.createdBy, users.id))
      .where(poConditions.length > 0 ? and(...poConditions) : undefined)
      .orderBy(desc(pesananPembelian.poDate), desc(pesananPembelian.id));

    if (poRows.length > 0) {
      const poIds = poRows.map((r) => r.id);
      const poItemRows = await db
        .select({
          pesananPembelianId: pesananPembelianItems.pesananPembelianId,
          quantityOrdered: pesananPembelianItems.quantityOrdered,
        })
        .from(pesananPembelianItems)
        .where(inArray(pesananPembelianItems.pesananPembelianId, poIds));

      const countByPo = new Map<number, number>();
      const qtyByPo = new Map<number, bigint>();
      for (const item of poItemRows) {
        countByPo.set(
          item.pesananPembelianId,
          (countByPo.get(item.pesananPembelianId) ?? 0) + 1
        );
        qtyByPo.set(
          item.pesananPembelianId,
          (qtyByPo.get(item.pesananPembelianId) ?? 0n) +
            parseDecimalToCentsBigInt(String(item.quantityOrdered))
        );
      }

      for (const r of poRows) {
        combined.push({
          documentType: "PO",
          documentId: r.id,
          documentNumber: r.documentNumber,
          documentDate: r.poDate.toISOString(),
          pemasokId: r.pemasokId,
          pemasokKode: r.pemasokKode,
          pemasokNama: r.pemasokNama,
          gudangId: r.gudangId,
          gudangKode: r.gudangKode,
          gudangNama: r.gudangNama,
          status: r.status,
          statusLabel: getRiwayatPembelianStatusLabel("PO", r.status),
          itemCount: countByPo.get(r.id) ?? 0,
          totalQuantity: formatCentsBigIntToDecimal(qtyByPo.get(r.id) ?? 0n),
          totalValueIdr: formatCentsBigIntToDecimal(
            parseDecimalToCentsBigInt(String(r.grandTotal))
          ),
          referenceNumber: null,
          notes: r.notes,
          createdByUsername: r.createdByUsername,
          createdAt: r.createdAt.toISOString(),
          detailHref: `/pembelian/pesanan/${r.id}`,
        });
      }
    }
  }

  if (includeRet) {
    const retConditions: SQL[] = [];
    if (fromDate) retConditions.push(gte(returPembelian.returnedAt, fromDate));
    if (toDate) retConditions.push(lte(returPembelian.returnedAt, toDate));
    if (filters.pemasokId) {
      retConditions.push(eq(returPembelian.pemasokId, filters.pemasokId));
    }
    if (filters.gudangId) {
      retConditions.push(eq(returPembelian.gudangId, filters.gudangId));
    }
    if (normalizedStatus) {
      retConditions.push(eq(returPembelian.status, normalizedStatus));
    }
    if (filters.barangId) {
      retConditions.push(
        sql`EXISTS (SELECT 1 FROM retur_pembelian_items rpi WHERE rpi.retur_pembelian_id = ${returPembelian.id} AND rpi.barang_id = ${filters.barangId})`
      );
    }
    if (trimmedQ) {
      const pattern = `%${escapeIlike(trimmedQ)}%`;
      retConditions.push(
        or(
          ilike(returPembelian.documentNumber, pattern),
          ilike(pemasok.namaPemasok, pattern),
          ilike(pemasok.kodePemasok, pattern),
          ilike(gudang.namaGudang, pattern),
          ilike(returPembelian.reason, pattern),
          ilike(returPembelian.notes, pattern),
          sql`EXISTS (
            SELECT 1 FROM retur_pembelian_items rpi
            INNER JOIN barang b ON b.id = rpi.barang_id
            WHERE rpi.retur_pembelian_id = ${returPembelian.id}
              AND (b.kode_sku ILIKE ${pattern} OR b.nama_barang ILIKE ${pattern})
          )`
        )!
      );
    }

    const retRows = await db
      .select({
        id: returPembelian.id,
        documentNumber: returPembelian.documentNumber,
        returnedAt: returPembelian.returnedAt,
        pemasokId: returPembelian.pemasokId,
        pemasokKode: pemasok.kodePemasok,
        pemasokNama: pemasok.namaPemasok,
        gudangId: returPembelian.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
        status: returPembelian.status,
        reason: returPembelian.reason,
        notes: returPembelian.notes,
        poNumber: pesananPembelian.documentNumber,
        inbNumber: barangMasuk.documentNumber,
        createdByUsername: users.username,
        createdAt: returPembelian.createdAt,
      })
      .from(returPembelian)
      .innerJoin(pemasok, eq(returPembelian.pemasokId, pemasok.id))
      .innerJoin(gudang, eq(returPembelian.gudangId, gudang.id))
      .innerJoin(users, eq(returPembelian.createdBy, users.id))
      .leftJoin(
        pesananPembelian,
        eq(returPembelian.pesananPembelianId, pesananPembelian.id)
      )
      .leftJoin(barangMasuk, eq(returPembelian.barangMasukId, barangMasuk.id))
      .where(retConditions.length > 0 ? and(...retConditions) : undefined)
      .orderBy(desc(returPembelian.returnedAt), desc(returPembelian.id));

    if (retRows.length > 0) {
      const retIds = retRows.map((r) => r.id);
      const retItemRows = await db
        .select({
          returPembelianId: returPembelianItems.returPembelianId,
          quantity: returPembelianItems.quantity,
          totalCostSnapshot: returPembelianItems.totalCostSnapshot,
        })
        .from(returPembelianItems)
        .where(inArray(returPembelianItems.returPembelianId, retIds));

      const countByRet = new Map<number, number>();
      const qtyByRet = new Map<number, bigint>();
      const valByRet = new Map<number, bigint>();
      for (const item of retItemRows) {
        countByRet.set(
          item.returPembelianId,
          (countByRet.get(item.returPembelianId) ?? 0) + 1
        );
        qtyByRet.set(
          item.returPembelianId,
          (qtyByRet.get(item.returPembelianId) ?? 0n) +
            parseDecimalToCentsBigInt(String(item.quantity))
        );
        if (item.totalCostSnapshot !== null) {
          valByRet.set(
            item.returPembelianId,
            (valByRet.get(item.returPembelianId) ?? 0n) +
              parseDecimalToCentsBigInt(String(item.totalCostSnapshot))
          );
        }
      }

      for (const r of retRows) {
        combined.push({
          documentType: "RET",
          documentId: r.id,
          documentNumber: r.documentNumber,
          documentDate: r.returnedAt.toISOString(),
          pemasokId: r.pemasokId,
          pemasokKode: r.pemasokKode,
          pemasokNama: r.pemasokNama,
          gudangId: r.gudangId,
          gudangKode: r.gudangKode,
          gudangNama: r.gudangNama,
          status: r.status,
          statusLabel: getRiwayatPembelianStatusLabel("RET", r.status),
          itemCount: countByRet.get(r.id) ?? 0,
          totalQuantity: formatCentsBigIntToDecimal(qtyByRet.get(r.id) ?? 0n),
          totalValueIdr: formatCentsBigIntToDecimal(valByRet.get(r.id) ?? 0n),
          referenceNumber: r.inbNumber ?? r.poNumber ?? null,
          notes: r.notes ? `${r.reason} — ${r.notes}` : r.reason,
          createdByUsername: r.createdByUsername,
          createdAt: r.createdAt.toISOString(),
          detailHref: `/pembelian/retur/${r.id}`,
        });
      }
    }
  }

  // shortcut: merges PO and RET in memory before slicing; switch to SQL UNION ALL pagination if combined procurement documents exceed ~10k rows
  combined.sort((a, b) => {
    const dateDiff =
      new Date(b.documentDate).getTime() - new Date(a.documentDate).getTime();
    if (dateDiff !== 0) return dateDiff;
    const createdDiff =
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (createdDiff !== 0) return createdDiff;
    return b.documentId - a.documentId;
  });

  const total = combined.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const offset = (page - 1) * pageSize;
  const items = exportAll
    ? combined.slice(0, pageSize)
    : combined.slice(offset, offset + pageSize);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}
