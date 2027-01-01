import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
import { getUserNotificationPreferences } from "@/lib/notifications";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { AccountSettingsClient } from "./account-settings-client";

export const dynamic = "force-dynamic";

export default async function AkunPengaturanPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const [businessName, initialNotificationPrefs] = await Promise.all([
    getShellBusinessName(),
    getUserNotificationPreferences(session.id),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/akun/pengaturan"
    >
      <AccountSettingsClient
        username={session.username}
        namaLengkap={session.namaLengkap}
        initialNotificationPrefs={initialNotificationPrefs}
      />
    </AppShell>
  );
}
