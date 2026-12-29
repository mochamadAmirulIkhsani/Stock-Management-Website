import { asc, isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { getDb } from "@/db";
import { storeSettings, users } from "@/db/schema";
import { getSession, hasAllPermissions, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { MutasiClient } from "./mutasi-client";

export const dynamic = "force-dynamic";

export default async function MutasiPage({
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
  const [[settings], usersList] = await Promise.all([
    db
      .select({ businessName: storeSettings.businessName })
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1),
    db
      .select({ id: users.id, username: users.username })
      .from(users)
      .orderBy(asc(users.username)),
  ]);

  return (
    <div className="min-h-screen bg-[#121212] md:pl-60">
      <AppNav
        businessName={settings?.businessName ?? "Manajemen Stok"}
        user={session}
        activePath="/mutasi"
      />
      <main className="mx-auto max-w-6xl px-4 py-8 pb-24 sm:px-6 md:pb-8">
        <MutasiClient
          initialType={initialType}
          initialBarangId={initialBarangId}
          canOpname={canOpname}
          canVoid={canVoid}
          canExport={canExport}
          usersList={usersList}
        />
      </main>
    </div>
  );
}
