import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, pemasok } from "@/db/schema";
import { getSession, hasAnyPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { RiwayatPembelianClient } from "./riwayat-pembelian-client";

export const dynamic = "force-dynamic";

export default async function RiwayatPembelianPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (
    !hasAnyPermission(session, [
      "pesanan_pembelian:view",
      "retur_pembelian:view",
    ])
  ) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Riwayat Pembelian." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, suppliers, items] = await Promise.all([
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
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        namaPemasok: pemasok.namaPemasok,
      })
      .from(pemasok)
      .where(eq(pemasok.isArchived, false))
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
    db
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
      })
      .from(barang)
      .orderBy(asc(barang.namaBarang), asc(barang.id)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pembelian/riwayat"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <RiwayatPembelianClient
          warehouses={warehouses}
          suppliers={suppliers}
          items={items}
        />
      </main>
    </AppShell>
  );
}
