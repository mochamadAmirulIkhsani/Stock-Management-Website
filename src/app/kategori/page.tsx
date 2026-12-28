import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { SimpleMasterClient } from "@/components/simple-master-client";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function KategoriPage() {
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
        activePath="/kategori"
      />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <SimpleMasterClient
          title="Master Kategori"
          description="Kelompokkan barang untuk mempermudah pencarian dan laporan."
          singularLabel="Kategori"
          endpoint="/api/kategori"
          placeholder="Contoh: Minuman, Sembako, Elektronik"
          emptyMessage="Belum ada kategori. Tambahkan kategori pertama di atas."
          isAdmin={hasPermission(session, "kategori:manage")}
        />
      </main>
    </div>
  );
}
