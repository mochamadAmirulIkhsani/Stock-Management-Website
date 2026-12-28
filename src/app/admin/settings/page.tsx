import { isNotNull } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { StoreSettingsClient } from "./store-settings-client";

export const dynamic = "force-dynamic";

export default async function AdminStoreSettingsPage() {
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
        <div className="w-full rounded-xl border border-red-200 bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-slate-600">
            Anda tidak memiliki hak akses untuk membuka halaman ini.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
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
      <main className="mx-auto max-w-3xl px-4 py-8 pb-24 sm:px-6 md:pb-8">
        <StoreSettingsClient
          initialBusinessName={settings?.businessName ?? ""}
          initialLogoPath={settings?.logoPath ?? null}
          initialAddressContact={settings?.addressContact ?? ""}
        />
      </main>
    </div>
  );
}
