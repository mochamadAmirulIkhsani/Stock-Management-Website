import { NextResponse } from "next/server";
import {
  authErrorResponse,
  hasPermission,
  requireAnyPermission,
} from "@/lib/auth";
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
import { listRiwayatPembelian } from "@/lib/riwayat-pembelian";
import {
  RIWAYAT_PEMBELIAN_DOC_TYPE_LABELS,
  type RiwayatPembelianDocType,
} from "@/lib/riwayat-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

function parseDocumentType(
  raw: string | null
): RiwayatPembelianDocType | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === "PO" || upper === "RET") return upper;
  return undefined;
}

export async function GET(req: Request) {
  try {
    const user = await requireAnyPermission(
      ["pesanan_pembelian:view", "retur_pembelian:view"],
      req
    );

    const allowedDocumentTypes: RiwayatPembelianDocType[] = [];
    if (hasPermission(user, "pesanan_pembelian:view")) {
      allowedDocumentTypes.push("PO");
    }
    if (hasPermission(user, "retur_pembelian:view")) {
      allowedDocumentTypes.push("RET");
    }

    const url = new URL(req.url);
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const documentType = parseDocumentType(url.searchParams.get("documentType"));
    const pemasokIdRaw = url.searchParams.get("pemasokId");
    const gudangIdRaw = url.searchParams.get("gudangId");
    const barangIdRaw = url.searchParams.get("barangId");
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");
    const formatRaw = url.searchParams.get("format");

    const pemasokId = pemasokIdRaw
      ? (parsePositiveIntId(pemasokIdRaw) ?? undefined)
      : undefined;
    const gudangId = gudangIdRaw
      ? (parsePositiveIntId(gudangIdRaw) ?? undefined)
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
        listRiwayatPembelian({
          from,
          to,
          pemasokId,
          gudangId,
          barangId,
          documentType,
          allowedDocumentTypes,
          status,
          q,
          exportAll: true,
        }),
        getStoreIdentity(),
      ]);

      const dateSlug = formatReportDateSlug();
      const headers = [
        "Tanggal",
        "Jenis Dokumen",
        "Nomor Dokumen",
        "Status",
        "Pemasok",
        "Gudang",
        "Jumlah Baris",
        "Total Jumlah",
        "Nilai (IDR)",
        "Referensi",
        "Dibuat Oleh",
        "Catatan",
      ];

      const rows = result.items.map((row) => [
        formatIndonesianDateTime(new Date(row.documentDate)),
        RIWAYAT_PEMBELIAN_DOC_TYPE_LABELS[row.documentType],
        row.documentNumber,
        row.statusLabel,
        `${row.pemasokKode} - ${row.pemasokNama}`,
        `${row.gudangKode} - ${row.gudangNama}`,
        row.itemCount,
        row.totalQuantity,
        formatIdrCurrency(row.totalValueIdr),
        row.referenceNumber ?? "-",
        row.createdByUsername,
        row.notes ?? "",
      ]);

      if (format === "csv") {
        return buildCsvResponse(
          headers,
          rows,
          `riwayat-pembelian-${dateSlug}.csv`
        );
      }

      if (format === "xlsx") {
        return buildXlsxResponse({
          sheetName: "Riwayat Pembelian",
          title: "Riwayat Pembelian (PO & Retur Pembelian)",
          store,
          headers,
          rows,
          filename: `riwayat-pembelian-${dateSlug}.xlsx`,
        });
      }

      return buildWhiteLabelPdfResponse({
        title: "Riwayat Pembelian (Pesanan & Retur Pembelian)",
        subtitle: `Total ${result.items.length} dokumen`,
        store,
        landscape: true,
        columns: [
          { header: "Tanggal", width: 82 },
          { header: "Jenis", width: 42 },
          { header: "Nomor Dokumen", width: 96 },
          { header: "Status", width: 78 },
          { header: "Pemasok", width: 110 },
          { header: "Gudang", width: 88 },
          { header: "Jumlah", width: 52, align: "right" },
          { header: "Nilai (IDR)", width: 96, align: "right" },
          { header: "Referensi", width: 76 },
          { header: "Petugas", width: 42 },
        ],
        rows: result.items.map((row) => [
          formatIndonesianDateTime(new Date(row.documentDate)),
          row.documentType,
          row.documentNumber,
          row.statusLabel,
          row.pemasokNama,
          row.gudangNama,
          row.totalQuantity,
          formatIdrCurrency(row.totalValueIdr),
          row.referenceNumber ?? "-",
          row.createdByUsername,
        ]),
        filename: `riwayat-pembelian-${dateSlug}.pdf`,
      });
    }

    const result = await listRiwayatPembelian({
      from,
      to,
      pemasokId,
      gudangId,
      barangId,
      documentType,
      allowedDocumentTypes,
      status,
      q,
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
