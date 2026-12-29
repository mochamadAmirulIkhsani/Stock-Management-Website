import { NextResponse } from "next/server";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { listRiwayatPenerimaan } from "@/lib/barang-masuk";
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
import {
  formatIdrCurrency,
  formatUnitCostIdr,
} from "@/lib/valuasi-stok-constants";

export async function GET(req: Request) {
  try {
    await requirePermission("barang_masuk:view", req);
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const gudangIdRaw = url.searchParams.get("gudangId");
    const pemasokIdRaw = url.searchParams.get("pemasokId");
    const barangIdRaw = url.searchParams.get("barangId");
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");
    const formatRaw = url.searchParams.get("format");

    const gudangId = gudangIdRaw
      ? (parsePositiveIntId(gudangIdRaw) ?? undefined)
      : undefined;
    const pemasokId = pemasokIdRaw
      ? (parsePositiveIntId(pemasokIdRaw) ?? undefined)
      : undefined;
    const barangId = barangIdRaw
      ? (parsePositiveIntId(barangIdRaw) ?? undefined)
      : undefined;
    const page = pageRaw ? (parsePositiveIntId(pageRaw) ?? 1) : 1;
    const pageSize = pageSizeRaw ? (parsePositiveIntId(pageSizeRaw) ?? 25) : 25;

    if (formatRaw) {
      const format = parseReportFormat(formatRaw);
      if (!format) {
        return NextResponse.json(
          { error: "Format ekspor tidak valid. Gunakan csv, xlsx, atau pdf." },
          { status: 400 }
        );
      }

      const [result, store] = await Promise.all([
        listRiwayatPenerimaan({
          q,
          status,
          gudangId,
          pemasokId,
          barangId,
          from,
          to,
          exportAll: true,
        }),
        getStoreIdentity(),
      ]);

      const dateSlug = formatReportDateSlug();
      const headers = [
        "Tanggal",
        "Nomor Dokumen",
        "Status",
        "Gudang",
        "Pemasok",
        "Kode SKU",
        "Nama Barang",
        "Jumlah",
        "Satuan",
        "Harga Beli Satuan",
        "Subtotal",
        "Dicatat Oleh",
        "Catatan",
      ];

      const rows = result.items.map((row) => {
        const statusLabel = row.isLegacyV1
          ? row.isVoided
            ? "Legacy v1 (Di-VOID)"
            : "Legacy v1"
          : row.isVoided
            ? "Di-VOID"
            : "Terposting";
        return [
          formatIndonesianDateTime(new Date(row.receivedAt ?? row.createdAt)),
          row.documentNumber ?? "Legacy v1",
          statusLabel,
          `${row.gudangKode} - ${row.gudangNama}`,
          row.pemasokNama ?? "—",
          row.kodeSku,
          row.namaBarang,
          row.quantity,
          row.satuanName,
          row.unitCost !== null ? formatUnitCostIdr(row.unitCost) : "—",
          row.totalCostDelta !== null
            ? formatIdrCurrency(row.totalCostDelta)
            : "—",
          row.createdByUsername,
          row.note ?? "",
        ];
      });

      if (format === "csv") {
        return buildCsvResponse(
          headers,
          rows,
          `riwayat-penerimaan-${dateSlug}.csv`
        );
      }

      if (format === "xlsx") {
        return buildXlsxResponse({
          sheetName: "Riwayat Penerimaan",
          title: "Riwayat Penerimaan Barang Masuk",
          store,
          headers,
          rows,
          filename: `riwayat-penerimaan-${dateSlug}.xlsx`,
        });
      }

      return buildWhiteLabelPdfResponse({
        title: "Riwayat Penerimaan Barang Masuk",
        subtitle: `Total ${result.items.length} baris penerimaan`,
        store,
        landscape: true,
        columns: [
          { header: "Tanggal", width: 82 },
          { header: "Nomor Dokumen", width: 88 },
          { header: "Status", width: 64 },
          { header: "Gudang", width: 80 },
          { header: "Pemasok", width: 84 },
          { header: "SKU / Barang", width: 120 },
          { header: "Jumlah", width: 58, align: "right" },
          { header: "Harga Beli", width: 72, align: "right" },
          { header: "Subtotal", width: 76, align: "right" },
          { header: "Petugas", width: 40 },
        ],
        rows: result.items.map((row) => [
          formatIndonesianDateTime(new Date(row.receivedAt ?? row.createdAt)),
          row.documentNumber ?? "Legacy v1",
          row.isLegacyV1 ? "Legacy v1" : row.isVoided ? "Di-VOID" : "Terposting",
          row.gudangNama,
          row.pemasokNama ?? "—",
          `${row.kodeSku} ${row.namaBarang}`,
          `${row.quantity} ${row.satuanName}`,
          row.unitCost !== null ? formatUnitCostIdr(row.unitCost) : "—",
          row.totalCostDelta !== null
            ? formatIdrCurrency(row.totalCostDelta)
            : "—",
          row.createdByUsername,
        ]),
        filename: `riwayat-penerimaan-${dateSlug}.pdf`,
      });
    }

    const result = await listRiwayatPenerimaan({
      q,
      status,
      gudangId,
      pemasokId,
      barangId,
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
