import { redirect } from "next/navigation";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import { ALL_PERMISSION_CODES } from "@/lib/rbac";
import { listRolesWithCounts } from "@/lib/roles";
import { isSetupComplete } from "@/lib/setup";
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
  const initialRoles = await listRolesWithCounts();

  return (
    <div className="min-h-screen bg-[#121212] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <PeranHeader activeTab="list" canManage={canManage} />
        <RolesListClient
          initialRoles={initialRoles}
          totalPermissions={ALL_PERMISSION_CODES.length}
          canManage={canManage}
        />
      </div>
    </div>
  );
}
