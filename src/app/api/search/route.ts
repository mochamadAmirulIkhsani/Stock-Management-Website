import { asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  adjustmentReasons,
  barang,
  barangKeluar,
  barangMasuk,
  gudang,
  kategori,
  merek,
  mutasiStok,
  pelanggan,
  pemasok,
  penyesuaianStok,
  permintaanPembelian,
  pesananPembelian,
  returPembelian,
  roles,
  satuan,
  stokOpname,
  transferStok,
  users,
} from "@/db/schema";
import {
  authErrorResponse,
  hasAnyPermission,
  hasPermission,
  requireAuth,
} from "@/lib/auth";
import {
  BARANG_KELUAR_REASON_LABELS,
  type BarangKeluarReason,
} from "@/lib/barang-keluar-constants";
import { TIPE_PELANGGAN_LABELS, type TipePelanggan } from "@/lib/counterparties-constants";
import { getVisibleNavigation } from "@/lib/navigation";
import { escapeIlike } from "@/lib/sql-utils";

const MAX_ITEMS_PER_GROUP = 5;

export interface GlobalSearchItem {
  id: string;
  title: string;
  code: string;
  meta: string;
  href: string;
}

export interface GlobalSearchGroup {
  id:
    | "barang"
    | "merek"
    | "pemasok"
    | "pelanggan"
    | "gudang"
    | "barang_masuk"
    | "barang_keluar"
    | "permintaan_pembelian"
    | "pesanan_pembelian"
    | "retur_pembelian"
    | "penyesuaian_stok"
    | "transfer_stok"
    | "stok_opname"
    | "mutasi_stok"
    | "pengguna"
    | "peran"
    | "menu";
  label: string;
  seeAllHref?: string;
  items: GlobalSearchItem[];
}

export async function GET(req: Request) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const rawQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = rawQuery ? `%${escapeIlike(rawQuery)}%` : null;

    const db = getDb();
    const groups: GlobalSearchGroup[] = [];

    // 1. Barang (requires barang:view; matches kodeSku, namaBarang, barcode)
    if (hasPermission(session, "barang:view")) {
      const barangRows = await db
        .select({
          id: barang.id,
          kodeSku: barang.kodeSku,
          barcode: barang.barcode,
          namaBarang: barang.namaBarang,
          sisaStok: barang.sisaStok,
          isArchived: barang.isArchived,
          satuanName: satuan.name,
          kategoriName: kategori.name,
          merekName: merek.name,
        })
        .from(barang)
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
        .leftJoin(merek, eq(barang.merekId, merek.id))
        .where(
          pattern
            ? or(
                ilike(barang.kodeSku, pattern),
                ilike(barang.namaBarang, pattern),
                ilike(barang.barcode, pattern)
              )
            : undefined
        )
        .orderBy(asc(barang.isArchived), asc(barang.namaBarang), asc(barang.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (barangRows.length > 0) {
        groups.push({
          id: "barang",
          label: "Barang",
          seeAllHref: rawQuery
            ? `/barang?q=${encodeURIComponent(rawQuery)}`
            : "/barang",
          items: barangRows.map((row) => ({
            id: `barang-${row.id}`,
            title: row.namaBarang,
            code: row.kodeSku,
            meta: [
              `Sisa Stok: ${Number(row.sisaStok)} ${row.satuanName}`,
              row.barcode ? `Barcode: ${row.barcode}` : null,
              row.merekName,
              row.kategoriName,
              row.isArchived ? "Diarsipkan" : null,
            ]
              .filter(Boolean)
              .join(" · "),
            href: `/barang?q=${encodeURIComponent(row.kodeSku)}`,
          })),
        });
      }
    }

    // 2. Merek (requires merek:manage)
    if (hasPermission(session, "merek:manage")) {
      const merekRows = await db
        .select({
          id: merek.id,
          name: merek.name,
        })
        .from(merek)
        .where(pattern ? ilike(merek.name, pattern) : undefined)
        .orderBy(asc(merek.name), asc(merek.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (merekRows.length > 0) {
        groups.push({
          id: "merek",
          label: "Merek",
          seeAllHref: "/barang/merek",
          items: merekRows.map((row) => ({
            id: `merek-${row.id}`,
            title: row.name,
            code: `MRK-${row.id}`,
            meta: "Master Merek",
            href: "/barang/merek",
          })),
        });
      }
    }

    // 3. Pemasok (requires pemasok:view)
    if (hasPermission(session, "pemasok:view")) {
      const pemasokRows = await db
        .select({
          id: pemasok.id,
          kodePemasok: pemasok.kodePemasok,
          namaPemasok: pemasok.namaPemasok,
          contactPerson: pemasok.contactPerson,
          phone: pemasok.phone,
          isArchived: pemasok.isArchived,
        })
        .from(pemasok)
        .where(
          pattern
            ? or(
                ilike(pemasok.kodePemasok, pattern),
                ilike(pemasok.namaPemasok, pattern),
                ilike(pemasok.contactPerson, pattern),
                ilike(pemasok.phone, pattern),
                ilike(pemasok.email, pattern)
              )
            : undefined
        )
        .orderBy(asc(pemasok.isArchived), asc(pemasok.namaPemasok), asc(pemasok.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (pemasokRows.length > 0) {
        groups.push({
          id: "pemasok",
          label: "Pemasok",
          seeAllHref: rawQuery
            ? `/pemasok?q=${encodeURIComponent(rawQuery)}`
            : "/pemasok",
          items: pemasokRows.map((row) => ({
            id: `pemasok-${row.id}`,
            title: row.namaPemasok,
            code: row.kodePemasok,
            meta: [
              row.contactPerson,
              row.phone,
              row.isArchived ? "Diarsipkan" : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Pemasok Aktif",
            href: `/pemasok?q=${encodeURIComponent(row.kodePemasok)}`,
          })),
        });
      }
    }

    // 4. Pelanggan (requires pelanggan:view)
    if (hasPermission(session, "pelanggan:view")) {
      const pelangganRows = await db
        .select({
          id: pelanggan.id,
          kodePelanggan: pelanggan.kodePelanggan,
          namaPelanggan: pelanggan.namaPelanggan,
          tipePelanggan: pelanggan.tipePelanggan,
          contactPerson: pelanggan.contactPerson,
          phone: pelanggan.phone,
          isArchived: pelanggan.isArchived,
        })
        .from(pelanggan)
        .where(
          pattern
            ? or(
                ilike(pelanggan.kodePelanggan, pattern),
                ilike(pelanggan.namaPelanggan, pattern),
                ilike(pelanggan.contactPerson, pattern),
                ilike(pelanggan.phone, pattern),
                ilike(pelanggan.email, pattern)
              )
            : undefined
        )
        .orderBy(
          asc(pelanggan.isArchived),
          asc(pelanggan.namaPelanggan),
          asc(pelanggan.id)
        )
        .limit(MAX_ITEMS_PER_GROUP);

      if (pelangganRows.length > 0) {
        groups.push({
          id: "pelanggan",
          label: "Pelanggan",
          seeAllHref: rawQuery
            ? `/pelanggan?q=${encodeURIComponent(rawQuery)}`
            : "/pelanggan",
          items: pelangganRows.map((row) => {
            const tipeLabel =
              row.tipePelanggan && row.tipePelanggan in TIPE_PELANGGAN_LABELS
                ? TIPE_PELANGGAN_LABELS[row.tipePelanggan as TipePelanggan]
                : row.tipePelanggan;
            return {
              id: `pelanggan-${row.id}`,
              title: row.namaPelanggan,
              code: row.kodePelanggan,
              meta:
                [
                  tipeLabel,
                  row.contactPerson,
                  row.phone,
                  row.isArchived ? "Diarsipkan" : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Pelanggan Aktif",
              href: `/pelanggan?q=${encodeURIComponent(row.kodePelanggan)}`,
            };
          }),
        });
      }
    }

    // 5. Gudang (requires gudang:view)
    if (hasPermission(session, "gudang:view")) {
      const gudangRows = await db
        .select({
          id: gudang.id,
          kodeGudang: gudang.kodeGudang,
          namaGudang: gudang.namaGudang,
          alamat: gudang.alamat,
          isDefault: gudang.isDefault,
          isArchived: gudang.isArchived,
        })
        .from(gudang)
        .where(
          pattern
            ? or(
                ilike(gudang.kodeGudang, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.alamat, pattern)
              )
            : undefined
        )
        .orderBy(
          asc(gudang.isArchived),
          desc(gudang.isDefault),
          asc(gudang.namaGudang),
          asc(gudang.id)
        )
        .limit(MAX_ITEMS_PER_GROUP);

      if (gudangRows.length > 0) {
        groups.push({
          id: "gudang",
          label: "Gudang",
          seeAllHref: "/gudang",
          items: gudangRows.map((row) => ({
            id: `gudang-${row.id}`,
            title: row.namaGudang,
            code: row.kodeGudang,
            meta:
              [
                row.isDefault ? "Gudang Utama" : null,
                row.alamat,
                row.isArchived ? "Diarsipkan" : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Gudang Aktif",
            href: "/gudang",
          })),
        });
      }
    }

    // 6. Barang Masuk — INB (requires barang_masuk:view)
    if (hasPermission(session, "barang_masuk:view")) {
      const inbRows = await db
        .select({
          id: barangMasuk.id,
          documentNumber: barangMasuk.documentNumber,
          status: barangMasuk.status,
          externalRef: barangMasuk.externalRef,
          notes: barangMasuk.notes,
          namaGudang: gudang.namaGudang,
          namaPemasok: pemasok.namaPemasok,
        })
        .from(barangMasuk)
        .innerJoin(gudang, eq(barangMasuk.gudangId, gudang.id))
        .leftJoin(pemasok, eq(barangMasuk.pemasokId, pemasok.id))
        .where(
          pattern
            ? or(
                ilike(barangMasuk.documentNumber, pattern),
                ilike(barangMasuk.externalRef, pattern),
                ilike(barangMasuk.notes, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern),
                ilike(pemasok.namaPemasok, pattern)
              )
            : undefined
        )
        .orderBy(desc(barangMasuk.createdAt), desc(barangMasuk.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (inbRows.length > 0) {
        groups.push({
          id: "barang_masuk",
          label: "Barang Masuk (INB)",
          seeAllHref: "/barang-masuk",
          items: inbRows.map((row) => ({
            id: `inb-${row.id}`,
            title: row.namaPemasok
              ? `${row.documentNumber} · ${row.namaPemasok}`
              : `${row.documentNumber} · ${row.namaGudang}`,
            code: row.status,
            meta: [
              row.namaGudang,
              row.externalRef ? `Ref: ${row.externalRef}` : null,
              row.notes?.trim() || null,
            ]
              .filter(Boolean)
              .join(" · "),
            href: `/barang-masuk/${row.id}`,
          })),
        });
      }
    }

    // 7. Barang Keluar — OUT (requires barang_keluar:view)
    if (hasPermission(session, "barang_keluar:view")) {
      const outRows = await db
        .select({
          id: barangKeluar.id,
          documentNumber: barangKeluar.documentNumber,
          status: barangKeluar.status,
          reason: barangKeluar.reason,
          externalRef: barangKeluar.externalRef,
          notes: barangKeluar.notes,
          namaGudang: gudang.namaGudang,
          namaPelanggan: pelanggan.namaPelanggan,
        })
        .from(barangKeluar)
        .innerJoin(gudang, eq(barangKeluar.gudangId, gudang.id))
        .leftJoin(pelanggan, eq(barangKeluar.pelangganId, pelanggan.id))
        .where(
          pattern
            ? or(
                ilike(barangKeluar.documentNumber, pattern),
                ilike(barangKeluar.externalRef, pattern),
                ilike(barangKeluar.notes, pattern),
                ilike(barangKeluar.reason, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern),
                ilike(pelanggan.namaPelanggan, pattern)
              )
            : undefined
        )
        .orderBy(desc(barangKeluar.createdAt), desc(barangKeluar.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (outRows.length > 0) {
        groups.push({
          id: "barang_keluar",
          label: "Barang Keluar (OUT)",
          seeAllHref: "/barang-keluar",
          items: outRows.map((row) => {
            const reasonLabel =
              row.reason in BARANG_KELUAR_REASON_LABELS
                ? BARANG_KELUAR_REASON_LABELS[row.reason as BarangKeluarReason]
                : row.reason;
            return {
              id: `out-${row.id}`,
              title: row.namaPelanggan
                ? `${row.documentNumber} · ${row.namaPelanggan}`
                : `${row.documentNumber} · ${reasonLabel}`,
              code: row.status,
              meta: [
                row.namaGudang,
                reasonLabel,
                row.externalRef ? `Ref: ${row.externalRef}` : null,
                row.notes?.trim() || null,
              ]
                .filter(Boolean)
                .join(" · "),
              href: `/barang-keluar/${row.id}`,
            };
          }),
        });
      }
    }

    // 7b. Permintaan Pembelian — PR (requires permintaan_pembelian:view)
    if (hasPermission(session, "permintaan_pembelian:view")) {
      const prRows = await db
        .select({
          id: permintaanPembelian.id,
          documentNumber: permintaanPembelian.documentNumber,
          status: permintaanPembelian.status,
          notes: permintaanPembelian.notes,
          namaGudang: gudang.namaGudang,
          namaPemasok: pemasok.namaPemasok,
        })
        .from(permintaanPembelian)
        .innerJoin(gudang, eq(permintaanPembelian.gudangId, gudang.id))
        .leftJoin(
          pemasok,
          eq(permintaanPembelian.suggestedPemasokId, pemasok.id)
        )
        .where(
          pattern
            ? or(
                ilike(permintaanPembelian.documentNumber, pattern),
                ilike(permintaanPembelian.notes, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern),
                ilike(pemasok.namaPemasok, pattern),
                ilike(pemasok.kodePemasok, pattern)
              )
            : undefined
        )
        .orderBy(
          desc(permintaanPembelian.createdAt),
          desc(permintaanPembelian.id)
        )
        .limit(MAX_ITEMS_PER_GROUP);

      if (prRows.length > 0) {
        groups.push({
          id: "permintaan_pembelian",
          label: "Permintaan Pembelian (PR)",
          seeAllHref: "/pembelian/permintaan",
          items: prRows.map((row) => ({
            id: `pr-${row.id}`,
            title: row.namaPemasok
              ? `${row.documentNumber} · ${row.namaPemasok}`
              : `${row.documentNumber} · ${row.namaGudang}`,
            code: row.status,
            meta: [row.namaGudang, row.notes?.trim() || null]
              .filter(Boolean)
              .join(" · "),
            href: `/pembelian/permintaan/${row.id}`,
          })),
        });
      }
    }

    // 7c. Pesanan Pembelian — PO (requires pesanan_pembelian:view)
    if (hasPermission(session, "pesanan_pembelian:view")) {
      const poRows = await db
        .select({
          id: pesananPembelian.id,
          documentNumber: pesananPembelian.documentNumber,
          status: pesananPembelian.status,
          notes: pesananPembelian.notes,
          namaGudang: gudang.namaGudang,
          namaPemasok: pemasok.namaPemasok,
        })
        .from(pesananPembelian)
        .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
        .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
        .where(
          pattern
            ? or(
                ilike(pesananPembelian.documentNumber, pattern),
                ilike(pesananPembelian.notes, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern),
                ilike(pemasok.namaPemasok, pattern),
                ilike(pemasok.kodePemasok, pattern)
              )
            : undefined
        )
        .orderBy(desc(pesananPembelian.createdAt), desc(pesananPembelian.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (poRows.length > 0) {
        groups.push({
          id: "pesanan_pembelian",
          label: "Pesanan Pembelian (PO)",
          seeAllHref: "/pembelian/pesanan",
          items: poRows.map((row) => ({
            id: `po-${row.id}`,
            title: `${row.documentNumber} · ${row.namaPemasok}`,
            code: row.status,
            meta: [row.namaGudang, row.notes?.trim() || null]
              .filter(Boolean)
              .join(" · "),
            href: `/pembelian/pesanan/${row.id}`,
          })),
        });
      }
    }

    // 7d. Retur Pembelian — RET (requires retur_pembelian:view)
    if (hasPermission(session, "retur_pembelian:view")) {
      const retRows = await db
        .select({
          id: returPembelian.id,
          documentNumber: returPembelian.documentNumber,
          status: returPembelian.status,
          reason: returPembelian.reason,
          notes: returPembelian.notes,
          namaGudang: gudang.namaGudang,
          namaPemasok: pemasok.namaPemasok,
        })
        .from(returPembelian)
        .innerJoin(gudang, eq(returPembelian.gudangId, gudang.id))
        .innerJoin(pemasok, eq(returPembelian.pemasokId, pemasok.id))
        .where(
          pattern
            ? or(
                ilike(returPembelian.documentNumber, pattern),
                ilike(returPembelian.reason, pattern),
                ilike(returPembelian.notes, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern),
                ilike(pemasok.namaPemasok, pattern),
                ilike(pemasok.kodePemasok, pattern)
              )
            : undefined
        )
        .orderBy(desc(returPembelian.createdAt), desc(returPembelian.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (retRows.length > 0) {
        groups.push({
          id: "retur_pembelian",
          label: "Retur Pembelian (RET)",
          seeAllHref: "/pembelian/retur",
          items: retRows.map((row) => ({
            id: `ret-${row.id}`,
            title: `${row.documentNumber} · ${row.namaPemasok}`,
            code: row.status,
            meta: [row.namaGudang, row.reason, row.notes?.trim() || null]
              .filter(Boolean)
              .join(" · "),
            href: `/pembelian/retur/${row.id}`,
          })),
        });
      }
    }

    // 8. Penyesuaian Stok — ADJ (requires penyesuaian_stok:view)
    if (hasPermission(session, "penyesuaian_stok:view")) {
      const adjRows = await db
        .select({
          id: penyesuaianStok.id,
          documentNumber: penyesuaianStok.documentNumber,
          status: penyesuaianStok.status,
          note: penyesuaianStok.note,
          namaGudang: gudang.namaGudang,
          reasonName: adjustmentReasons.name,
        })
        .from(penyesuaianStok)
        .innerJoin(gudang, eq(penyesuaianStok.gudangId, gudang.id))
        .innerJoin(
          adjustmentReasons,
          eq(penyesuaianStok.reasonId, adjustmentReasons.id)
        )
        .where(
          pattern
            ? or(
                ilike(penyesuaianStok.documentNumber, pattern),
                ilike(penyesuaianStok.note, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern),
                ilike(adjustmentReasons.name, pattern)
              )
            : undefined
        )
        .orderBy(desc(penyesuaianStok.createdAt), desc(penyesuaianStok.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (adjRows.length > 0) {
        groups.push({
          id: "penyesuaian_stok",
          label: "Penyesuaian Stok (ADJ)",
          seeAllHref: "/inventaris/penyesuaian",
          items: adjRows.map((row) => ({
            id: `adj-${row.id}`,
            title: `${row.documentNumber} · ${row.reasonName}`,
            code: row.status,
            meta: [row.namaGudang, row.note].filter(Boolean).join(" · "),
            href: `/inventaris/penyesuaian/${row.id}`,
          })),
        });
      }
    }

    // 7. Transfer Stok — TRF (requires transfer_stok:view)
    if (hasPermission(session, "transfer_stok:view")) {
      const srcGudang = alias(gudang, "src_gudang");
      const dstGudang = alias(gudang, "dst_gudang");

      const trfRows = await db
        .select({
          id: transferStok.id,
          documentNumber: transferStok.documentNumber,
          status: transferStok.status,
          mode: transferStok.mode,
          notes: transferStok.notes,
          sourceGudangName: srcGudang.namaGudang,
          destGudangName: dstGudang.namaGudang,
        })
        .from(transferStok)
        .innerJoin(srcGudang, eq(transferStok.sourceGudangId, srcGudang.id))
        .innerJoin(dstGudang, eq(transferStok.destGudangId, dstGudang.id))
        .where(
          pattern
            ? or(
                ilike(transferStok.documentNumber, pattern),
                ilike(transferStok.notes, pattern),
                ilike(srcGudang.namaGudang, pattern),
                ilike(srcGudang.kodeGudang, pattern),
                ilike(dstGudang.namaGudang, pattern),
                ilike(dstGudang.kodeGudang, pattern)
              )
            : undefined
        )
        .orderBy(desc(transferStok.createdAt), desc(transferStok.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (trfRows.length > 0) {
        groups.push({
          id: "transfer_stok",
          label: "Transfer Stok (TRF)",
          seeAllHref: "/inventaris/transfer",
          items: trfRows.map((row) => ({
            id: `trf-${row.id}`,
            title: `${row.documentNumber} · ${row.sourceGudangName} → ${row.destGudangName}`,
            code: row.status,
            meta: [
              row.mode === "TERIMA_LANGSUNG" ? "Terima Langsung" : "Dua Tahap",
              row.notes?.trim() || null,
            ]
              .filter(Boolean)
              .join(" · "),
            href: `/inventaris/transfer/${row.id}`,
          })),
        });
      }
    }

    // 8. Stok Opname — OPN (requires stok_opname:view)
    if (hasPermission(session, "stok_opname:view")) {
      const opnRows = await db
        .select({
          id: stokOpname.id,
          documentNumber: stokOpname.documentNumber,
          status: stokOpname.status,
          notes: stokOpname.notes,
          namaGudang: gudang.namaGudang,
        })
        .from(stokOpname)
        .innerJoin(gudang, eq(stokOpname.gudangId, gudang.id))
        .where(
          pattern
            ? or(
                ilike(stokOpname.documentNumber, pattern),
                ilike(stokOpname.notes, pattern),
                ilike(gudang.namaGudang, pattern),
                ilike(gudang.kodeGudang, pattern)
              )
            : undefined
        )
        .orderBy(desc(stokOpname.createdAt), desc(stokOpname.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (opnRows.length > 0) {
        groups.push({
          id: "stok_opname",
          label: "Stok Opname (OPN)",
          seeAllHref: "/inventaris/opname",
          items: opnRows.map((row) => ({
            id: `opn-${row.id}`,
            title: `${row.documentNumber} · ${row.namaGudang}`,
            code: row.status,
            meta: row.notes?.trim() || "Sesi Stok Opname",
            href: `/inventaris/opname/${row.id}`,
          })),
        });
      }
    }

    // 9. Mutasi Stok (requires mutasi_stok:view | barang_masuk:view | barang_keluar:view)
    if (
      hasAnyPermission(session, [
        "mutasi_stok:view",
        "barang_masuk:view",
        "barang_keluar:view",
      ])
    ) {
      const mutasiRows = await db
        .select({
          id: mutasiStok.id,
          barangId: mutasiStok.barangId,
          type: mutasiStok.type,
          quantityDelta: mutasiStok.quantityDelta,
          note: mutasiStok.note,
          documentNumber: mutasiStok.documentNumber,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          satuanName: satuan.name,
        })
        .from(mutasiStok)
        .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .where(
          pattern
            ? or(
                ilike(barang.kodeSku, pattern),
                ilike(barang.namaBarang, pattern),
                ilike(mutasiStok.note, pattern),
                ilike(mutasiStok.documentNumber, pattern),
                sql`CAST(${mutasiStok.type} AS TEXT) ILIKE ${pattern}`
              )
            : undefined
        )
        .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (mutasiRows.length > 0) {
        groups.push({
          id: "mutasi_stok",
          label: "Mutasi Stok",
          seeAllHref: "/inventaris/mutasi",
          items: mutasiRows.map((row) => {
            const delta = Number(row.quantityDelta);
            const deltaText = delta > 0 ? `+${delta}` : String(delta);
            return {
              id: `mutasi-${row.id}`,
              title: `${row.type} · ${row.namaBarang}`,
              code: row.documentNumber || row.kodeSku,
              meta: [
                `${deltaText} ${row.satuanName}`,
                row.note?.trim() || null,
              ]
                .filter(Boolean)
                .join(" · "),
              href: `/inventaris/mutasi?barangId=${row.barangId}`,
            };
          }),
        });
      }
    }

    // 10. Pengguna (requires pengguna:view)
    if (hasPermission(session, "pengguna:view")) {
      const userRows = await db
        .select({
          id: users.id,
          username: users.username,
          namaLengkap: users.namaLengkap,
          email: users.email,
          isActive: users.isActive,
          roleName: roles.name,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(
          pattern
            ? or(
                ilike(users.username, pattern),
                ilike(users.namaLengkap, pattern),
                ilike(users.email, pattern)
              )
            : undefined
        )
        .orderBy(asc(users.username), asc(users.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (userRows.length > 0) {
        groups.push({
          id: "pengguna",
          label: "Pengguna",
          seeAllHref: "/pengguna",
          items: userRows.map((row) => ({
            id: `pengguna-${row.id}`,
            title: row.namaLengkap?.trim() || row.username,
            code: row.username,
            meta: [
              row.email,
              row.roleName,
              row.isActive ? null : "Nonaktif",
            ]
              .filter(Boolean)
              .join(" · "),
            href: "/pengguna",
          })),
        });
      }
    }

    // 11. Peran (requires peran:view)
    if (hasPermission(session, "peran:view")) {
      const roleRows = await db
        .select({
          id: roles.id,
          slug: roles.slug,
          name: roles.name,
          description: roles.description,
          isSystem: roles.isSystem,
        })
        .from(roles)
        .where(
          pattern
            ? or(
                ilike(roles.name, pattern),
                ilike(roles.slug, pattern),
                ilike(roles.description, pattern)
              )
            : undefined
        )
        .orderBy(asc(roles.name), asc(roles.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (roleRows.length > 0) {
        groups.push({
          id: "peran",
          label: "Peran",
          seeAllHref: "/peran",
          items: roleRows.map((row) => ({
            id: `peran-${row.id}`,
            title: row.name,
            code: row.slug,
            meta: row.isSystem ? "Peran Bawaan" : "Peran Kustom",
            href: "/peran",
          })),
        });
      }
    }

    // 12. Authorized Menu Shortcuts (RBAC + Progressive Disclosure)
    const lowerQ = rawQuery.toLowerCase();
    const visibleSections = getVisibleNavigation(session);
    const menuItems: GlobalSearchItem[] = [];

    for (const section of visibleSections) {
      for (const menu of section.menus) {
        if (menu.submenus.length === 0 && menu.href) {
          if (
            !lowerQ ||
            menu.label.toLowerCase().includes(lowerQ) ||
            menu.href.toLowerCase().includes(lowerQ)
          ) {
            menuItems.push({
              id: `menu-${menu.id}`,
              title: menu.label,
              code: menu.href,
              meta: section.label,
              href: menu.href,
            });
          }
          continue;
        }

        for (const sub of menu.submenus) {
          if (
            !lowerQ ||
            sub.label.toLowerCase().includes(lowerQ) ||
            menu.label.toLowerCase().includes(lowerQ) ||
            sub.href.toLowerCase().includes(lowerQ)
          ) {
            menuItems.push({
              id: `menu-${sub.id}`,
              title: `${menu.label} → ${sub.label}`,
              code: sub.href,
              meta: section.label,
              href: sub.href,
            });
          }
        }
      }
    }

    // Self-service account routes are available to all authenticated users
    const selfServiceShortcuts: GlobalSearchItem[] = [
      {
        id: "menu-akun-profil",
        title: "Akun → Profil Saya",
        code: "/akun/profil",
        meta: "Akun Pribadi",
        href: "/akun/profil",
      },
      {
        id: "menu-akun-pengaturan",
        title: "Akun → Pengaturan Akun",
        code: "/akun/pengaturan",
        meta: "Akun Pribadi",
        href: "/akun/pengaturan",
      },
    ];
    for (const shortcut of selfServiceShortcuts) {
      if (
        !lowerQ ||
        shortcut.title.toLowerCase().includes(lowerQ) ||
        shortcut.code.toLowerCase().includes(lowerQ)
      ) {
        menuItems.push(shortcut);
      }
    }

    if (menuItems.length > 0) {
      groups.push({
        id: "menu",
        label: "Pintasan Menu / Halaman",
        items: menuItems.slice(0, MAX_ITEMS_PER_GROUP),
      });
    }

    return NextResponse.json(
      {
        query: rawQuery,
        roleName: session.roleName,
        groups,
      },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
