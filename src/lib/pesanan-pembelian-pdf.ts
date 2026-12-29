import fs from "node:fs/promises";
import path from "node:path";
import { isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import PDFDocument from "pdfkit";
import { getDb, type AppDatabase } from "@/db";
import { storeSettings } from "@/db/schema";
import {
  PO_STATUS_LABELS,
  type PesananPembelianDetailView,
} from "@/lib/pesanan-pembelian-constants";
import { getUploadsDir } from "@/lib/uploads";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

function formatIdDate(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso));
}

async function readLogoBuffer(logoPath: string | null): Promise<Buffer | null> {
  if (!logoPath) return null;
  const filename = path.basename(logoPath);
  const ext = path.extname(filename).toLowerCase();
  if (ext !== ".png" && ext !== ".jpg" && ext !== ".jpeg") return null;
  try {
    return await fs.readFile(path.join(getUploadsDir(), filename));
  } catch {
    return null;
  }
}

export async function buildPesananPembelianPdfResponse(
  po: PesananPembelianDetailView,
  db: AppDatabase = getDb()
): Promise<NextResponse> {
  const [store] = await db
    .select({
      businessName: storeSettings.businessName,
      logoPath: storeSettings.logoPath,
      addressContact: storeSettings.addressContact,
      npwp: storeSettings.npwp,
      telepon: storeSettings.telepon,
      emailUsaha: storeSettings.emailUsaha,
      website: storeSettings.website,
    })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  const businessName = store?.businessName ?? "Aplikasi Manajemen Stok";
  const logoBuffer = await readLogoBuffer(store?.logoPath ?? null);

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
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

    // Header: Business Profile (Profil Usaha)
    const headerTopY = doc.y;
    let textX = startX;
    let textWidth = contentWidth - 170;

    if (logoBuffer) {
      try {
        doc.image(logoBuffer, startX, headerTopY, { fit: [48, 48] });
        textX = startX + 58;
        textWidth = contentWidth - 228;
      } catch {
        // Ignore unreadable logo bytes
      }
    }

    doc
      .font("Helvetica-Bold")
      .fontSize(14)
      .fillColor("#0f172a")
      .text(businessName, textX, headerTopY, { width: textWidth });

    const contactLines: string[] = [];
    if (store?.addressContact) contactLines.push(store.addressContact);
    const metaParts: string[] = [];
    if (store?.telepon) metaParts.push(`Telp: ${store.telepon}`);
    if (store?.emailUsaha) metaParts.push(`Email: ${store.emailUsaha}`);
    if (store?.website) metaParts.push(store.website);
    if (metaParts.length > 0) contactLines.push(metaParts.join(" | "));
    if (store?.npwp) contactLines.push(`NPWP: ${store.npwp}`);

    if (contactLines.length > 0) {
      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor("#475569")
        .text(contactLines.join("\n"), textX, doc.y + 2, { width: textWidth });
    }

    // Right title badge
    doc
      .font("Helvetica-Bold")
      .fontSize(14)
      .fillColor("#0f172a")
      .text("PESANAN PEMBELIAN", startX + contentWidth - 165, headerTopY, {
        width: 165,
        align: "right",
      });
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#0284c7")
      .text(po.documentNumber, startX + contentWidth - 165, headerTopY + 18, {
        width: 165,
        align: "right",
      });
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#475569")
      .text(
        `Status: ${PO_STATUS_LABELS[po.status]}`,
        startX + contentWidth - 165,
        headerTopY + 32,
        { width: 165, align: "right" }
      );

    doc.y = Math.max(doc.y + 10, headerTopY + 56);
    doc
      .moveTo(startX, doc.y)
      .lineTo(startX + contentWidth, doc.y)
      .strokeColor("#cbd5e1")
      .lineWidth(1)
      .stroke();

    // Two-column info block: Pemasok & Detail PO
    doc.y += 10;
    const infoTopY = doc.y;
    const halfWidth = (contentWidth - 16) / 2;

    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .fillColor("#0f172a")
      .text("Kepada (Pemasok):", startX, infoTopY, { width: halfWidth });
    const supLines = [`${po.pemasokNama} (${po.pemasokKode})`];
    if (po.pemasokContactPerson) supLines.push(`UP: ${po.pemasokContactPerson}`);
    if (po.pemasokAddress) supLines.push(po.pemasokAddress);
    if (po.pemasokPhone || po.pemasokEmail) {
      supLines.push(
        [po.pemasokPhone, po.pemasokEmail].filter(Boolean).join(" | ")
      );
    }
    if (po.pemasokNpwp) supLines.push(`NPWP: ${po.pemasokNpwp}`);
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#334155")
      .text(supLines.join("\n"), startX, infoTopY + 13, { width: halfWidth });
    const leftBottomY = doc.y;

    const rightX = startX + halfWidth + 16;
    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .fillColor("#0f172a")
      .text("Informasi Pesanan:", rightX, infoTopY, { width: halfWidth });
    const poInfoLines = [
      `Tanggal PO: ${formatIdDate(po.poDate)}`,
      `Estimasi Tiba: ${formatIdDate(po.expectedDate)}`,
      `Termin Pembayaran: ${po.paymentTermsDays} hari`,
      `Gudang Tujuan: ${po.gudangKode} — ${po.gudangNama}`,
    ];
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#334155")
      .text(poInfoLines.join("\n"), rightX, infoTopY + 13, {
        width: halfWidth,
      });

    doc.y = Math.max(leftBottomY, doc.y) + 14;

    // Line items table (total width = 515pt on A4 with 40pt margins)
    const cols = [
      { header: "SKU", width: 65, align: "left" as const },
      { header: "Nama Barang", width: 135, align: "left" as const },
      { header: "Jumlah", width: 55, align: "right" as const },
      { header: "Harga Satuan", width: 70, align: "right" as const },
      { header: "Diskon", width: 55, align: "right" as const },
      { header: "Harga Netto", width: 65, align: "right" as const },
      { header: "Subtotal", width: 70, align: "right" as const },
    ];

    const drawHeader = () => {
      const y = doc.y;
      doc.rect(startX, y, contentWidth, 20).fillColor("#0f172a").fill();
      let x = startX;
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#ffffff");
      for (const c of cols) {
        doc.text(c.header, x + 3, y + 6, {
          width: c.width - 6,
          align: c.align,
          lineBreak: false,
        });
        x += c.width;
      }
      doc.y = y + 20;
    };

    drawHeader();
    const maxY = doc.page.height - doc.page.margins.bottom - 100;

    po.items.forEach((item, idx) => {
      const rowH = 20;
      if (doc.y + rowH > maxY) {
        doc.addPage();
        doc.y = doc.page.margins.top;
        drawHeader();
      }
      const y = doc.y;
      if (idx % 2 === 1) {
        doc.rect(startX, y, contentWidth, rowH).fillColor("#f8fafc").fill();
      }

      const discLabel =
        item.discountType === "PERCENT"
          ? `${item.discountValue}%`
          : item.discountType === "NOMINAL"
            ? formatIdrCurrency(item.discountValue)
            : "-";

      const vals = [
        item.kodeSku,
        item.namaBarang,
        `${item.quantityOrdered} ${item.satuanName}`,
        formatIdrCurrency(item.unitPrice),
        discLabel,
        formatIdrCurrency(item.netUnitPrice),
        formatIdrCurrency(item.lineSubtotalNet),
      ];

      let x = startX;
      doc.font("Helvetica").fontSize(8).fillColor("#1e293b");
      cols.forEach((c, ci) => {
        doc.text(vals[ci] ?? "", x + 3, y + 6, {
          width: c.width - 6,
          align: c.align,
          ellipsis: true,
          lineBreak: false,
        });
        x += c.width;
      });

      doc
        .moveTo(startX, y + rowH)
        .lineTo(startX + contentWidth, y + rowH)
        .strokeColor("#e2e8f0")
        .lineWidth(0.5)
        .stroke();

      doc.y = y + rowH;
    });

    // Summary totals box
    doc.y += 12;
    const sumX = startX + contentWidth - 220;
    const sumW = 220;

    const drawSumRow = (label: string, value: string, bold = false) => {
      const y = doc.y;
      doc
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(bold ? 10 : 8.5)
        .fillColor("#0f172a");
      doc.text(label, sumX, y, { width: 110, align: "left" });
      doc.text(value, sumX + 110, y, { width: sumW - 110, align: "right" });
      doc.y = y + (bold ? 16 : 14);
    };

    drawSumRow("Subtotal Netto", formatIdrCurrency(po.subtotalNet));
    drawSumRow(`PPN (${po.ppnPercent}%)`, formatIdrCurrency(po.ppnAmount));
    doc
      .moveTo(sumX, doc.y)
      .lineTo(sumX + sumW, doc.y)
      .strokeColor("#94a3b8")
      .lineWidth(0.8)
      .stroke();
    doc.y += 4;
    drawSumRow("Grand Total", formatIdrCurrency(po.grandTotal), true);

    if (po.notes) {
      doc.y += 8;
      doc
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .fillColor("#0f172a")
        .text("Catatan:", startX, doc.y);
      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor("#475569")
        .text(po.notes, startX, doc.y + 2, { width: contentWidth });
    }

    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i++) {
      doc.switchToPage(i);
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#94a3b8")
        .text(
          `${businessName} — ${po.documentNumber} — Halaman ${i + 1} dari ${pageRange.count}`,
          startX,
          doc.page.height - doc.page.margins.bottom + 4,
          { width: contentWidth, align: "right" }
        );
    }

    doc.end();
  });

  const safeSlug = po.documentNumber.replace(/[^A-Za-z0-9_-]/g, "_");
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeSlug}.pdf"`,
    },
  });
}
