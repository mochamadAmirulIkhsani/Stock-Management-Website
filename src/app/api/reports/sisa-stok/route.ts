import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, satuan } from "@/db/schema";
import { authErrorResponse, requireAllPermissions } from "@/lib/auth";
import { buildBarangFilters } from "@/lib/master-data";
import { parseDecimalToCents } from "@/lib/mutasi-stok";
import {
  buildCsvResponse,
  buildWhiteLabelPdfResponse,
  buildXlsxResponse,
  formatReportDateSlug,
  getStoreIdentity,
  parseReportFormat,
} from "@/lib/reports";

function computeStatusLabel(
  sisaStok: string,
  stokMinimum: string,
  isArchived: boolean
): string {
  if (isArchived) return "Diarsipkan";
  const sisaCents = parseDecimalToCents(sisaStok);
  const minCents = parseDecimalToCents(stokMinimum);
  if (sisaCents <= 0) return "Habis";
  if (sisaCents <= minCents) return "Stok Menipis";
  return "Aman";
}

export async function GET(req: Request) {
  try {
    await requireAllPermissions(["laporan_inventaris:view", "laporan:export"], req);
    const url = new URL(req.url);
    const format = parseReportFormat(url.searchParams.get("format"));
    if (!format) {
      return NextResponse.json(
        { error: "Format laporan harus csv, xlsx, atau pdf." },
        { status: 400 }
      );
    }

    const filterResult = buildBarangFilters(url.searchParams);
    if (!filterResult.ok) {
      return NextResponse.json({ error: filterResult.error }, { status: 400 });
    }
    const { whereClause } = filterResult;
    const db = getDb();

    const [store, items] = await Promise.all([
      getStoreIdentity(),
      db
        .select({
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          kategoriName: kategori.name,
          satuanName: satuan.name,
          sisaStok: barang.sisaStok,
          stokMinimum: barang.stokMinimum,
          isArchived: barang.isArchived,
        })
        .from(barang)
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
        .where(whereClause)
        .orderBy(asc(barang.namaBarang), asc(barang.id)),
    ]);

    const dateSlug = formatReportDateSlug();
    const filename = `laporan-sisa-stok-${dateSlug}.${format}`;
    const headers = [
      "Kode SKU",
      "Nama Barang",
      "Kategori",
      "Satuan",
      "Sisa Stok",
      "Stok Minimum",
      "Status",
    ];
    const rows = items.map((item) => [
      item.kodeSku,
      item.namaBarang,
      item.kategoriName ?? "-",
      item.satuanName,
      item.sisaStok,
      item.stokMinimum,
      computeStatusLabel(item.sisaStok, item.stokMinimum, item.isArchived),
    ]);

    if (format === "csv") {
      return buildCsvResponse(headers, rows, filename);
    }

    if (format === "xlsx") {
      return buildXlsxResponse({
        sheetName: "Sisa Stok",
        title: "Laporan Sisa Stok",
        store,
        headers,
        rows,
        filename,
      });
    }

    return buildWhiteLabelPdfResponse({
      title: "Laporan Sisa Stok",
      subtitle: `Total ${rows.length} barang`,
      store,
      columns: [
        { header: "Kode SKU", width: 85 },
        { header: "Nama Barang", width: 145 },
        { header: "Kategori", width: 75 },
        { header: "Satuan", width: 50 },
        { header: "Sisa Stok", width: 55, align: "right" },
        { header: "Stok Min", width: 55, align: "right" },
        { header: "Status", width: 50 },
      ],
      rows,
      filename,
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
