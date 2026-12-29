import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  lokasiGudang,
  pelanggan,
  satuan,
  stokGudang,
} from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangKeluarFormClient } from "../barang-keluar-form-client";

export const dynamic = "force-dynamic";

export default async function CatatBarangKeluarPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_keluar:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk mencatat Barang Keluar." />
    );
  }

  const db = getDb();
  const [
    businessName,
    warehouses,
    customers,
    barangOptions,
    lokasiOptions,
    stokRows,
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
        id: pelanggan.id,
        kodePelanggan: pelanggan.kodePelanggan,
        namaPelanggan: pelanggan.namaPelanggan,
      })
      .from(pelanggan)
      .where(eq(pelanggan.isArchived, false))
      .orderBy(asc(pelanggan.namaPelanggan), asc(pelanggan.id)),
    db
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        barcode: barang.barcode,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        hargaJualDefault: barang.hargaJualDefault,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(barang.isArchived, false))
      .orderBy(asc(barang.namaBarang), asc(barang.id)),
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
        gudangId: stokGudang.gudangId,
        barangId: stokGudang.barangId,
        sisaStok: stokGudang.sisaStok,
        lokasiId: stokGudang.lokasiId,
      })
      .from(stokGudang),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang-keluar/catat"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Catat Barang Keluar</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Buat dokumen pengeluaran Barang multi-baris dengan validasi alasan pengeluaran dan pemotongan Sisa Stok atomik.
          </p>
        </div>

        <BarangKeluarFormClient
          mode="create"
          warehouses={warehouses}
          customers={customers}
          barangOptions={barangOptions}
          lokasiOptions={lokasiOptions}
          stokRows={stokRows}
        />
      </main>
    </AppShell>
  );
}
