import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTabs } from "@/components/settings-tabs";
import { getSession, hasPermission } from "@/lib/auth";
import { getDocumentNumberingConfigs } from "@/lib/document-numbering";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PenomoranDokumenClient } from "./penomoran-dokumen-client";

export const dynamic = "force-dynamic";

export default async function PengaturanPenomoranDokumenPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengaturan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat halaman Penomoran Dokumen." />
    );
  }

  const [businessName, numberingData] = await Promise.all([
    getShellBusinessName(),
    getDocumentNumberingConfigs(),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengaturan/penomoran-dokumen"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <SettingsTabs activeTab="penomoran-dokumen" />
        <PenomoranDokumenClient
          initialItems={numberingData.items}
          timezone={numberingData.timezone}
          canManage={hasPermission(session, "pengaturan:manage")}
        />
      </main>
    </AppShell>
  );
}
