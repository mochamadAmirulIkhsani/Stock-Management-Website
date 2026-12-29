import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTabs } from "@/components/settings-tabs";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getUmumSettings } from "@/lib/system-settings";
import { UmumSettingsClient } from "./umum-settings-client";

export const dynamic = "force-dynamic";

export default async function PengaturanUmumPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengaturan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat halaman Pengaturan Umum." />
    );
  }

  const [businessName, umum] = await Promise.all([
    getShellBusinessName(),
    getUmumSettings(),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengaturan/umum"
    >
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <SettingsTabs activeTab="umum" />
        <UmumSettingsClient
          initialSettings={umum}
          canManage={hasPermission(session, "pengaturan:manage")}
        />
      </main>
    </AppShell>
  );
}
