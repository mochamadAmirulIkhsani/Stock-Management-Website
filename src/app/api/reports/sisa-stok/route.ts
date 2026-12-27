import { and, asc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, satuan } from "@/db/schema";
import { authErrorResponse, requireRole } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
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
  const sisa = Number(sisaStok);
  const min = Number(stokMinimum);
  if (sisa <= 0) return "Habis";
  if (sisa <= min) return "Stok Menipis";
  return "Aman";
}

export async function GET(req: Request) {
  try {
    await requireRole(["ADMIN"], req);
    const url = new URL(req.url);
    const format = parseReportFormat(url.searchParams.get("format"));
    if (!format) {
      return NextResponse.json(
        { error: "Format laporan harus csv, xlsx, atau pdf." },
        { status: 400 }
      );
    }

    const q = url.searchParams.get("q")?.trim() ?? "";
    const kategoriIdParam = url.searchParams.get("kategoriId")?.trim() ?? "";
    const statusParam = (url.searchParams.get("status")?.trim() ?? "semua").toLowerCase();
    const archivedParam = (url.searchParams.get("archived")?.trim() ?? "false").toLowerCase();

    const conditions: SQL[] = [];

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(or(ilike(barang.kodeSku, pattern), ilike(barang.namaBarang, pattern))!);
    }

    if (kategoriIdParam === "none") {
      conditions.push(isNull(barang.kategoriId));
    } else if (kategoriIdParam) {
      const katId = parsePositiveIntId(kategoriIdParam);
      if (!katId) {
        return NextResponse.json({ error: "Filter kategori tidak valid." }, { status: 400 });
      }
      conditions.push(eq(barang.kategoriId, katId));
    }

    if (archivedParam === "true") {
      conditions.push(eq(barang.isArchived, true));
    } else if (archivedParam === "false") {
      conditions.push(eq(barang.isArchived, false));
    } else if (archivedParam !== "all") {
      return NextResponse.json({ error: "Filter arsip tidak valid." }, { status: 400 });
    }

    if (statusParam === "habis") {
      conditions.push(sql`${barang.sisaStok} <= 0`);
    } else if (statusParam === "menipis" || statusParam === "stok_menipis") {
      conditions.push(sql`${barang.sisaStok} > 0 AND ${barang.sisaStok} <= ${barang.stokMinimum}`);
    } else if (statusParam === "aman") {
      conditions.push(sql`${barang.sisaStok} > ${barang.stokMinimum}`);
    } else if (statusParam !== "semua") {
      return NextResponse.json({ error: "Filter status stok tidak valid." }, { status: 400 });
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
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
