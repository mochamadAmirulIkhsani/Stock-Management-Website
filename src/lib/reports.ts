import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import PDFDocument from "pdfkit";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getUploadsDir } from "@/lib/uploads";

export type ReportFormat = "csv" | "xlsx" | "pdf";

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

export function parseReportFormat(raw: string | null): ReportFormat | null {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "csv" || normalized === "xlsx" || normalized === "pdf") {
    return normalized;
  }
  return null;
}

export function formatReportDateSlug(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function formatIndonesianDateTime(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(date);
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

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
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
