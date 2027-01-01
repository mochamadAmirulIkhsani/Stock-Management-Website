import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
import { listUserNotifications } from "@/lib/notifications";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { NotifikasiClient } from "./notifikasi-client";

export const dynamic = "force-dynamic";

export default async function NotifikasiPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const [businessName, initialData] = await Promise.all([
    getShellBusinessName(),
    listUserNotifications(session.id, { filter: "all", page: 1, pageSize: 20 }),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/notifikasi"
    >
      <NotifikasiClient initialData={initialData} />
    </AppShell>
  );
}
