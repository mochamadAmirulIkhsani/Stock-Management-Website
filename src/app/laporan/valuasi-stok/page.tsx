import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, kategori, merek } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getWibTodayDateString } from "@/lib/reports";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { ValuasiStokReportClient } from "./valuasi-stok-report-client";

export const dynamic = "force-dynamic";

export default async function LaporanValuasiStokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (
    !hasPermission(session, "laporan_valuasi:view") ||
    !hasPermission(session, "valuasi_stok:view")
  ) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Laporan Valuasi Stok." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, categories, brands] = await Promise.all([
    getShellBusinessName(),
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
      .select({ id: kategori.id, name: kategori.name })
      .from(kategori)
      .orderBy(asc(kategori.name)),
    db
      .select({ id: merek.id, name: merek.name })
      .from(merek)
      .orderBy(asc(merek.name)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/laporan/valuasi-stok"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <ValuasiStokReportClient
          warehouses={warehouses}
          categories={categories}
          brands={brands}
          todayWib={getWibTodayDateString()}
          canExport={hasPermission(session, "laporan:export")}
        />
      </main>
    </AppShell>
  );
}
