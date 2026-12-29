import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTabs } from "@/components/settings-tabs";
import { getDb } from "@/db";
import { gudang } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getGudangSettings } from "@/lib/gudang";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { GudangSettingsClient } from "./gudang-settings-client";

export const dynamic = "force-dynamic";

export default async function PengaturanGudangPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengaturan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Pengaturan Gudang." />
    );
  }

  const db = getDb();
  const [businessName, settings, warehouses] = await Promise.all([
    getShellBusinessName(),
    getGudangSettings(db),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
      })
      .from(gudang)
      .where(eq(gudang.isArchived, false))
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengaturan/gudang"
    >
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <SettingsTabs activeTab="gudang" />
        <GudangSettingsClient
          initialSettings={settings}
          warehouses={warehouses}
          canManage={hasPermission(session, "pengaturan:manage")}
        />
      </main>
    </AppShell>
  );
}
