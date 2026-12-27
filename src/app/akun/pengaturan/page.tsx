import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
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

  const businessName = await getShellBusinessName();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/akun/pengaturan"
    >
      <AccountSettingsClient
        username={session.username}
        namaLengkap={session.namaLengkap}
      />
    </AppShell>
  );
}
