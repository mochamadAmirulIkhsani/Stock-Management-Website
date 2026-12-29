import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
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
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat halaman Profil Usaha." />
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
    <AppShell
      businessName={settings?.businessName ?? "Manajemen Stok"}
      user={session}
      activePath="/pengaturan/profil-usaha"
    >
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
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
    </AppShell>
  );
}
