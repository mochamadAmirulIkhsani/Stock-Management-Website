import { and, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTabs } from "@/components/settings-tabs";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { CadanganClient, type BackupHistoryItem } from "./cadangan-client";

export const dynamic = "force-dynamic";

export default async function PengaturanCadanganPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "cadangan:manage")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk mengelola Cadangan & Pemulihan." />
    );
  }

  const db = getDb();
  const [businessName, historyRows] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        actorUsername: auditLog.actorUsername,
        details: auditLog.details,
        ipAddress: auditLog.ipAddress,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.stream, "SYSTEM"),
          inArray(auditLog.action, ["BACKUP_DOWNLOAD", "BACKUP_RESTORE"])
        )
      )
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(50),
  ]);

  const initialHistory: BackupHistoryItem[] = historyRows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  }));

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengaturan/cadangan"
    >
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <SettingsTabs activeTab="cadangan" />
        <CadanganClient initialHistory={initialHistory} />
      </main>
    </AppShell>
  );
}
