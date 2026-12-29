import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { ZonaLokasiClient } from "./zona-lokasi-client";

export const dynamic = "force-dynamic";

export default async function ZonaLokasiPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasAnyPermission(session, ["gudang:view", "lokasi_gudang:manage"])) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Zona & Lokasi Gudang." />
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
      activePath="/gudang/zona-lokasi"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <ZonaLokasiClient
          warehouses={warehouses}
          canManage={hasPermission(session, "lokasi_gudang:manage")}
        />
      </main>
    </AppShell>
  );
}
