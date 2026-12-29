import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTabs } from "@/components/settings-tabs";
import { getSession, hasPermission } from "@/lib/auth";
import { listAdjustmentReasons } from "@/lib/gudang";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getInventarisApprovalSettings } from "@/lib/system-settings";
import { InventarisSettingsClient } from "./inventaris-settings-client";

export const dynamic = "force-dynamic";

export default async function PengaturanInventarisPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengaturan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Pengaturan Inventaris." />
    );
  }

  const [businessName, reasons, approvalSettings] = await Promise.all([
    getShellBusinessName(),
    listAdjustmentReasons(),
    getInventarisApprovalSettings(),
  ]);

  const serialized = reasons.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengaturan/inventaris"
    >
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <SettingsTabs activeTab="inventaris" />
        <InventarisSettingsClient
          initialReasons={serialized}
          initialApprovalSettings={approvalSettings}
          canManage={hasPermission(session, "pengaturan:manage")}
        />
      </main>
    </AppShell>
  );
}
