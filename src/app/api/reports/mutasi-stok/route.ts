import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, mutasiStok, satuan, users } from "@/db/schema";
import { authErrorResponse, requireAllPermissions } from "@/lib/auth";
import { buildMutasiStokFilters } from "@/lib/mutasi-stok";
import {
  buildCsvResponse,
  buildWhiteLabelPdfResponse,
  buildXlsxResponse,
  formatIndonesianDateTime,
  formatReportDateSlug,
  getStoreIdentity,
  parseReportFormat,
} from "@/lib/reports";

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

    const filterResult = buildMutasiStokFilters(url.searchParams);
    if (!filterResult.ok) {
      return NextResponse.json({ error: filterResult.error }, { status: 400 });
    }
    const { whereClause } = filterResult;
    const db = getDb();

    const [store, items] = await Promise.all([
      getStoreIdentity(),
      db
        .select({
          id: mutasiStok.id,
          createdAt: mutasiStok.createdAt,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          satuanName: satuan.name,
          type: mutasiStok.type,
          quantityDelta: mutasiStok.quantityDelta,
          resultingBalance: mutasiStok.resultingBalance,
          note: mutasiStok.note,
          dibuatOlehUsername: users.username,
        })
        .from(mutasiStok)
        .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .innerJoin(users, eq(mutasiStok.dibuatOleh, users.id))
        .where(whereClause)
        .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id)),
    ]);

    const dateSlug = formatReportDateSlug();
    const filename = `laporan-mutasi-stok-${dateSlug}.${format}`;
    const headers = [
      "Tanggal",
      "Kode SKU",
      "Nama Barang",
      "Jenis",
      "Perubahan",
      "Sisa Stok",
      "Satuan",
      "Catatan",
      "Dibuat Oleh",
    ];
    const rows = items.map((item) => [
      formatIndonesianDateTime(item.createdAt),
      item.kodeSku,
      item.namaBarang,
      item.type,
      item.quantityDelta,
      item.resultingBalance,
      item.satuanName,
      item.note ?? "-",
      item.dibuatOlehUsername,
    ]);

    if (format === "csv") {
      return buildCsvResponse(headers, rows, filename);
    }

    if (format === "xlsx") {
      return buildXlsxResponse({
        sheetName: "Mutasi Stok",
        title: "Laporan Riwayat Mutasi Stok",
        store,
        headers,
        rows,
        filename,
      });
    }

    return buildWhiteLabelPdfResponse({
      title: "Laporan Riwayat Mutasi Stok",
      subtitle: `Total ${rows.length} mutasi`,
      store,
      landscape: true,
      columns: [
        { header: "Tanggal", width: 95 },
        { header: "Kode SKU", width: 75 },
        { header: "Nama Barang", width: 135 },
        { header: "Jenis", width: 52 },
        { header: "Perubahan", width: 62, align: "right" },
        { header: "Sisa Stok", width: 62, align: "right" },
        { header: "Satuan", width: 45 },
        { header: "Catatan", width: 165 },
        { header: "Oleh", width: 70 },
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
