import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import PDFDocument from "pdfkit";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import {
  hasPermission,
  requireAllPermissions,
  requirePermission,
  type SessionUser,
} from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { getUploadsDir } from "@/lib/uploads";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

export type ReportFormat = "csv" | "xlsx" | "pdf";

export const REPORT_TIMEZONE = "Asia/Jakarta";
export const REPORT_CSV_XLSX_MAX_ROWS = 50_000;
export const REPORT_PDF_MAX_ROWS = 2_000;
export const REPORT_EXPORT_BATCH_SIZE = 2_000;
export const REPORT_DEFAULT_PAGE_SIZE = 25;
export const REPORT_MAX_PAGE_SIZE = 100;

export interface StoreIdentity {
  businessName: string;
  logoPath: string | null;
  addressContact: string | null;
}

export interface PdfColumn {
  header: string;
  width: number;
  align?: "left" | "right" | "center";
}

export interface ReportColumnDef<TRow> {
  key: string;
  header: string;
  /** Base width in PDF points; auto-scaled to fit page content width when valuation columns are omitted. */
  pdfWidth: number;
  align?: "left" | "right" | "center";
  /** Automatically omitted from CSV, XLSX, and PDF when caller lacks valuasi_stok:view. */
  valuationOnly?: boolean;
  /** Value for CSV & XLSX (use toRawExportNumber for numeric/monetary cells — never include "Rp "). */
  exportValue: (row: TRow) => string | number | null | undefined;
  /** Value for PDF (e.g. formatted IDR). Defaults to exportValue if omitted. */
  pdfValue?: (row: TRow) => string | number | null | undefined;
}

export interface AuthorizedReportContext {
  session: SessionUser;
  format: ReportFormat | null;
  includeValuation: boolean;
  canExport: boolean;
}

export function parseReportFormat(raw: string | null): ReportFormat | null {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "csv" || normalized === "xlsx" || normalized === "pdf") {
    return normalized;
  }
  return null;
}

export function getWibTodayDateString(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function getWibDaysAgoDateString(daysAgo: number, now = new Date()): string {
  const todayStr = getWibTodayDateString(now);
  const baseUtc = new Date(`${todayStr}T00:00:00.000Z`);
  baseUtc.setUTCDate(baseUtc.getUTCDate() - daysAgo);
  return baseUtc.toISOString().slice(0, 10);
}

function isValidYmd(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function parseWibDateStart(dateStr: string): Date | null {
  const trimmed = dateStr.trim();
  if (!isValidYmd(trimmed)) return null;
  return new Date(`${trimmed}T00:00:00.000+07:00`);
}

export function parseWibDateEnd(dateStr: string): Date | null {
  const trimmed = dateStr.trim();
  if (!isValidYmd(trimmed)) return null;
  return new Date(`${trimmed}T23:59:59.999+07:00`);
}

export function parseWibDateRange(
  searchParams: URLSearchParams,
  options?: { defaultDaysAgo?: number; now?: Date }
):
  | { ok: true; startDate: string; endDate: string; startAt: Date; endAt: Date }
  | { ok: false; error: string } {
  const now = options?.now ?? new Date();
  const defaultDays = options?.defaultDaysAgo ?? 30;
  const rawStart = searchParams.get("startDate")?.trim() || "";
  const rawEnd = searchParams.get("endDate")?.trim() || "";

  const endDate = rawEnd || getWibTodayDateString(now);
  const startDate = rawStart || getWibDaysAgoDateString(defaultDays, now);

  const startAt = parseWibDateStart(startDate);
  if (!startAt) {
    return { ok: false, error: "Format tanggal mulai tidak valid (gunakan YYYY-MM-DD)." };
  }
  const endAt = parseWibDateEnd(endDate);
  if (!endAt) {
    return { ok: false, error: "Format tanggal akhir tidak valid (gunakan YYYY-MM-DD)." };
  }
  if (startAt.getTime() > endAt.getTime()) {
    return { ok: false, error: "Tanggal mulai tidak boleh melebihi tanggal akhir." };
  }

  return { ok: true, startDate, endDate, startAt, endAt };
}

export function parseReportPagination(searchParams: URLSearchParams): {
  page: number;
  pageSize: number;
  offset: number;
} {
  const rawPage = Number(searchParams.get("page") ?? "1");
  const rawSize = Number(
    searchParams.get("pageSize") ?? String(REPORT_DEFAULT_PAGE_SIZE)
  );
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawSize) && rawSize >= 1
      ? Math.min(rawSize, REPORT_MAX_PAGE_SIZE)
      : REPORT_DEFAULT_PAGE_SIZE;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function formatReportDateSlug(date = new Date()): string {
  return getWibTodayDateString(date);
}

export function formatIndonesianDate(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: REPORT_TIMEZONE,
  }).format(date);
}

export function formatIndonesianDateTime(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: REPORT_TIMEZONE,
  }).format(date);
}

export function formatReportIdr(
  value: string | number | null | undefined,
  options?: { maxFractionDigits?: number; minFractionDigits?: number }
): string {
  return formatIdrCurrency(value, options);
}

export function formatReportNumber(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return String(value);
  return num.toLocaleString("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function toRawExportNumber(
  value: string | number | null | undefined
): number | "" {
  if (value === null || value === undefined || value === "") return "";
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : "";
}

/**
 * Authorizes a Milestone 5 report request:
 * - JSON preview (no `format` param): requires `viewPermission`
 * - Export (`format=csv|xlsx|pdf`): requires both `viewPermission` and `laporan:export`
 * - Invalid `format` param: returns 400 after authenticating `viewPermission`
 */
export async function authorizeReportRequest(
  req: Request,
  viewPermission: PermissionCode
): Promise<AuthorizedReportContext | NextResponse> {
  const url = new URL(req.url);
  const rawFormat = url.searchParams.get("format");

  if (rawFormat !== null && rawFormat.trim() !== "") {
    const parsedFormat = parseReportFormat(rawFormat);
    if (!parsedFormat) {
      await requirePermission(viewPermission, req);
      return NextResponse.json(
        { error: "Format laporan harus csv, xlsx, atau pdf." },
        { status: 400 }
      );
    }
    const session = await requireAllPermissions(
      [viewPermission, "laporan:export"],
      req
    );
    return {
      session,
      format: parsedFormat,
      includeValuation: hasPermission(session, "valuasi_stok:view"),
      canExport: true,
    };
  }

  const session = await requirePermission(viewPermission, req);
  return {
    session,
    format: null,
    includeValuation: hasPermission(session, "valuasi_stok:view"),
    canExport: hasPermission(session, "laporan:export"),
  };
}

export async function getStoreIdentity(): Promise<StoreIdentity> {
  const db = getDb();
  const [settings] = await db
    .select({
      businessName: storeSettings.businessName,
      logoPath: storeSettings.logoPath,
      addressContact: storeSettings.addressContact,
    })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return {
    businessName: settings?.businessName ?? "Aplikasi Manajemen Stok",
    logoPath: settings?.logoPath ?? null,
    addressContact: settings?.addressContact ?? null,
  };
}

async function readPdfSupportedLogo(logoPath: string | null): Promise<Buffer | null> {
  if (!logoPath) return null;
  const filename = path.basename(logoPath);
  const ext = path.extname(filename).toLowerCase();
  // PDFKit supports PNG and JPEG natively
  if (ext !== ".png" && ext !== ".jpg" && ext !== ".jpeg") {
    return null;
  }
  const fullPath = path.join(getUploadsDir(), filename);
  try {
    return await fs.readFile(fullPath);
  } catch {
    return null;
  }
}

const CSV_FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (
    typeof value === "string" &&
    (CSV_FORMULA_PREFIX_REGEX.test(str) ||
      CSV_FORMULA_PREFIX_REGEX.test(str.trimStart()))
  ) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvResponse(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
  filename: string
): NextResponse {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const csvWithBom = `\uFEFF${lines.join("\r\n")}\r\n`;

  return new NextResponse(csvWithBom, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

export async function buildXlsxResponse(options: {
  sheetName: string;
  title: string;
  store: StoreIdentity;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
  filename: string;
}): Promise<NextResponse> {
  const { sheetName, title, store, headers, rows, filename } = options;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = store.businessName;
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName);

  const titleRow = sheet.addRow([store.businessName]);
  titleRow.font = { bold: true, size: 14 };
  if (store.addressContact) {
    const addrRow = sheet.addRow([store.addressContact]);
    addrRow.font = { size: 10, color: { argb: "FF475569" } };
  }
  const reportRow = sheet.addRow([
    `${title} — Dicetak ${formatIndonesianDateTime(new Date())} WIB`,
  ]);
  reportRow.font = { italic: true, size: 10, color: { argb: "FF475569" } };
  sheet.addRow([]);

  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F172A" },
    };
  });

  for (const row of rows) {
    sheet.addRow(row.map((v) => (v === null || v === undefined ? "" : v)));
  }

  headers.forEach((header, idx) => {
    const col = sheet.getColumn(idx + 1);
    let maxLen = header.length;
    for (const row of rows) {
      const cellLen = String(row[idx] ?? "").length;
      if (cellLen > maxLen) maxLen = cellLen;
    }
    col.width = Math.min(Math.max(maxLen + 4, 12), 42);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(arrayBuffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

export async function buildWhiteLabelPdfResponse(options: {
  title: string;
  subtitle?: string;
  store: StoreIdentity;
  columns: PdfColumn[];
  rows: Array<Array<string | number | null | undefined>>;
  filename: string;
  landscape?: boolean;
}): Promise<NextResponse> {
  const { title, subtitle, store, columns, rows, filename, landscape = false } =
    options;
  const logoBuffer = await readPdfSupportedLogo(store.logoPath);

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: landscape ? "landscape" : "portrait",
      margin: 40,
      bufferPages: true,
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const startX = doc.page.margins.left;
    const contentWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // White-label store header
    let headerTextX = startX;
    let headerTextWidth = contentWidth;
    const headerTopY = doc.y;

    if (logoBuffer) {
      try {
        doc.image(logoBuffer, startX, headerTopY, {
          fit: [48, 48],
        });
        headerTextX = startX + 60;
        headerTextWidth = contentWidth - 60;
      } catch {
        // Fallback cleanly if image bytes are unreadable
      }
    }

    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor("#0f172a")
      .text(store.businessName, headerTextX, headerTopY, {
        width: headerTextWidth,
      });

    if (store.addressContact) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#475569")
        .text(store.addressContact, headerTextX, doc.y + 2, {
          width: headerTextWidth,
        });
    }

    doc.y = Math.max(doc.y + 8, headerTopY + (logoBuffer ? 56 : 24));
    doc
      .moveTo(startX, doc.y)
      .lineTo(startX + contentWidth, doc.y)
      .strokeColor("#cbd5e1")
      .lineWidth(1)
      .stroke();

    doc.y += 10;
    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor("#0f172a")
      .text(title, startX, doc.y, { width: contentWidth });

    const metaLine = subtitle
      ? `${subtitle} | Dicetak: ${formatIndonesianDateTime(new Date())} WIB`
      : `Dicetak: ${formatIndonesianDateTime(new Date())} WIB`;
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#64748b")
      .text(metaLine, startX, doc.y + 2, { width: contentWidth });

    doc.y += 12;

    const drawTableHeader = () => {
      const y = doc.y;
      const rowHeight = 22;
      doc
        .rect(startX, y, contentWidth, rowHeight)
        .fillColor("#0f172a")
        .fill();

      let x = startX;
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#ffffff");
      for (const col of columns) {
        doc.text(col.header, x + 4, y + 6, {
          width: col.width - 8,
          align: col.align ?? "left",
          ellipsis: true,
          lineBreak: false,
        });
        x += col.width;
      }
      doc.y = y + rowHeight;
    };

    drawTableHeader();

    const maxY = doc.page.height - doc.page.margins.bottom - 24;

    if (rows.length === 0) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#64748b")
        .text("Tidak ada data yang sesuai dengan filter.", startX, doc.y + 10, {
          width: contentWidth,
          align: "center",
        });
    } else {
      rows.forEach((row, rowIndex) => {
        const rowHeight = 20;
        if (doc.y + rowHeight > maxY) {
          doc.addPage();
          doc.y = doc.page.margins.top;
          drawTableHeader();
        }

        const y = doc.y;
        if (rowIndex % 2 === 1) {
          doc
            .rect(startX, y, contentWidth, rowHeight)
            .fillColor("#f8fafc")
            .fill();
        }

        let x = startX;
        doc.font("Helvetica").fontSize(8.5).fillColor("#1e293b");
        columns.forEach((col, colIdx) => {
          const val = row[colIdx] === null || row[colIdx] === undefined ? "" : String(row[colIdx]);
          doc.text(val, x + 4, y + 5, {
            width: col.width - 8,
            align: col.align ?? "left",
            ellipsis: true,
            lineBreak: false,
          });
          x += col.width;
        });

        doc
          .moveTo(startX, y + rowHeight)
          .lineTo(startX + contentWidth, y + rowHeight)
          .strokeColor("#e2e8f0")
          .lineWidth(0.5)
          .stroke();

        doc.y = y + rowHeight;
      });
    }

    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i++) {
      doc.switchToPage(i);
      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#94a3b8")
        .text(
          `${store.businessName} — Halaman ${i + 1} dari ${pageRange.count}`,
          startX,
          doc.page.height - doc.page.margins.bottom + 4,
          { width: contentWidth, align: "right" }
        );
    }

    doc.end();
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

function scalePdfColumns(
  columns: readonly { header: string; pdfWidth: number; align?: "left" | "right" | "center" }[],
  landscape: boolean
): PdfColumn[] {
  // A4 portrait = 595.28pt - 80pt margins = 515pt; landscape = 841.89pt - 80pt = 761pt
  const targetWidth = landscape ? 761 : 515;
  const totalBase = columns.reduce((sum, c) => sum + c.pdfWidth, 0);
  if (totalBase <= 0) {
    const equal = Math.floor(targetWidth / Math.max(columns.length, 1));
    return columns.map((c) => ({ header: c.header, width: equal, align: c.align }));
  }
  const factor = targetWidth / totalBase;
  return columns.map((c) => ({
    header: c.header,
    width: Math.floor(c.pdfWidth * factor),
    align: c.align,
  }));
}

export async function buildUniformReportExport<TRow>(options: {
  format: ReportFormat;
  filenameBase: string;
  sheetName: string;
  title: string;
  subtitle?: string;
  landscape?: boolean;
  includeValuation: boolean;
  columns: readonly ReportColumnDef<TRow>[];
  totalCount: number;
  rows?: TRow[];
  fetchBatch?: (offset: number, limit: number) => Promise<TRow[]>;
}): Promise<NextResponse> {
  const {
    format,
    filenameBase,
    sheetName,
    title,
    subtitle,
    landscape = false,
    includeValuation,
    columns,
    totalCount,
    rows: preloadedRows,
    fetchBatch,
  } = options;

  if (format === "pdf" && totalCount > REPORT_PDF_MAX_ROWS) {
    return NextResponse.json(
      {
        error: `Ekspor PDF dibatasi maksimal ${REPORT_PDF_MAX_ROWS.toLocaleString("id-ID")} baris (ditemukan ${totalCount.toLocaleString("id-ID")} baris). Persempit rentang tanggal atau filter, atau gunakan format CSV/XLSX.`,
      },
      { status: 422 }
    );
  }

  if (
    (format === "csv" || format === "xlsx") &&
    totalCount > REPORT_CSV_XLSX_MAX_ROWS
  ) {
    return NextResponse.json(
      {
        error: `Ekspor ${format.toUpperCase()} dibatasi maksimal ${REPORT_CSV_XLSX_MAX_ROWS.toLocaleString("id-ID")} baris (ditemukan ${totalCount.toLocaleString("id-ID")} baris). Persempit rentang tanggal atau filter.`,
      },
      { status: 422 }
    );
  }

  const activeColumns = columns.filter(
    (col) => !col.valuationOnly || includeValuation
  );

  let allRows: TRow[];
  if (preloadedRows !== undefined) {
    allRows = preloadedRows;
  } else if (fetchBatch) {
    allRows = [];
    for (let offset = 0; offset < totalCount; offset += REPORT_EXPORT_BATCH_SIZE) {
      const batch = await fetchBatch(offset, REPORT_EXPORT_BATCH_SIZE);
      if (batch.length === 0) break;
      allRows.push(...batch);
      if (batch.length < REPORT_EXPORT_BATCH_SIZE) break;
    }
  } else {
    allRows = [];
  }

  const dateSlug = formatReportDateSlug();
  const filename = `${filenameBase}-${dateSlug}.${format}`;
  const headers = activeColumns.map((col) => col.header);

  if (format === "csv") {
    const csvRows = allRows.map((row) =>
      activeColumns.map((col) => col.exportValue(row))
    );
    return buildCsvResponse(headers, csvRows, filename);
  }

  const store = await getStoreIdentity();

  if (format === "xlsx") {
    const xlsxRows = allRows.map((row) =>
      activeColumns.map((col) => col.exportValue(row))
    );
    return buildXlsxResponse({
      sheetName,
      title,
      store,
      headers,
      rows: xlsxRows,
      filename,
    });
  }

  const pdfRows = allRows.map((row) =>
    activeColumns.map((col) =>
      col.pdfValue ? col.pdfValue(row) : col.exportValue(row)
    )
  );
  const pdfColumns = scalePdfColumns(activeColumns, landscape);
  const fullSubtitle = subtitle
    ? `${subtitle} — Total ${allRows.length.toLocaleString("id-ID")} baris`
    : `Total ${allRows.length.toLocaleString("id-ID")} baris`;

  return buildWhiteLabelPdfResponse({
    title,
    subtitle: fullSubtitle,
    store,
    columns: pdfColumns,
    rows: pdfRows,
    filename,
    landscape,
  });
}
