import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import { ALL_PERMISSION_CODES } from "@/lib/rbac";
import { listRolesWithCounts } from "@/lib/roles";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PeranForbiddenView, PeranHeader } from "./peran-header";
import { RolesListClient } from "./roles-list-client";

export const dynamic = "force-dynamic";

export default async function PeranPage() {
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
  const [businessName, initialRoles] = await Promise.all([
    getShellBusinessName(),
    listRolesWithCounts(),
  ]);

  return (
    <AppShell businessName={businessName} user={session} activePath="/peran">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PeranHeader activeTab="list" canManage={canManage} />
        <RolesListClient
          initialRoles={initialRoles}
          totalPermissions={ALL_PERMISSION_CODES.length}
          canManage={canManage}
        />
      </main>
    </AppShell>
  );
}
