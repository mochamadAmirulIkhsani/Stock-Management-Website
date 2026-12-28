import { and, asc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { authErrorResponse, requirePermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { escapeIlike } from "@/lib/sql-utils";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export async function GET(req: Request) {
  try {
    await requirePermission("stok:view", req);

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const gudangIdParam = (url.searchParams.get("gudangId") ?? "").trim();
    const kategoriIdParam = (url.searchParams.get("kategoriId") ?? "").trim();
    const merekIdParam = (url.searchParams.get("merekId") ?? "").trim();
    const statusParam = (
      url.searchParams.get("status") ?? "semua"
    )
      .trim()
      .toLowerCase();
    const pageRaw = url.searchParams.get("page");
    const pageSizeRaw = url.searchParams.get("pageSize");

    const page = pageRaw ? parsePositiveIntId(pageRaw) ?? 1 : 1;
    const requestedSize = pageSizeRaw
      ? parsePositiveIntId(pageSizeRaw) ?? DEFAULT_PAGE_SIZE
      : DEFAULT_PAGE_SIZE;
    const pageSize = Math.min(requestedSize, MAX_PAGE_SIZE);
    const offset = (page - 1) * pageSize;

    let selectedGudangId: number | null = null;
    if (gudangIdParam && gudangIdParam !== "all") {
      selectedGudangId = parsePositiveIntId(gudangIdParam);
      if (!selectedGudangId) {
        return NextResponse.json(
          { error: "Filter gudang tidak valid." },
          { status: 400 }
        );
      }
    }

    let kategoriFilter: number | "none" | null = null;
    if (kategoriIdParam === "none") {
      kategoriFilter = "none";
    } else if (kategoriIdParam) {
      const parsed = parsePositiveIntId(kategoriIdParam);
      if (!parsed) {
        return NextResponse.json(
          { error: "Filter kategori tidak valid." },
          { status: 400 }
        );
      }
      kategoriFilter = parsed;
    }

    let merekFilter: number | "none" | null = null;
    if (merekIdParam === "none") {
      merekFilter = "none";
    } else if (merekIdParam) {
      const parsed = parsePositiveIntId(merekIdParam);
      if (!parsed) {
        return NextResponse.json(
          { error: "Filter merek tidak valid." },
          { status: 400 }
        );
      }
      merekFilter = parsed;
    }

    if (
      statusParam !== "semua" &&
      statusParam !== "menipis" &&
      statusParam !== "habis" &&
      statusParam !== "aman"
    ) {
      return NextResponse.json(
        { error: "Filter status stok tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();

    // Detect if M2.2 merek table & barang.merek_id column exist
    const merekCheck = await db.execute<{ has_merek: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'barang'
          AND column_name = 'merek_id'
      ) AND to_regclass('public.merek') IS NOT NULL AS has_merek
    `);
    const hasMerek = Boolean(merekCheck.rows[0]?.has_merek);

    if (selectedGudangId !== null) {
      const [g] = await db
        .select({
          id: gudang.id,
          kodeGudang: gudang.kodeGudang,
          namaGudang: gudang.namaGudang,
        })
        .from(gudang)
        .where(eq(gudang.id, selectedGudangId))
        .limit(1);

      if (!g) {
        return NextResponse.json(
          { error: "Gudang tidak ditemukan." },
          { status: 404 }
        );
      }
    }

    // Build dynamic WHERE conditions on barang (+ stok_gudang when selectedGudangId is set)
    const whereParts = [sql`b.is_archived = false`];

    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      whereParts.push(
        sql`(b.kode_sku ILIKE ${pattern} OR b.nama_barang ILIKE ${pattern})`
      );
    }

    if (kategoriFilter === "none") {
      whereParts.push(sql`b.kategori_id IS NULL`);
    } else if (typeof kategoriFilter === "number") {
      whereParts.push(sql`b.kategori_id = ${kategoriFilter}`);
    }

    if (merekFilter !== null) {
      if (hasMerek) {
        if (merekFilter === "none") {
          whereParts.push(sql`b.merek_id IS NULL`);
        } else {
          whereParts.push(sql`b.merek_id = ${merekFilter}`);
        }
      } else if (typeof merekFilter === "number") {
        // No merek table yet -> no items can match a specific merekId
        whereParts.push(sql`FALSE`);
      }
    }

    if (selectedGudangId !== null) {
      if (statusParam === "habis") {
        whereParts.push(sql`COALESCE(sg.sisa_stok, 0) <= 0`);
      } else if (statusParam === "menipis") {
        // Low stock in this warehouse (per-warehouse stok_minimum) OR global low stock
        whereParts.push(sql`(
          (sg.stok_minimum IS NOT NULL AND COALESCE(sg.sisa_stok, 0) <= sg.stok_minimum)
          OR (sg.stok_minimum IS NULL AND b.stok_minimum > 0 AND b.sisa_stok <= b.stok_minimum AND COALESCE(sg.sisa_stok, 0) > 0)
        )`);
      } else if (statusParam === "aman") {
        whereParts.push(sql`(
          COALESCE(sg.sisa_stok, 0) > 0
          AND (sg.stok_minimum IS NULL OR COALESCE(sg.sisa_stok, 0) > sg.stok_minimum)
          AND (b.stok_minimum <= 0 OR b.sisa_stok > b.stok_minimum)
        )`);
      }
    } else {
      if (statusParam === "habis") {
        whereParts.push(sql`b.sisa_stok <= 0`);
      } else if (statusParam === "menipis") {
        whereParts.push(sql`(
          (b.stok_minimum > 0 AND b.sisa_stok <= b.stok_minimum)
          OR EXISTS (
            SELECT 1 FROM stok_gudang sg2
            JOIN gudang g2 ON g2.id = sg2.gudang_id AND g2.is_archived = false
            WHERE sg2.barang_id = b.id
              AND sg2.stok_minimum IS NOT NULL
              AND sg2.sisa_stok <= sg2.stok_minimum
          )
        )`);
      } else if (statusParam === "aman") {
        whereParts.push(sql`(
          b.sisa_stok > 0
          AND (b.stok_minimum <= 0 OR b.sisa_stok > b.stok_minimum)
          AND NOT EXISTS (
            SELECT 1 FROM stok_gudang sg2
            JOIN gudang g2 ON g2.id = sg2.gudang_id AND g2.is_archived = false
            WHERE sg2.barang_id = b.id
              AND sg2.stok_minimum IS NOT NULL
              AND sg2.sisa_stok <= sg2.stok_minimum
          )
        )`);
      }
    }

    const whereSql = sql.join(whereParts, sql` AND `);
    const merekJoinSql = hasMerek
      ? sql`LEFT JOIN merek m ON m.id = b.merek_id`
      : sql``;
    const merekSelectSql = hasMerek
      ? sql`b.merek_id AS merek_id, m.name AS merek_name`
      : sql`NULL::integer AS merek_id, NULL::text AS merek_name`;

    if (selectedGudangId !== null) {
      const countRes = await db.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM barang b
        LEFT JOIN stok_gudang sg
          ON sg.barang_id = b.id AND sg.gudang_id = ${selectedGudangId}
        ${merekJoinSql}
        WHERE ${whereSql}
      `);
      const total = Number(countRes.rows[0]?.total ?? "0");
      const totalPages = Math.max(1, Math.ceil(total / pageSize));

      const dataRes = await db.execute<{
        barang_id: number;
        kode_sku: string;
        nama_barang: string;
        kategori_id: number | null;
        kategori_name: string | null;
        merek_id: number | null;
        merek_name: string | null;
        satuan_name: string;
        global_sisa_stok: string;
        global_stok_minimum: string;
        sisa_stok: string;
        stok_minimum: string | null;
        lokasi_id: number | null;
        kode_lokasi: string | null;
        nama_lokasi: string | null;
      }>(sql`
        SELECT
          b.id AS barang_id,
          b.kode_sku,
          b.nama_barang,
          b.kategori_id,
          k.name AS kategori_name,
          ${merekSelectSql},
          s.name AS satuan_name,
          b.sisa_stok::text AS global_sisa_stok,
          b.stok_minimum::text AS global_stok_minimum,
          COALESCE(sg.sisa_stok, 0)::numeric(12, 2)::text AS sisa_stok,
          sg.stok_minimum::text AS stok_minimum,
          sg.lokasi_id,
          lg.kode_lokasi,
          lg.nama_lokasi
        FROM barang b
        JOIN satuan s ON s.id = b.satuan_id
        LEFT JOIN kategori k ON k.id = b.kategori_id
        ${merekJoinSql}
        LEFT JOIN stok_gudang sg
          ON sg.barang_id = b.id AND sg.gudang_id = ${selectedGudangId}
        LEFT JOIN lokasi_gudang lg ON lg.id = sg.lokasi_id
        WHERE ${whereSql}
        ORDER BY b.nama_barang ASC, b.id ASC
        LIMIT ${pageSize} OFFSET ${offset}
      `);

      const items = dataRes.rows.map((r) => {
        const sisaNum = Number(r.sisa_stok);
        const minNum = r.stok_minimum !== null ? Number(r.stok_minimum) : null;
        const globalSisaNum = Number(r.global_sisa_stok);
        const globalMinNum = Number(r.global_stok_minimum);
        const isGudangLowStock = minNum !== null && sisaNum <= minNum;
        const isGlobalLowStock =
          globalMinNum > 0 && globalSisaNum <= globalMinNum;

        return {
          gudangId: selectedGudangId,
          barangId: r.barang_id,
          kodeSku: r.kode_sku,
          namaBarang: r.nama_barang,
          kategoriId: r.kategori_id,
          kategoriName: r.kategori_name,
          merekId: r.merek_id,
          merekName: r.merek_name,
          satuanName: r.satuan_name,
          sisaStok: r.sisa_stok,
          stokMinimum: r.stok_minimum,
          globalSisaStok: r.global_sisa_stok,
          globalStokMinimum: r.global_stok_minimum,
          lokasiId: r.lokasi_id,
          kodeLokasi: r.kode_lokasi,
          namaLokasi: r.nama_lokasi,
          isGudangLowStock,
          isGlobalLowStock,
          isLowStock: isGudangLowStock || isGlobalLowStock,
        };
      });

      return NextResponse.json(
        {
          mode: "per_gudang",
          gudangId: selectedGudangId,
          items,
          total,
          page,
          pageSize,
          totalPages,
        },
        { status: 200 }
      );
    }

    // Global mode (all active warehouses breakdown)
    const countRes = await db.execute<{ total: string }>(sql`
      SELECT COUNT(*)::text AS total
      FROM barang b
      ${merekJoinSql}
      WHERE ${whereSql}
    `);
    const total = Number(countRes.rows[0]?.total ?? "0");
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const dataRes = await db.execute<{
      barang_id: number;
      kode_sku: string;
      nama_barang: string;
      kategori_id: number | null;
      kategori_name: string | null;
      merek_id: number | null;
      merek_name: string | null;
      satuan_name: string;
      global_sisa_stok: string;
      global_stok_minimum: string;
    }>(sql`
      SELECT
        b.id AS barang_id,
        b.kode_sku,
        b.nama_barang,
        b.kategori_id,
        k.name AS kategori_name,
        ${merekSelectSql},
        s.name AS satuan_name,
        b.sisa_stok::text AS global_sisa_stok,
        b.stok_minimum::text AS global_stok_minimum
      FROM barang b
      JOIN satuan s ON s.id = b.satuan_id
      LEFT JOIN kategori k ON k.id = b.kategori_id
      ${merekJoinSql}
      WHERE ${whereSql}
      ORDER BY b.nama_barang ASC, b.id ASC
      LIMIT ${pageSize} OFFSET ${offset}
    `);

    const barangIds = dataRes.rows.map((r) => r.barang_id);
    const warehousesByBarang = new Map<
      number,
      Array<{
        gudangId: number;
        kodeGudang: string;
        namaGudang: string;
        sisaStok: string;
        stokMinimum: string | null;
        lokasiId: number | null;
        kodeLokasi: string | null;
        namaLokasi: string | null;
        isGudangLowStock: boolean;
      }>
    >();

    if (barangIds.length > 0) {
      const breakdownRes = await db.execute<{
        barang_id: number;
        gudang_id: number;
        kode_gudang: string;
        nama_gudang: string;
        sisa_stok: string;
        stok_minimum: string | null;
        lokasi_id: number | null;
        kode_lokasi: string | null;
        nama_lokasi: string | null;
      }>(sql`
        SELECT
          sg.barang_id,
          sg.gudang_id,
          g.kode_gudang,
          g.nama_gudang,
          sg.sisa_stok::text AS sisa_stok,
          sg.stok_minimum::text AS stok_minimum,
          sg.lokasi_id,
          lg.kode_lokasi,
          lg.nama_lokasi
        FROM stok_gudang sg
        JOIN gudang g ON g.id = sg.gudang_id
        LEFT JOIN lokasi_gudang lg ON lg.id = sg.lokasi_id
        WHERE sg.barang_id IN (${sql.join(
          barangIds.map((id) => sql`${id}`),
          sql`, `
        )})
          AND g.is_archived = false
        ORDER BY g.is_default DESC, g.nama_gudang ASC, g.id ASC
      `);

      for (const row of breakdownRes.rows) {
        const list = warehousesByBarang.get(row.barang_id) ?? [];
        const sisaNum = Number(row.sisa_stok);
        const minNum =
          row.stok_minimum !== null ? Number(row.stok_minimum) : null;
        list.push({
          gudangId: row.gudang_id,
          kodeGudang: row.kode_gudang,
          namaGudang: row.nama_gudang,
          sisaStok: row.sisa_stok,
          stokMinimum: row.stok_minimum,
          lokasiId: row.lokasi_id,
          kodeLokasi: row.kode_lokasi,
          namaLokasi: row.nama_lokasi,
          isGudangLowStock: minNum !== null && sisaNum <= minNum,
        });
        warehousesByBarang.set(row.barang_id, list);
      }
    }

    const items = dataRes.rows.map((r) => {
      const globalSisaNum = Number(r.global_sisa_stok);
      const globalMinNum = Number(r.global_stok_minimum);
      const isGlobalLowStock =
        globalMinNum > 0 && globalSisaNum <= globalMinNum;
      const warehouses = warehousesByBarang.get(r.barang_id) ?? [];
      const hasWarehouseLowStock = warehouses.some((w) => w.isGudangLowStock);

      return {
        barangId: r.barang_id,
        kodeSku: r.kode_sku,
        namaBarang: r.nama_barang,
        kategoriId: r.kategori_id,
        kategoriName: r.kategori_name,
        merekId: r.merek_id,
        merekName: r.merek_name,
        satuanName: r.satuan_name,
        globalSisaStok: r.global_sisa_stok,
        globalStokMinimum: r.global_stok_minimum,
        isGlobalLowStock,
        hasWarehouseLowStock,
        isLowStock: isGlobalLowStock || hasWarehouseLowStock,
        warehouses,
      };
    });

    return NextResponse.json(
      {
        mode: "global",
        gudangId: null,
        items,
        total,
        page,
        pageSize,
        totalPages,
      },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
