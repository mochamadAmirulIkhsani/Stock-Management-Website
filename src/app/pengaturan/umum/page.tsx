import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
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
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
        <div className="w-full rounded-xl border border-[#FF453A]/40 bg-[#1E1E1E] p-8">
          <h1 className="text-xl font-semibold text-white">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-[#98989D]">
            Anda tidak memiliki hak akses untuk melihat halaman Pengaturan Umum.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF]"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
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
