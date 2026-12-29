import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SimpleMasterClient } from "@/components/simple-master-client";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";

export const dynamic = "force-dynamic";

export default async function BarangMerekPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "merek:manage")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk mengelola Master Merek." />
    );
  }

  const businessName = await getShellBusinessName();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang/merek"
    >
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <SimpleMasterClient
          title="Master Merek"
          description="Kelola daftar merek barang untuk pengelompokan katalog dan penyaringan."
          singularLabel="Merek"
          endpoint="/api/merek"
          placeholder="Contoh: Indofood, Unilever, Wings"
          emptyMessage="Belum ada merek. Tambahkan merek pertama di atas."
          isAdmin={hasPermission(session, "merek:manage")}
        />
      </main>
    </AppShell>
  );
}
