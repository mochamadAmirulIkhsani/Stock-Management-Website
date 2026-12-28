import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import {
  getGroupedPermissionsCatalog,
  listRolesWithCounts,
} from "@/lib/roles";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PeranForbiddenView, PeranHeader } from "../peran-header";
import { PermissionMatrixClient } from "./permission-matrix-client";

export const dynamic = "force-dynamic";

export default async function HakAksesPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasAnyPermission(session, ["peran:view", "peran:manage"])) {
    return <PeranForbiddenView />;
  }

  const canManage = hasPermission(session, "peran:manage");
  const [businessName, { role: focusRoleSlug }, initialRoles, { groups }] =
    await Promise.all([
      getShellBusinessName(),
      searchParams,
      listRolesWithCounts(),
      getGroupedPermissionsCatalog(),
    ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/peran/hak-akses"
    >
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <PeranHeader activeTab="matrix" canManage={canManage} />
        <PermissionMatrixClient
          initialRoles={initialRoles}
          groups={groups}
          canManage={canManage}
          isSuperAdmin={session.isSuperAdmin}
          actorPermissions={session.permissions}
          initialFocusRoleSlug={focusRoleSlug ?? null}
        />
      </main>
    </AppShell>
  );
}
