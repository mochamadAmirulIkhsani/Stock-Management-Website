import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, pemasok, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PrFormClient } from "./pr-form-client";

export const dynamic = "force-dynamic";

export default async function BuatPermintaanPembelianPage() {
  if (!(await isSetupComplete())) redirect("/setup");
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "permintaan_pembelian:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuat Permintaan Pembelian." />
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
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pembelian/permintaan/buat"
    >
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <PrFormClient
          warehouses={warehouses}
          suppliers={suppliers}
          barangOptions={items.map((i) => ({
            ...i,
            hargaBeliDefault:
              i.hargaBeliDefault !== null ? String(i.hargaBeliDefault) : null,
          }))}
        />
      </main>
    </AppShell>
  );
}
