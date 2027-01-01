import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, pelanggan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getWibDaysAgoDateString, getWibTodayDateString } from "@/lib/reports";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PenjualanReportClient } from "./penjualan-report-client";

export const dynamic = "force-dynamic";

export default async function LaporanPenjualanPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "laporan_penjualan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Laporan Penjualan." />
    );
  }

  const db = getDb();
  const [businessName, customers, warehouses] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: pelanggan.id,
        kodePelanggan: pelanggan.kodePelanggan,
        namaPelanggan: pelanggan.namaPelanggan,
      })
      .from(pelanggan)
      .orderBy(asc(pelanggan.namaPelanggan), asc(pelanggan.id)),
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
      activePath="/laporan/penjualan"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PenjualanReportClient
          customers={customers}
          warehouses={warehouses}
          defaultStartDate={getWibDaysAgoDateString(30)}
          defaultEndDate={getWibTodayDateString()}
          canExport={hasPermission(session, "laporan:export")}
          includeValuation={hasPermission(session, "valuasi_stok:view")}
        />
      </main>
    </AppShell>
  );
}
