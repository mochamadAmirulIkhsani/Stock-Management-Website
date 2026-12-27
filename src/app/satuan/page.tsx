import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { SimpleMasterClient } from "@/components/simple-master-client";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function SatuanPage() {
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
        activePath="/satuan"
      />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <SimpleMasterClient
          title="Master Satuan"
          description="Satuan dasar pengukuran untuk setiap barang (misalnya pcs, dus, kg, liter)."
          singularLabel="Satuan"
          endpoint="/api/satuan"
          placeholder="Contoh: pcs, dus, kg, liter"
          emptyMessage="Belum ada satuan terdaftar."
          isAdmin={hasPermission(session, "satuan:manage")}
        />
      </main>
    </div>
  );
}
