import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { LogAktivitasStreamClient } from "@/components/log-aktivitas-stream-client";
import { listActivityLogs } from "@/lib/activity-logs";
import {
  AUDIT_STREAM_TABS,
  type AuditStreamSlug,
} from "@/lib/audit-constants";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";

export async function renderLogAktivitasStreamPage(slug: AuditStreamSlug) {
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

  const streamMeta = AUDIT_STREAM_TABS.find((t) => t.slug === slug)!;

  const [businessName, data] = await Promise.all([
    getShellBusinessName(),
    listActivityLogs({
      stream: streamMeta.stream,
      page: 1,
      pageSize: 25,
      includeFilterOptions: true,
    }),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={streamMeta.href}
    >
      <LogAktivitasStreamClient
        streamMeta={streamMeta}
        initialItems={data.items}
        initialPagination={data.pagination}
        actorOptions={data.filterOptions?.actors ?? []}
        actionOptions={data.filterOptions?.actions ?? []}
      />
    </AppShell>
  );
}
