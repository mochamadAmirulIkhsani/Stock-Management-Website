import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, pelanggan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangKeluarListClient } from "./barang-keluar-list-client";

export const dynamic = "force-dynamic";

export default async function BarangKeluarListPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_keluar:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat daftar Barang Keluar." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, customers] = await Promise.all([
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
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang-keluar"
    >
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <BarangKeluarListClient
          warehouses={warehouses}
          customers={customers}
          canCreate={hasPermission(session, "barang_keluar:create")}
        />
      </main>
    </AppShell>
  );
}
