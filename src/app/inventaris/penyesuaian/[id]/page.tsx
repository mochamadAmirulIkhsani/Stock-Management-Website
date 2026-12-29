import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { adjustmentReasons, barang, gudang, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getPenyesuaianStokById } from "@/lib/penyesuaian-stok";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PenyesuaianDetailClient } from "./penyesuaian-detail-client";

export const dynamic = "force-dynamic";

export default async function PenyesuaianStokDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "penyesuaian_stok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Penyesuaian Stok." />
    );
  }

  const { id: rawId } = await props.params;
  const id = parsePositiveIntId(rawId);
  if (!id) {
    notFound();
  }

  const db = getDb();
  const [businessName, detail, warehouses, reasons, barangOptions] =
    await Promise.all([
      getShellBusinessName(),
      getPenyesuaianStokById(id, db),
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
          id: adjustmentReasons.id,
          code: adjustmentReasons.code,
          name: adjustmentReasons.name,
        })
        .from(adjustmentReasons)
        .where(eq(adjustmentReasons.isActive, true))
        .orderBy(desc(adjustmentReasons.isSystem), asc(adjustmentReasons.name)),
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
        .orderBy(asc(barang.namaBarang), asc(barang.id))
        .limit(500),
    ]);

  if (!detail) {
    notFound();
  }

  const canManage = hasPermission(session, "penyesuaian_stok:create");
  const canVoid = hasPermission(session, "mutasi_stok:void");

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/inventaris/penyesuaian/${id}`}
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PenyesuaianDetailClient
          initialDetail={detail}
          warehouses={warehouses}
          reasons={reasons}
          barangOptions={barangOptions}
          canManage={canManage}
          canVoid={canVoid}
        />
      </main>
    </AppShell>
  );
}
