import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SimpleMasterClient } from "@/components/simple-master-client";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";

export const dynamic = "force-dynamic";

export default async function BarangKategoriPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "kategori:manage")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk mengelola Master Kategori." />
    );
  }

  const businessName = await getShellBusinessName();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang/kategori"
    >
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
    </AppShell>
  );
}
