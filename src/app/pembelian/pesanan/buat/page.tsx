import { asc, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  pemasok,
  permintaanPembelian,
  permintaanPembelianItems,
  satuan,
} from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getPembelianSettings } from "@/lib/system-settings";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";
import { PoFormClient } from "./po-form-client";

export const dynamic = "force-dynamic";

export default async function BuatPesananPembelianPage(props: {
  searchParams: Promise<{ prIds?: string }>;
}) {
  if (!(await isSetupComplete())) redirect("/setup");
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "pesanan_pembelian:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuat Pesanan Pembelian." />
    );
  }

  const sp = await props.searchParams;
  const preselectedPrIds = (sp.prIds ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

  const db = getDb();
  const [businessName, settings, warehouses, suppliers, items, convertiblePrs] =
    await Promise.all([
      getShellBusinessName(),
      getPembelianSettings(db),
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
          paymentTermsDays: pemasok.paymentTermsDays,
        })
        .from(pemasok)
        .where(eq(pemasok.isArchived, false))
        .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
      db
        .select({
          id: barang.id,
          kodeSku: barang.kodeSku,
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
          id: permintaanPembelian.id,
          documentNumber: permintaanPembelian.documentNumber,
          gudangId: permintaanPembelian.gudangId,
          suggestedPemasokId: permintaanPembelian.suggestedPemasokId,
        })
        .from(permintaanPembelian)
        .where(
          inArray(permintaanPembelian.status, [
            "DISETUJUI",
            "DIKONVERSI_SEBAGIAN",
          ])
        )
        .orderBy(desc(permintaanPembelian.id))
        .limit(100),
    ]);

  const prIds = convertiblePrs.map((p) => p.id);
  const prLines =
    prIds.length > 0
      ? await db
          .select({
            id: permintaanPembelianItems.id,
            prId: permintaanPembelianItems.permintaanPembelianId,
            barangId: permintaanPembelianItems.barangId,
            kodeSku: barang.kodeSku,
            namaBarang: barang.namaBarang,
            satuanName: satuan.name,
            quantityRequested: permintaanPembelianItems.quantityRequested,
            quantityConverted: permintaanPembelianItems.quantityConverted,
            estimatedUnitPrice: permintaanPembelianItems.estimatedUnitPrice,
            hargaBeliDefault: barang.hargaBeliDefault,
          })
          .from(permintaanPembelianItems)
          .innerJoin(barang, eq(permintaanPembelianItems.barangId, barang.id))
          .innerJoin(satuan, eq(barang.satuanId, satuan.id))
          .where(inArray(permintaanPembelianItems.permintaanPembelianId, prIds))
          .orderBy(asc(permintaanPembelianItems.id))
      : [];

  const prOptions = convertiblePrs.map((pr) => ({
    ...pr,
    items: prLines
      .filter((l) => l.prId === pr.id)
      .map((l) => {
        const rem =
          parseDecimalToCentsBigInt(String(l.quantityRequested)) -
          parseDecimalToCentsBigInt(String(l.quantityConverted));
        return {
          id: l.id,
          barangId: l.barangId,
          kodeSku: l.kodeSku,
          namaBarang: l.namaBarang,
          satuanName: l.satuanName,
          quantityRemaining: formatCentsBigIntToDecimal(rem > 0n ? rem : 0n),
          defaultPrice:
            l.estimatedUnitPrice !== null
              ? String(l.estimatedUnitPrice)
              : l.hargaBeliDefault !== null
                ? String(l.hargaBeliDefault)
                : "0",
        };
      })
      .filter((l) => parseDecimalToCentsBigInt(l.quantityRemaining) > 0n),
  }));

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pembelian/pesanan/buat"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PoFormClient
          warehouses={warehouses}
          suppliers={suppliers}
          barangOptions={items.map((i) => ({
            ...i,
            hargaBeliDefault:
              i.hargaBeliDefault !== null ? String(i.hargaBeliDefault) : null,
          }))}
          defaultPpnPercent={String(settings.defaultPpnPercent)}
          defaultPaymentTermsDays={settings.defaultPaymentTermsDays}
          convertiblePrs={prOptions}
          preselectedPrIds={preselectedPrIds}
        />
      </main>
    </AppShell>
  );
}
