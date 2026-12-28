import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTabs } from "@/components/settings-tabs";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getKeamananSettings } from "@/lib/system-settings";
import { KeamananSettingsClient } from "./keamanan-settings-client";

export const dynamic = "force-dynamic";

export default async function PengaturanKeamananPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengaturan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat halaman Pengaturan Keamanan." />
    );
  }

  const [businessName, keamanan] = await Promise.all([
    getShellBusinessName(),
    getKeamananSettings(),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengaturan/keamanan"
    >
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <SettingsTabs activeTab="keamanan" />
        <KeamananSettingsClient
          initialSettings={keamanan}
          canManage={hasPermission(session, "pengaturan:manage")}
          isSuperAdmin={session.isSuperAdmin}
        />
      </main>
    </AppShell>
  );
}
