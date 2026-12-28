import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getPerUserActivityData } from "@/lib/user-activity";
import { UserActivityClient } from "./user-activity-client";

export const dynamic = "force-dynamic";

export default async function AktivitasPenggunaPage({
  searchParams,
}: {
  searchParams: Promise<{ userId?: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "aktivitas_pengguna:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Aktivitas Pengguna." />
    );
  }

  const params = await searchParams;
  const parsedUserId = params.userId ? parsePositiveIntId(params.userId) : null;
  const [businessName, initialData] = await Promise.all([
    getShellBusinessName(),
    getPerUserActivityData({
      userId: parsedUserId,
      limit: 100,
    }),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengguna/aktivitas"
    >
      <UserActivityClient
        initialSummaries={initialData.summaries}
        initialSelectedUserId={
          initialData.selectedUser ? initialData.selectedUser.id : null
        }
        initialHistory={initialData.history}
      />
    </AppShell>
  );
}
