import { desc } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { AuditLogClient } from "./audit-log-client";

export const dynamic = "force-dynamic";

export default async function AdminAuditLogPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "log_aktivitas:view")) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
        <div className="w-full rounded-xl border border-red-200 bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-slate-600">
            Anda tidak memiliki hak akses untuk membuka halaman ini.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
    );
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(auditLog)
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(100);

  const serialized = rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));

  return <AuditLogClient initialLogs={serialized} />;
}
