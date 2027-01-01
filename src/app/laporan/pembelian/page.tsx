import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, pemasok } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getWibDaysAgoDateString, getWibTodayDateString } from "@/lib/reports";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PembelianReportClient } from "./pembelian-report-client";

export const dynamic = "force-dynamic";

export default async function LaporanPembelianPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "laporan_pembelian:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Laporan Pembelian." />
    );
  }

  const db = getDb();
  const [businessName, suppliers, warehouses] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        namaPemasok: pemasok.namaPemasok,
      })
      .from(pemasok)
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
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
      activePath="/laporan/pembelian"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PembelianReportClient
          suppliers={suppliers}
          warehouses={warehouses}
          defaultStartDate={getWibDaysAgoDateString(30)}
          defaultEndDate={getWibTodayDateString()}
          canExport={hasPermission(session, "laporan:export")}
        />
      </main>
    </AppShell>
  );
}
