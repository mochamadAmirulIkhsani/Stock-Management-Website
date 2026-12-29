import { asc, desc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PrListClient } from "./pr-list-client";

export const dynamic = "force-dynamic";

export default async function PermintaanPembelianPage() {
  if (!(await isSetupComplete())) redirect("/setup");
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasPermission(session, "permintaan_pembelian:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Permintaan Pembelian." />
    );
  }

  const db = getDb();
  const [businessName, warehouses] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
      })
      .from(gudang)
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pembelian/permintaan"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PrListClient
          warehouses={warehouses}
          canCreate={hasPermission(session, "permintaan_pembelian:create")}
          canCreatePo={hasPermission(session, "pesanan_pembelian:create")}
        />
      </main>
    </AppShell>
  );
}
