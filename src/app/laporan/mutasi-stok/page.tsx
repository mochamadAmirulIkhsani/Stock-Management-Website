import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, users } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getWibDaysAgoDateString, getWibTodayDateString } from "@/lib/reports";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { MutasiStokReportClient } from "./mutasi-stok-report-client";

export const dynamic = "force-dynamic";

export default async function LaporanMutasiStokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "laporan_inventaris:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Laporan Mutasi Stok." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, itemsList, usersList] = await Promise.all([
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
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
      })
      .from(barang)
      .orderBy(asc(barang.namaBarang), asc(barang.id))
      .limit(500),
    db
      .select({ id: users.id, username: users.username })
      .from(users)
      .orderBy(asc(users.username)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/laporan/mutasi-stok"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <MutasiStokReportClient
          warehouses={warehouses}
          barangOptions={itemsList}
          usersList={usersList}
          defaultStartDate={getWibDaysAgoDateString(30)}
          defaultEndDate={getWibTodayDateString()}
          canExport={hasPermission(session, "laporan:export")}
          includeValuation={hasPermission(session, "valuasi_stok:view")}
        />
      </main>
    </AppShell>
  );
}
