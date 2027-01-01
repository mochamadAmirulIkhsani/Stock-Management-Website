import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasPermission } from "@/lib/auth";
import { getWibDaysAgoDateString, getWibTodayDateString } from "@/lib/reports";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PemasokReportClient } from "./pemasok-report-client";

export const dynamic = "force-dynamic";

export default async function LaporanPemasokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "laporan_pembelian:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Laporan Pemasok." />
    );
  }

  const businessName = await getShellBusinessName();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/laporan/pemasok"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PemasokReportClient
          defaultStartDate={getWibDaysAgoDateString(30)}
          defaultEndDate={getWibTodayDateString()}
          canExport={hasPermission(session, "laporan:export")}
        />
      </main>
    </AppShell>
  );
}
