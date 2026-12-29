import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { MutasiClient } from "@/app/mutasi/mutasi-client";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang, users } from "@/db/schema";
import {
  getSession,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
} from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";

export const dynamic = "force-dynamic";

export default async function InventarisMutasiPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; barangId?: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (
    !hasAnyPermission(session, [
      "mutasi_stok:view",
      "barang_masuk:view",
      "barang_keluar:view",
    ])
  ) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuka Mutasi Stok." />
    );
  }

  const canOpname = hasPermission(session, "stok_opname:finalize");
  const canVoid = hasPermission(session, "mutasi_stok:void");
  const canExport = hasAllPermissions(session, [
    "laporan_inventaris:view",
    "laporan:export",
  ]);

  const params = await searchParams;
  const requestedType = params.type?.toUpperCase();
  const initialType: "MASUK" | "KELUAR" | "OPNAME" =
    requestedType === "OPNAME" && canOpname
      ? "OPNAME"
      : requestedType === "KELUAR"
        ? "KELUAR"
        : "MASUK";
  const initialBarangId = params.barangId ?? "";

  const db = getDb();
  const [businessName, usersList, gudangList] = await Promise.all([
    getShellBusinessName(),
    db
      .select({ id: users.id, username: users.username })
      .from(users)
      .orderBy(asc(users.username)),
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
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/mutasi"
    >
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <MutasiClient
          initialType={initialType}
          initialBarangId={initialBarangId}
          canOpname={canOpname}
          canVoid={canVoid}
          canExport={canExport}
          usersList={usersList}
          gudangList={gudangList}
        />
      </main>
    </AppShell>
  );
}
