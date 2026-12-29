import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  lokasiGudang,
  pemasok,
  satuan,
  stokGudang,
} from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangMasukFormClient } from "./barang-masuk-form-client";

export const dynamic = "force-dynamic";

export default async function CatatBarangMasukPage() {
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

  const db = getDb();
  const [businessName, warehouses, suppliers, locations, items, stockRows] =
    await Promise.all([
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
    ]);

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
        />
      </main>
    </AppShell>
  );
}
