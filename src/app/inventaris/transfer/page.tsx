import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { listTransferStok } from "@/lib/transfer-stok";
import { TransferListClient } from "./transfer-list-client";

export const dynamic = "force-dynamic";

export default async function TransferStokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "transfer_stok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Transfer Stok." />
    );
  }

  const db = getDb();
  const [businessName, initialList, warehouses] = await Promise.all([
    getShellBusinessName(),
    listTransferStok(db, { page: 1, pageSize: 20 }),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        isArchived: gudang.isArchived,
      })
      .from(gudang)
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/transfer"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <TransferListClient
          initialData={initialList}
          warehouses={warehouses}
          canCreate={hasPermission(session, "transfer_stok:create")}
        />
      </main>
    </AppShell>
  );
}
