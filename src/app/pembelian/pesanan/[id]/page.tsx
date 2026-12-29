import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, pemasok, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getPesananPembelianById } from "@/lib/pesanan-pembelian";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getPembelianSettings } from "@/lib/system-settings";
import { PoDetailClient } from "./po-detail-client";

export const dynamic = "force-dynamic";

export default async function PesananPembelianDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) redirect("/setup");
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "pesanan_pembelian:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Pesanan Pembelian." />
    );
  }

  const { id: rawId } = await props.params;
  const id = parsePositiveIntId(rawId);
  if (!id) notFound();

  const db = getDb();
  const [businessName, detail, settings, warehouses, suppliers, items] =
    await Promise.all([
      getShellBusinessName(),
      getPesananPembelianById(id, db),
      getPembelianSettings(db),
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
    ]);

  if (!detail) notFound();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/pembelian/pesanan/${detail.id}`}
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PoDetailClient
          initialDetail={detail}
          warehouses={warehouses}
          suppliers={suppliers}
          barangOptions={items.map((i) => ({
            ...i,
            hargaBeliDefault:
              i.hargaBeliDefault !== null ? String(i.hargaBeliDefault) : null,
          }))}
          defaultPpnPercent={String(settings.defaultPpnPercent)}
          defaultPaymentTermsDays={settings.defaultPaymentTermsDays}
          canEdit={hasPermission(session, "pesanan_pembelian:edit")}
          canSubmit={
            hasPermission(session, "pesanan_pembelian:create") ||
            hasPermission(session, "pesanan_pembelian:edit")
          }
          canCancel={hasPermission(session, "pesanan_pembelian:cancel")}
          canCreateBarangMasuk={hasPermission(session, "barang_masuk:create")}
        />
      </main>
    </AppShell>
  );
}
