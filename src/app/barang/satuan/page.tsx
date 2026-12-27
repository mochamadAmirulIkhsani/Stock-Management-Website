import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SimpleMasterClient } from "@/components/simple-master-client";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";

export const dynamic = "force-dynamic";

export default async function BarangSatuanPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "satuan:manage")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk mengelola Master Satuan." />
    );
  }

  const businessName = await getShellBusinessName();

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang/satuan"
    >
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
    </AppShell>
  );
}
