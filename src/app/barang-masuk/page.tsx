import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, pemasok } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangMasukListClient } from "./barang-masuk-list-client";

export const dynamic = "force-dynamic";

export default async function BarangMasukPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_masuk:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat dokumen Barang Masuk." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, suppliers] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
        isDefault: gudang.isDefault,
      })
      .from(gudang)
      .where(eq(gudang.isArchived, false))
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
    db
      .select({
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        namaPemasok: pemasok.namaPemasok,
      })
      .from(pemasok)
      .where(eq(pemasok.isArchived, false))
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
  ]);

  const canCreate = hasPermission(session, "barang_masuk:create");

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang-masuk"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <BarangMasukListClient
          warehouses={warehouses}
          suppliers={suppliers}
          canCreate={canCreate}
        />
      </main>
    </AppShell>
  );
}
