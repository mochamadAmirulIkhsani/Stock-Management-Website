import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, mutasiStok, satuan, users } from "@/db/schema";
import { authErrorResponse, requireRole } from "@/lib/auth";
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

const ALLOWED_TYPES = new Set(["MASUK", "KELUAR", "OPNAME", "VOID"]);
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateBound(raw: string, bound: "start" | "end"): Date | null {
  if (DATE_ONLY_RE.test(raw)) {
    const suffix = bound === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
    const parsed = new Date(`${raw}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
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

    const barangIdParam = url.searchParams.get("barangId")?.trim() ?? "";
    const typeParam = url.searchParams.get("type")?.trim().toUpperCase() ?? "";
    const dibuatOlehParam = url.searchParams.get("dibuatOleh")?.trim() ?? "";
    const startDateParam = url.searchParams.get("startDate")?.trim() ?? "";
    const endDateParam = url.searchParams.get("endDate")?.trim() ?? "";

    const conditions: SQL[] = [];

    if (barangIdParam) {
      const bId = parsePositiveIntId(barangIdParam);
      if (!bId) {
        return NextResponse.json({ error: "Filter barang tidak valid." }, { status: 400 });
      }
      conditions.push(eq(mutasiStok.barangId, bId));
    }

    if (typeParam) {
      if (!ALLOWED_TYPES.has(typeParam)) {
        return NextResponse.json({ error: "Filter jenis mutasi tidak valid." }, { status: 400 });
      }
      conditions.push(
        eq(mutasiStok.type, typeParam as "MASUK" | "KELUAR" | "OPNAME" | "VOID")
      );
    }

    if (dibuatOlehParam) {
      const actorId = parsePositiveIntId(dibuatOlehParam);
      if (!actorId) {
        return NextResponse.json({ error: "Filter pembuat tidak valid." }, { status: 400 });
      }
      conditions.push(eq(mutasiStok.dibuatOleh, actorId));
    }

    if (startDateParam) {
      const startDate = parseDateBound(startDateParam, "start");
      if (!startDate) {
        return NextResponse.json({ error: "Format tanggal mulai tidak valid." }, { status: 400 });
      }
      conditions.push(gte(mutasiStok.createdAt, startDate));
    }

    if (endDateParam) {
      const endDate = parseDateBound(endDateParam, "end");
      if (!endDate) {
        return NextResponse.json({ error: "Format tanggal akhir tidak valid." }, { status: 400 });
      }
      conditions.push(lte(mutasiStok.createdAt, endDate));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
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
