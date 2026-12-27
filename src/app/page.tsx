import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { isSetupComplete } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const db = getDb();
  const [settings] = await db
    .select()
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-4 py-12">
      <div className="w-full rounded-xl border border-slate-200 bg-white p-8 shadow-sm text-center">
        {settings?.logoPath && (
          <img
            src={settings.logoPath}
            alt={settings.businessName}
            className="mx-auto mb-4 h-16 w-16 rounded-lg object-contain border border-slate-100"
          />
        )}
        <h1 className="text-2xl font-semibold text-slate-900">
          {settings?.businessName ?? "Aplikasi Manajemen Stok"}
        </h1>
        {settings?.addressContact && (
          <p className="mt-2 text-sm text-slate-600 whitespace-pre-line">
            {settings.addressContact}
          </p>
        )}
        <div className="mt-6 rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
          Pengaturan awal selesai. Sistem siap digunakan.
        </div>
      </div>
    </main>
  );
}
