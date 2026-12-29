import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, kategori } from "@/db/schema";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { SisaStokClient } from "./sisa-stok-client";

export const dynamic = "force-dynamic";

export default async function RingkasanSisaStokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "stok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Ringkasan Sisa Stok." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, categories] = await Promise.all([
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
      .select({ id: kategori.id, name: kategori.name })
      .from(kategori)
      .orderBy(asc(kategori.name)),
  ]);

  const canEditPlacement = hasAnyPermission(session, [
    "lokasi_gudang:manage",
    "gudang:manage",
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/sisa-stok"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <SisaStokClient
          warehouses={warehouses}
          categories={categories}
          canEditPlacement={canEditPlacement}
        />
      </main>
    </AppShell>
  );
}
