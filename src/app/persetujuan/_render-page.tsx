import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasPermission } from "@/lib/auth";
import { listPersetujuan } from "@/lib/persetujuan";
import type { ApprovalTab } from "@/lib/persetujuan-constants";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PersetujuanClient } from "./persetujuan-client";

export async function renderPersetujuanTabPage(tab: ApprovalTab) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "persetujuan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat halaman Persetujuan." />
    );
  }

  const [businessName, data] = await Promise.all([
    getShellBusinessName(),
    listPersetujuan({ tab, page: 1, pageSize: 20 }, session),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/persetujuan/${tab}`}
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PersetujuanClient
          activeTab={tab}
          initialItems={data.items}
          initialTotal={data.total}
          initialTotalPages={data.totalPages}
          initialCounts={data.counts}
        />
      </main>
    </AppShell>
  );
}
