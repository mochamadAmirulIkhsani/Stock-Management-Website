import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { adjustmentReasons, barang, gudang, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PenyesuaianListClient } from "./penyesuaian-list-client";

export const dynamic = "force-dynamic";

export default async function PenyesuaianStokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "penyesuaian_stok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Penyesuaian Stok." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, reasons, items] = await Promise.all([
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

  const canCreate = hasPermission(session, "penyesuaian_stok:create");

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/penyesuaian"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PenyesuaianListClient
          warehouses={warehouses}
          reasons={reasons}
          barangOptions={items}
          canCreate={canCreate}
        />
      </main>
    </AppShell>
  );
}
