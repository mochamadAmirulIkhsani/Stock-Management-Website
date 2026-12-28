import { asc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { roles } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { CreateUserClient } from "./create-user-client";

export const dynamic = "force-dynamic";

export default async function TambahPenggunaPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengguna:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk menambah pengguna baru." />
    );
  }

  const db = getDb();
  const [businessName, allRoles] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: roles.id,
        slug: roles.slug,
        name: roles.name,
        description: roles.description,
      })
      .from(roles)
      .orderBy(asc(roles.id)),
  ]);

  const assignableRoles = session.isSuperAdmin
    ? allRoles
    : allRoles.filter((r) => r.slug !== SYSTEM_ROLE_SLUGS.SUPER_ADMIN);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pengguna/tambah"
    >
      <CreateUserClient roles={assignableRoles} />
    </AppShell>
  );
}
