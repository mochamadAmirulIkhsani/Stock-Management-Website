import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getWibDaysAgoDateString, getWibTodayDateString } from "@/lib/reports";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { StokOpnameReportClient } from "./stok-opname-report-client";

export const dynamic = "force-dynamic";

export default async function LaporanStokOpnamePage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "laporan_inventaris:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Laporan Stok Opname." />
    );
  }

  const db = getDb();
  const [businessName, warehouses] = await Promise.all([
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
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/laporan/stok-opname"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <StokOpnameReportClient
          warehouses={warehouses}
          defaultStartDate={getWibDaysAgoDateString(90)}
          defaultEndDate={getWibTodayDateString()}
          canExport={hasPermission(session, "laporan:export")}
          includeValuation={hasPermission(session, "valuasi_stok:view")}
        />
      </main>
    </AppShell>
  );
}
