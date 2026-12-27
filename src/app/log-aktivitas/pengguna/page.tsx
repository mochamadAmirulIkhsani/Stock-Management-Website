import { desc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { LogAktivitasClient } from "./log-aktivitas-client";

export const dynamic = "force-dynamic";

export default async function LogAktivitasPenggunaPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "log_aktivitas:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuka Log Aktivitas." />
    );
  }

  const db = getDb();
  const [businessName, rows] = await Promise.all([
    getShellBusinessName(),
    db
      .select()
      .from(auditLog)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(100),
  ]);

  const serialized = rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/log-aktivitas/pengguna"
    >
      <LogAktivitasClient initialLogs={serialized} />
    </AppShell>
  );
}
