import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, pemasok, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getPermintaanPembelianById } from "@/lib/permintaan-pembelian";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PrDetailClient } from "./pr-detail-client";

export const dynamic = "force-dynamic";

export default async function PermintaanPembelianDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) redirect("/setup");
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "permintaan_pembelian:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Permintaan Pembelian." />
    );
  }

  const { id: rawId } = await props.params;
  const id = parsePositiveIntId(rawId);
  if (!id) notFound();

  const db = getDb();
  const [businessName, detail, warehouses, suppliers, items] =
    await Promise.all([
      getShellBusinessName(),
      getPermintaanPembelianById(id, db),
      db
        .select({
          id: gudang.id,
          kodeGudang: gudang.kodeGudang,
          namaGudang: gudang.namaGudang,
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

  if (!detail) notFound();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/pembelian/permintaan/${detail.id}`}
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <PrDetailClient
          initialDetail={detail}
          warehouses={warehouses}
          suppliers={suppliers}
          barangOptions={items.map((i) => ({
            ...i,
            hargaBeliDefault:
              i.hargaBeliDefault !== null ? String(i.hargaBeliDefault) : null,
          }))}
          canEdit={hasPermission(session, "permintaan_pembelian:edit")}
          canSubmit={
            hasPermission(session, "permintaan_pembelian:create") ||
            hasPermission(session, "permintaan_pembelian:edit")
          }
          canCreatePo={hasPermission(session, "pesanan_pembelian:create")}
        />
      </main>
    </AppShell>
  );
}
