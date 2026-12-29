import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, kategori } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { listStokOpnameSessions } from "@/lib/stok-opname";
import { OpnameListClient } from "./opname-list-client";

export const dynamic = "force-dynamic";

export default async function InventarisOpnamePage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "stok_opname:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuka Stok Opname." />
    );
  }

  const canCreate = hasPermission(session, "stok_opname:create");
  const db = getDb();

  const [businessName, initialData, gudangList, kategoriList] =
    await Promise.all([
      getShellBusinessName(),
      listStokOpnameSessions({ page: 1, pageSize: 20 }),
      db
        .select({
          id: gudang.id,
          kode: gudang.kodeGudang,
          nama: gudang.namaGudang,
          isDefault: gudang.isDefault,
        })
        .from(gudang)
        .where(eq(gudang.isArchived, false))
        .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
      db
        .select({ id: kategori.id, name: kategori.name })
        .from(kategori)
        .orderBy(asc(kategori.name)),
    ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/opname"
    >
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <OpnameListClient
          initialItems={initialData.items}
          initialTotal={initialData.total}
          initialTotalPages={initialData.totalPages}
          canCreate={canCreate}
          gudangList={gudangList}
          kategoriList={kategoriList}
        />
      </main>
    </AppShell>
  );
}
