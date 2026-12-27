import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession, hasAnyPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { BarangClient } from "./barang-client";

export const dynamic = "force-dynamic";

export default async function BarangPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const db = getDb();
  const [settings] = await db
    .select({ businessName: storeSettings.businessName })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return (
    <div className="min-h-screen bg-[#121212] md:pl-60">
      <AppNav
        businessName={settings?.businessName ?? "Manajemen Stok"}
        user={session}
        activePath="/barang"
      />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <BarangClient
          isAdmin={hasAnyPermission(session, [
            "barang:create",
            "barang:edit",
            "barang:delete",
          ])}
        />
      </main>
    </div>
  );
}
