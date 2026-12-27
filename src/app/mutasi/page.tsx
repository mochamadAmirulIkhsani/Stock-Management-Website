import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { MutasiClient } from "./mutasi-client";

export const dynamic = "force-dynamic";

export default async function MutasiPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; barangId?: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  const initialType =
    params.type?.toUpperCase() === "KELUAR" ? "KELUAR" : "MASUK";
  const initialBarangId = params.barangId ?? "";

  const db = getDb();
  const [settings] = await db
    .select({ businessName: storeSettings.businessName })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return (
    <div className="min-h-screen bg-slate-50">
      <AppNav
        businessName={settings?.businessName ?? "Manajemen Stok"}
        user={session}
        activePath="/mutasi"
      />
      <main className="mx-auto max-w-6xl px-4 py-8 pb-24 sm:px-6 md:pb-8">
        <MutasiClient
          initialType={initialType}
          initialBarangId={initialBarangId}
        />
      </main>
    </div>
  );
}
