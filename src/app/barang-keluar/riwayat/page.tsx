import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, pelanggan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { RiwayatPengeluaranClient } from "./riwayat-pengeluaran-client";

export const dynamic = "force-dynamic";

export default async function RiwayatPengeluaranPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_keluar:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Riwayat Pengeluaran." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, customers, products] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        isArchived: gudang.isArchived,
      })
      .from(gudang)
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
        namaBarang: barang.namaBarang,
        isArchived: barang.isArchived,
      })
      .from(barang)
      .orderBy(asc(barang.namaBarang), asc(barang.id)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang-keluar/riwayat"
    >
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <RiwayatPengeluaranClient
          warehouses={warehouses}
          customers={customers}
          products={products}
        />
      </main>
    </AppShell>
  );
}
