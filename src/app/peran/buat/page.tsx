import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getSession, hasPermission } from "@/lib/auth";
import { getGroupedPermissionsCatalog } from "@/lib/roles";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PeranForbiddenView, PeranHeader } from "../peran-header";
import { CreateRoleClient } from "./create-role-client";

export const dynamic = "force-dynamic";

export default async function BuatPeranPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "peran:manage")) {
    return (
      <PeranForbiddenView message="Hanya pengguna dengan hak akses peran:manage yang dapat membuat peran baru." />
    );
  }

  const [businessName, { groups }] = await Promise.all([
    getShellBusinessName(),
    getGroupedPermissionsCatalog(),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/peran/buat"
    >
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <PeranHeader activeTab="create" canManage />
        <CreateRoleClient
          groups={groups}
          actorPermissions={session.permissions}
          isSuperAdmin={session.isSuperAdmin}
        />
      </main>
    </AppShell>
  );
}
