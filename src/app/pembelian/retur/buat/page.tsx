import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  barangMasuk,
  barangMasukItems,
  gudang,
  lokasiGudang,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  satuan,
  stokGudang,
} from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { parseDecimalToCents, formatCentsToDecimal } from "@/lib/mutasi-stok";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import {
  ReturFormClient,
  type ReturnableInbOption,
  type ReturnablePoOption,
} from "./retur-form-client";

export const dynamic = "force-dynamic";

export default async function BuatReturPembelianPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "retur_pembelian:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuat Retur Pembelian." />
    );
  }

  const db = getDb();
  const [
    businessName,
    warehouses,
    suppliers,
    locations,
    barangRows,
    stockRows,
    inbDocs,
    poDocs,
  ] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        isDefault: gudang.isDefault,
      })
      .from(gudang)
      .where(eq(gudang.isArchived, false))
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
    db
      .select({
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        namaPemasok: pemasok.namaPemasok,
      })
      .from(pemasok)
      .where(eq(pemasok.isArchived, false))
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
    db
      .select({
        id: lokasiGudang.id,
        gudangId: lokasiGudang.gudangId,
        kodeLokasi: lokasiGudang.kodeLokasi,
        namaLokasi: lokasiGudang.namaLokasi,
      })
      .from(lokasiGudang)
      .orderBy(asc(lokasiGudang.kodeLokasi), asc(lokasiGudang.id)),
    db
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(barang.isArchived, false))
      .orderBy(asc(barang.namaBarang), asc(barang.id))
      .limit(1000),
    db
      .select({
        gudangId: stokGudang.gudangId,
        barangId: stokGudang.barangId,
        sisaStok: stokGudang.sisaStok,
        biayaRataRata: stokGudang.biayaRataRata,
        lokasiId: stokGudang.lokasiId,
      })
      .from(stokGudang),
    db
      .select({
        id: barangMasuk.id,
        documentNumber: barangMasuk.documentNumber,
        gudangId: barangMasuk.gudangId,
        pemasokId: barangMasuk.pemasokId,
        pesananPembelianId: barangMasuk.pesananPembelianId,
      })
      .from(barangMasuk)
      .where(eq(barangMasuk.status, "TERPOSTING"))
      .orderBy(desc(barangMasuk.receivedAt), desc(barangMasuk.id))
      .limit(100),
    db
      .select({
        id: pesananPembelian.id,
        documentNumber: pesananPembelian.documentNumber,
        gudangId: pesananPembelian.gudangId,
        pemasokId: pesananPembelian.pemasokId,
        status: pesananPembelian.status,
      })
      .from(pesananPembelian)
      .where(
        inArray(pesananPembelian.status, ["DITERIMA_SEBAGIAN", "SELESAI"])
      )
      .orderBy(desc(pesananPembelian.poDate), desc(pesananPembelian.id))
      .limit(100),
  ]);

  // Build returnable INB options with remaining quota
  const returnableInbs: ReturnableInbOption[] = [];
  if (inbDocs.length > 0) {
    const inbIds = inbDocs.map((d) => d.id);
    const inbItems = await db
      .select({
        id: barangMasukItems.id,
        barangMasukId: barangMasukItems.barangMasukId,
        barangId: barangMasukItems.barangId,
        lokasiId: barangMasukItems.lokasiId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        quantity: barangMasukItems.quantity,
      })
      .from(barangMasukItems)
      .innerJoin(barang, eq(barangMasukItems.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(inArray(barangMasukItems.barangMasukId, inbIds))
      .orderBy(asc(barangMasukItems.id));

    const inbItemIds = inbItems.map((i) => i.id);
    const returnedByInbItem = new Map<number, number>();
    if (inbItemIds.length > 0) {
      const retRes = await db.execute<{
        barang_masuk_item_id: number;
        total_returned: string;
      }>(sql`
        SELECT rpi.barang_masuk_item_id, COALESCE(SUM(rpi.quantity), 0)::numeric(12, 2)::text AS total_returned
        FROM retur_pembelian_items rpi
        INNER JOIN retur_pembelian rp ON rp.id = rpi.retur_pembelian_id
        WHERE rpi.barang_masuk_item_id IN (${sql.join(
          inbItemIds.map((id) => sql`${id}`),
          sql`, `
        )})
          AND rp.status = 'TERPOSTING'
        GROUP BY rpi.barang_masuk_item_id
      `);
      for (const r of retRes.rows) {
        returnedByInbItem.set(
          r.barang_masuk_item_id,
          parseDecimalToCents(String(r.total_returned))
        );
      }
    }

    const itemsByInbId = new Map<number, ReturnableInbOption["items"]>();
    for (const item of inbItems) {
      const recCents = parseDecimalToCents(String(item.quantity));
      const retCents = returnedByInbItem.get(item.id) ?? 0;
      const remCents = Math.max(0, recCents - retCents);
      if (remCents <= 0) continue;
      const list = itemsByInbId.get(item.barangMasukId) ?? [];
      list.push({
        barangMasukItemId: item.id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        kodeSku: item.kodeSku,
        namaBarang: item.namaBarang,
        satuanName: item.satuanName,
        receivedQty: String(item.quantity),
        remainingQty: formatCentsToDecimal(remCents),
      });
      itemsByInbId.set(item.barangMasukId, list);
    }

    for (const doc of inbDocs) {
      const lines = itemsByInbId.get(doc.id);
      if (lines && lines.length > 0) {
        returnableInbs.push({
          id: doc.id,
          documentNumber: doc.documentNumber,
          gudangId: doc.gudangId,
          pemasokId: doc.pemasokId,
          items: lines,
        });
      }
    }
  }

  // Build returnable PO options with remaining quota
  const returnablePos: ReturnablePoOption[] = [];
  if (poDocs.length > 0) {
    const poIds = poDocs.map((d) => d.id);
    const poItems = await db
      .select({
        id: pesananPembelianItems.id,
        pesananPembelianId: pesananPembelianItems.pesananPembelianId,
        barangId: pesananPembelianItems.barangId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        quantityReceived: pesananPembelianItems.quantityReceived,
        quantityReturned: pesananPembelianItems.quantityReturned,
      })
      .from(pesananPembelianItems)
      .innerJoin(barang, eq(pesananPembelianItems.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(
        and(
          inArray(pesananPembelianItems.pesananPembelianId, poIds),
          sql`${pesananPembelianItems.quantityReceived} > ${pesananPembelianItems.quantityReturned}`
        )
      )
      .orderBy(asc(pesananPembelianItems.id));

    const itemsByPoId = new Map<number, ReturnablePoOption["items"]>();
    for (const item of poItems) {
      const recCents = parseDecimalToCents(String(item.quantityReceived));
      const retCents = parseDecimalToCents(String(item.quantityReturned));
      const remCents = Math.max(0, recCents - retCents);
      if (remCents <= 0) continue;
      const list = itemsByPoId.get(item.pesananPembelianId) ?? [];
      list.push({
        pesananPembelianItemId: item.id,
        barangId: item.barangId,
        kodeSku: item.kodeSku,
        namaBarang: item.namaBarang,
        satuanName: item.satuanName,
        receivedQty: String(item.quantityReceived),
        remainingQty: formatCentsToDecimal(remCents),
      });
      itemsByPoId.set(item.pesananPembelianId, list);
    }

    for (const doc of poDocs) {
      const lines = itemsByPoId.get(doc.id);
      if (lines && lines.length > 0) {
        returnablePos.push({
          id: doc.id,
          documentNumber: doc.documentNumber,
          gudangId: doc.gudangId,
          pemasokId: doc.pemasokId,
          items: lines,
        });
      }
    }
  }

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pembelian/retur/buat"
      entityLabel="Buat Retur Pembelian"
    >
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <ReturFormClient
          warehouses={warehouses}
          suppliers={suppliers}
          locations={locations}
          barangOptions={barangRows}
          stockRows={stockRows.map((s) => ({
            gudangId: s.gudangId,
            barangId: s.barangId,
            sisaStok: String(s.sisaStok),
            biayaRataRata: String(s.biayaRataRata),
            lokasiId: s.lokasiId,
          }))}
          returnableInbs={returnableInbs}
          returnablePos={returnablePos}
        />
      </main>
    </AppShell>
  );
}
