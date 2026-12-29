import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  lokasiGudang,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  satuan,
  stokGudang,
} from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";
import { BarangMasukFormClient } from "./barang-masuk-form-client";

export const dynamic = "force-dynamic";

export default async function CatatBarangMasukPage(props: {
  searchParams: Promise<{ poId?: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_masuk:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk mencatat Barang Masuk." />
    );
  }

  const sp = await props.searchParams;
  const initialPoId = sp.poId ? parsePositiveIntId(sp.poId) : null;

  const db = getDb();
  const [
    businessName,
    warehouses,
    suppliers,
    locations,
    items,
    stockRows,
    poRows,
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
        barcode: barang.barcode,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        hargaBeliDefault: barang.hargaBeliDefault,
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
        lokasiId: stokGudang.lokasiId,
        sisaStok: stokGudang.sisaStok,
      })
      .from(stokGudang),
    db
      .select({
        id: pesananPembelian.id,
        documentNumber: pesananPembelian.documentNumber,
        gudangId: pesananPembelian.gudangId,
        gudangKode: gudang.kodeGudang,
        gudangNama: gudang.namaGudang,
        pemasokId: pesananPembelian.pemasokId,
        pemasokKode: pemasok.kodePemasok,
        pemasokNama: pemasok.namaPemasok,
        status: pesananPembelian.status,
      })
      .from(pesananPembelian)
      .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
      .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
      .where(
        and(
          inArray(pesananPembelian.status, [
            "DITERBITKAN",
            "DITERIMA_SEBAGIAN",
          ]),
          eq(pesananPembelian.isShortClosed, false)
        )
      )
      .orderBy(desc(pesananPembelian.poDate), desc(pesananPembelian.id))
      .limit(200),
  ]);

  const poIds = poRows.map((p) => p.id);
  const poItemRows =
    poIds.length > 0
      ? await db
          .select({
            id: pesananPembelianItems.id,
            pesananPembelianId: pesananPembelianItems.pesananPembelianId,
            barangId: pesananPembelianItems.barangId,
            kodeSku: barang.kodeSku,
            namaBarang: barang.namaBarang,
            satuanName: satuan.name,
            quantityOrdered: pesananPembelianItems.quantityOrdered,
            quantityReceived: pesananPembelianItems.quantityReceived,
            netUnitPrice: pesananPembelianItems.netUnitPrice,
          })
          .from(pesananPembelianItems)
          .innerJoin(barang, eq(pesananPembelianItems.barangId, barang.id))
          .innerJoin(satuan, eq(barang.satuanId, satuan.id))
          .where(inArray(pesananPembelianItems.pesananPembelianId, poIds))
          .orderBy(asc(pesananPembelianItems.id))
      : [];

  const itemsByPo = new Map<
    number,
    Array<{
      poItemId: number;
      barangId: number;
      kodeSku: string;
      namaBarang: string;
      satuanName: string;
      quantityOrdered: string;
      quantityReceived: string;
      quantityRemaining: string;
      netUnitPrice: string;
    }>
  >();

  for (const row of poItemRows) {
    const ord = parseDecimalToCentsBigInt(String(row.quantityOrdered));
    const rec = parseDecimalToCentsBigInt(String(row.quantityReceived));
    const rem = ord > rec ? ord - rec : 0n;
    if (rem <= 0n) continue;
    const arr = itemsByPo.get(row.pesananPembelianId) ?? [];
    arr.push({
      poItemId: row.id,
      barangId: row.barangId,
      kodeSku: row.kodeSku,
      namaBarang: row.namaBarang,
      satuanName: row.satuanName,
      quantityOrdered: String(row.quantityOrdered),
      quantityReceived: String(row.quantityReceived),
      quantityRemaining: formatCentsBigIntToDecimal(rem),
      netUnitPrice: String(row.netUnitPrice),
    });
    itemsByPo.set(row.pesananPembelianId, arr);
  }

  const receivablePos = poRows
    .map((p) => ({
      ...p,
      items: itemsByPo.get(p.id) ?? [],
    }))
    .filter((p) => p.items.length > 0);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang-masuk/catat"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <BarangMasukFormClient
          warehouses={warehouses}
          suppliers={suppliers}
          locations={locations}
          barangOptions={items.map((item) => ({
            ...item,
            hargaBeliDefault:
              item.hargaBeliDefault !== null
                ? String(item.hargaBeliDefault)
                : null,
          }))}
          stockDefaults={stockRows.map((row) => ({
            gudangId: row.gudangId,
            barangId: row.barangId,
            lokasiId: row.lokasiId,
            sisaStok: String(row.sisaStok),
          }))}
          receivablePos={receivablePos}
          initialPoId={initialPoId}
        />
      </main>
    </AppShell>
  );
}
