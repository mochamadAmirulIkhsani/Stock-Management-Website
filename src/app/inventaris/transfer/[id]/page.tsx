import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getTransferStokDetail } from "@/lib/transfer-stok";
import { TransferDetailClient } from "./transfer-detail-client";

export const dynamic = "force-dynamic";

export default async function TransferStokDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "transfer_stok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Transfer Stok." />
    );
  }

  const { id: rawId } = await props.params;
  const id = parsePositiveIntId(rawId);
  if (!id) {
    notFound();
  }

  const db = getDb();
  const [businessName, detail, warehouses, barangOptions] = await Promise.all([
    getShellBusinessName(),
    getTransferStokDetail(db, id),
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
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(barang.isArchived, false))
      .orderBy(asc(barang.namaBarang), asc(barang.id)),
  ]);

  if (!detail) {
    notFound();
  }

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/inventaris/transfer/${detail.id}`}
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <TransferDetailClient
          initialDetail={detail}
          warehouses={warehouses}
          barangOptions={barangOptions}
          canCreate={hasPermission(session, "transfer_stok:create")}
          canReceive={hasPermission(session, "transfer_stok:receive")}
          canVoid={hasPermission(session, "mutasi_stok:void")}
        />
      </main>
    </AppShell>
  );
}
