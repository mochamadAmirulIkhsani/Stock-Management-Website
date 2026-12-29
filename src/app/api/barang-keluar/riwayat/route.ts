import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { listRiwayatPengeluaran } from "@/lib/barang-keluar";
import { BARANG_KELUAR_REASON_LABELS } from "@/lib/barang-keluar-constants";
import { parsePositiveIntId } from "@/lib/master-data";
import {
  buildCsvResponse,
  buildWhiteLabelPdfResponse,
  buildXlsxResponse,
  formatIndonesianDateTime,
  formatReportDateSlug,
  getStoreIdentity,
  parseReportFormat,
} from "@/lib/reports";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

export async function GET(req: Request) {
  try {
    await requirePermission("barang_keluar:view", req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? undefined;
    const reason = url.searchParams.get("reason") ?? undefined;
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const gudangIdRaw = url.searchParams.get("gudangId");
    const pelangganIdRaw = url.searchParams.get("pelangganId");
    const barangIdRaw = url.searchParams.get("barangId");
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");
    const formatRaw = url.searchParams.get("format");

    const gudangId = gudangIdRaw
      ? (parsePositiveIntId(gudangIdRaw) ?? undefined)
      : undefined;
    const pelangganId = pelangganIdRaw
      ? (parsePositiveIntId(pelangganIdRaw) ?? undefined)
      : undefined;

    let barangId: number | undefined;
    if (barangIdRaw) {
      const parsedBarangId = parsePositiveIntId(barangIdRaw);
      if (!parsedBarangId) {
        return NextResponse.json(
          { error: "ID barang tidak valid." },
          { status: 400 }
        );
      }
      barangId = parsedBarangId;
    }

    if (formatRaw) {
      const format = parseReportFormat(formatRaw);
      if (!format) {
        return NextResponse.json(
          { error: "Format ekspor tidak valid. Gunakan csv, xlsx, atau pdf." },
          { status: 400 }
        );
      }

      const [result, store] = await Promise.all([
        listRiwayatPengeluaran({
          q,
          gudangId,
          pelangganId,
          barangId,
          reason,
          from,
          to,
          unpaginated: true,
        }),
        getStoreIdentity(),
      ]);

      const dateSlug = formatReportDateSlug();
      const headers = [
        "Tanggal",
        "Nomor Dokumen",
        "Alasan",
        "Gudang",
        "Pelanggan",
        "SKU",
        "Nama Barang",
        "Jumlah",
        "Satuan",
        "Harga Jual Satuan",
        "Subtotal Jual",
        "Status",
        "Oleh",
      ];

      const rows = result.items.map((row) => [
        formatIndonesianDateTime(new Date(row.issuedAt)),
        row.isLegacyV1 ? "Legacy v1" : (row.documentNumber ?? "—"),
        row.reason ? BARANG_KELUAR_REASON_LABELS[row.reason] : "Legacy v1",
        `${row.gudangKode} - ${row.gudangNama}`,
        row.pelangganNama ?? "—",
        row.kodeSku,
        row.namaBarang,
        row.quantity,
        row.satuanName,
        row.hargaJualSatuan ? formatIdrCurrency(row.hargaJualSatuan) : "—",
        row.subtotalJual ? formatIdrCurrency(row.subtotalJual) : "—",
        row.isVoided ? "Di-VOID" : "Terposting",
        row.dibuatOlehUsername,
      ]);

      if (format === "csv") {
        return buildCsvResponse(
          headers,
          rows,
          `riwayat-pengeluaran-${dateSlug}.csv`
        );
      }

      if (format === "xlsx") {
        return buildXlsxResponse({
          sheetName: "Riwayat Pengeluaran",
          title: "Laporan Riwayat Pengeluaran Barang",
          store,
          headers,
          rows,
          filename: `riwayat-pengeluaran-${dateSlug}.xlsx`,
        });
      }

      return buildWhiteLabelPdfResponse({
        title: "Laporan Riwayat Pengeluaran Barang",
        subtitle: `Total baris: ${result.items.length}`,
        store,
        landscape: true,
        columns: [
          { header: "Tanggal", width: 82 },
          { header: "No. Dokumen", width: 88 },
          { header: "Alasan", width: 82 },
          { header: "Gudang", width: 72 },
          { header: "Pelanggan", width: 80 },
          { header: "SKU", width: 64 },
          { header: "Nama Barang", width: 100 },
          { header: "Jumlah", width: 48, align: "right" },
          { header: "Subtotal Jual", width: 76, align: "right" },
          { header: "Status", width: 68 },
        ],
        rows: result.items.map((row) => [
          formatIndonesianDateTime(new Date(row.issuedAt)),
          row.isLegacyV1 ? "Legacy v1" : (row.documentNumber ?? "—"),
          row.reason ? BARANG_KELUAR_REASON_LABELS[row.reason] : "Legacy v1",
          row.gudangNama,
          row.pelangganNama ?? "—",
          row.kodeSku,
          row.namaBarang,
          `${row.quantity} ${row.satuanName}`,
          row.subtotalJual ? formatIdrCurrency(row.subtotalJual) : "—",
          row.isVoided ? "Di-VOID" : "Terposting",
        ]),
        filename: `riwayat-pengeluaran-${dateSlug}.pdf`,
      });
    }

    const page = pageRaw ? (parsePositiveIntId(pageRaw) ?? 1) : 1;
    const pageSize = pageSizeRaw ? (parsePositiveIntId(pageSizeRaw) ?? 20) : 20;

    const result = await listRiwayatPengeluaran({
      q,
      gudangId,
      pelangganId,
      barangId,
      reason,
      from,
      to,
      page,
      pageSize,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
