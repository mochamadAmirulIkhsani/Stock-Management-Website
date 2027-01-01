import { asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  lokasiGudang,
  mutasiStok,
  satuan,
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
  toRawExportNumber,
  type ReportColumnDef,
} from "@/lib/reports";
import {
  STOK_OPNAME_STATUS_LABELS,
  type StokOpnameStatus,
} from "@/lib/stok-opname-constants";

export interface StokOpnameLineReportRow {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  lokasiLabel: string | null;
  systemStokSnapshot: string;
  countedStok: string | null;
  variance: string | null;
  unitCost?: string | null;
  dampakNilaiIdr?: string | null;
  notes: string | null;
}

const OPNAME_LINE_COLUMNS: readonly ReportColumnDef<StokOpnameLineReportRow>[] = [
  {
    key: "kodeSku",
    header: "Kode SKU",
    pdfWidth: 75,
    exportValue: (r) => r.kodeSku,
  },
  {
    key: "namaBarang",
    header: "Nama Barang",
    pdfWidth: 135,
    exportValue: (r) => r.namaBarang,
  },
  {
    key: "satuanName",
    header: "Satuan",
    pdfWidth: 45,
    exportValue: (r) => r.satuanName,
  },
  {
    key: "lokasiLabel",
    header: "Lokasi Gudang",
    pdfWidth: 80,
    exportValue: (r) => r.lokasiLabel ?? "-",
  },
  {
    key: "systemStokSnapshot",
    header: "Stok Sistem",
    pdfWidth: 62,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.systemStokSnapshot),
    pdfValue: (r) => formatReportNumber(r.systemStokSnapshot),
  },
  {
    key: "countedStok",
    header: "Stok Fisik",
    pdfWidth: 62,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.countedStok),
    pdfValue: (r) => formatReportNumber(r.countedStok),
  },
  {
    key: "variance",
    header: "Selisih",
    pdfWidth: 58,
    align: "right",
    exportValue: (r) => toRawExportNumber(r.variance),
    pdfValue: (r) => formatReportNumber(r.variance),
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
    key: "dampakNilaiIdr",
    header: "Dampak Nilai IDR",
    pdfWidth: 80,
    align: "right",
    valuationOnly: true,
    exportValue: (r) => toRawExportNumber(r.dampakNilaiIdr),
    pdfValue: (r) => formatReportIdr(r.dampakNilaiIdr),
  },
  {
    key: "notes",
    header: "Catatan",
    pdfWidth: 90,
    exportValue: (r) => r.notes ?? "-",
  },
];

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authorizeReportRequest(req, "laporan_inventaris:view");
    if (auth instanceof NextResponse) return auth;

    const { id: rawId } = await context.params;
    const opnameId = parsePositiveIntId(rawId);
    if (!opnameId) {
      return NextResponse.json(
        { error: "ID sesi Stok Opname tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const creatorUsers = alias(users, "opn_detail_creator");
    const finalizerUsers = alias(users, "opn_detail_finalizer");

    const [sessionRow] = await db
      .select({
        id: stokOpname.id,
        documentNumber: stokOpname.documentNumber,
        snapshotAt: stokOpname.snapshotAt,
        status: stokOpname.status,
        notes: stokOpname.notes,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        pembuatUsername: creatorUsers.username,
        finalisatorUsername: finalizerUsers.username,
      })
      .from(stokOpname)
      .innerJoin(gudang, eq(stokOpname.gudangId, gudang.id))
      .innerJoin(creatorUsers, eq(stokOpname.dibuatOleh, creatorUsers.id))
      .leftJoin(finalizerUsers, eq(stokOpname.difinalisasiOleh, finalizerUsers.id))
      .where(eq(stokOpname.id, opnameId))
      .limit(1);

    if (!sessionRow) {
      return NextResponse.json(
        { error: "Sesi Stok Opname tidak ditemukan." },
        { status: 404 }
      );
    }

    const rawLines = await db
      .select({
        id: stokOpnameItems.id,
        barangId: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        kodeLokasi: lokasiGudang.kodeLokasi,
        namaLokasi: lokasiGudang.namaLokasi,
        systemStokSnapshot: stokOpnameItems.systemStokSnapshot,
        countedStok: stokOpnameItems.countedStok,
        variance: stokOpnameItems.variance,
        unitCost: sql<string | null>`COALESCE(${mutasiStok.unitCost}, ${stokOpnameItems.unitCost})::text`,
        dampakNilaiIdr: sql<string | null>`COALESCE(${mutasiStok.totalCostDelta}, CASE WHEN ${stokOpnameItems.variance} IS NOT NULL THEN ROUND(${stokOpnameItems.variance} * COALESCE(${stokOpnameItems.unitCost}, 0), 2) ELSE NULL END)::text`,
        notes: stokOpnameItems.notes,
      })
      .from(stokOpnameItems)
      .innerJoin(barang, eq(stokOpnameItems.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .leftJoin(lokasiGudang, eq(stokOpnameItems.lokasiId, lokasiGudang.id))
      .leftJoin(mutasiStok, eq(stokOpnameItems.mutasiStokId, mutasiStok.id))
      .where(eq(stokOpnameItems.stokOpnameId, opnameId))
      .orderBy(asc(barang.namaBarang), asc(stokOpnameItems.id));

    const lines: StokOpnameLineReportRow[] = rawLines.map((l) => {
      const row: StokOpnameLineReportRow = {
        id: l.id,
        barangId: l.barangId,
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        lokasiLabel: l.kodeLokasi ? `${l.kodeLokasi} — ${l.namaLokasi ?? ""}`.trim() : null,
        systemStokSnapshot: l.systemStokSnapshot,
        countedStok: l.countedStok,
        variance: l.variance,
        notes: l.notes,
      };
      if (auth.includeValuation) {
        row.unitCost = l.unitCost;
        row.dampakNilaiIdr = l.dampakNilaiIdr;
      }
      return row;
    });

    if (auth.format) {
      const slug = sessionRow.documentNumber.replace(/[^A-Za-z0-9_-]+/g, "-").toLowerCase();
      return buildUniformReportExport({
        format: auth.format,
        filenameBase: `laporan-stok-opname-${slug}`,
        sheetName: "Rincian Stok Opname",
        title: `Rincian Laporan Stok Opname — ${sessionRow.documentNumber}`,
        subtitle: `${sessionRow.kodeGudang} — ${sessionRow.namaGudang} | ${formatIndonesianDate(sessionRow.snapshotAt)}`,
        landscape: true,
        includeValuation: auth.includeValuation,
        columns: OPNAME_LINE_COLUMNS,
        totalCount: lines.length,
        rows: lines,
      });
    }

    const statusKey = sessionRow.status as StokOpnameStatus;
    return NextResponse.json({
      session: {
        id: sessionRow.id,
        documentNumber: sessionRow.documentNumber,
        tanggal: formatIndonesianDate(sessionRow.snapshotAt),
        gudangLabel: `${sessionRow.kodeGudang} — ${sessionRow.namaGudang}`,
        status: statusKey,
        statusLabel: STOK_OPNAME_STATUS_LABELS[statusKey] ?? sessionRow.status,
        pembuatDanFinalisator: `${sessionRow.pembuatUsername} / ${sessionRow.finalisatorUsername ?? "-"}`,
        notes: sessionRow.notes,
      },
      items: lines,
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
