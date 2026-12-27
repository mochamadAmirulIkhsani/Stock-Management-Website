import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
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
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
        <div className="w-full rounded-2xl border border-[#FF453A]/40 bg-[#1E1E1E] p-8">
          <h1 className="text-xl font-semibold text-white">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-[#98989D]">
            Anda tidak memiliki hak akses untuk melihat Aktivitas Pengguna.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF]"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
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
