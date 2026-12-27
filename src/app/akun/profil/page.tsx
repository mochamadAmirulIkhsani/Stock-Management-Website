import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { roles, users } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { ProfileClient } from "./profile-client";

export const dynamic = "force-dynamic";

export default async function AkunProfilPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const db = getDb();
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      namaLengkap: users.namaLengkap,
      roleId: users.roleId,
      roleSlug: roles.slug,
      roleName: roles.name,
      roleDescription: roles.description,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, session.id))
    .limit(1);

  if (!row) {
    redirect("/login");
  }

  return (
    <ProfileClient
      initialProfile={{
        ...row,
        isSuperAdmin: session.isSuperAdmin,
        permissionsCount: session.permissions.length,
        lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      }}
    />
  );
}
