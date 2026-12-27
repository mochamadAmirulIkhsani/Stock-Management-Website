import { isNotNull } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { SettingsTabs } from "@/components/settings-tabs";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { ProfilUsahaClient } from "./profil-usaha-client";

export const dynamic = "force-dynamic";

export default async function PengaturanProfilUsahaPage() {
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
            Anda tidak memiliki hak akses untuk melihat halaman Profil Usaha.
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

  const db = getDb();
  const [settings] = await db
    .select({
      businessName: storeSettings.businessName,
      logoPath: storeSettings.logoPath,
      addressContact: storeSettings.addressContact,
      npwp: storeSettings.npwp,
      telepon: storeSettings.telepon,
      emailUsaha: storeSettings.emailUsaha,
      website: storeSettings.website,
    })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return (
    <div className="min-h-screen bg-[#121212] md:pl-60">
      <AppNav
        businessName={settings?.businessName ?? "Manajemen Stok"}
        user={session}
        activePath="/admin/settings"
      />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 pb-24 sm:px-6 md:pb-8">
        <SettingsTabs activeTab="profil-usaha" />
        <ProfilUsahaClient
          initialBusinessName={settings?.businessName ?? ""}
          initialLogoPath={settings?.logoPath ?? null}
          initialAddressContact={settings?.addressContact ?? ""}
          initialNpwp={settings?.npwp ?? ""}
          initialTelepon={settings?.telepon ?? ""}
          initialEmailUsaha={settings?.emailUsaha ?? ""}
          initialWebsite={settings?.website ?? ""}
          canManage={hasPermission(session, "pengaturan:manage")}
          canManageBackup={hasPermission(session, "cadangan:manage")}
        />
      </main>
    </div>
  );
}
