import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getDb } from "@/db";
import { roles, users } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { UsersListClient } from "./users-list-client";

export const dynamic = "force-dynamic";

export default async function PenggunaPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pengguna:view")) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
        <div className="w-full rounded-2xl border border-[#FF453A]/40 bg-[#1E1E1E] p-8">
          <h1 className="text-xl font-semibold text-white">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-[#98989D]">
            Anda tidak memiliki hak akses untuk melihat halaman Manajemen Pengguna.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF]"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
    );
  }

  const db = getDb();
  const [businessName, rows, allRoles] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        namaLengkap: users.namaLengkap,
        roleId: users.roleId,
        roleSlug: roles.slug,
        roleName: roles.name,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        lockedUntil: users.lockedUntil,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(asc(users.id)),
    db
      .select({
        id: roles.id,
        slug: roles.slug,
        name: roles.name,
        isSystem: roles.isSystem,
      })
      .from(roles)
      .orderBy(asc(roles.id)),
  ]);

  const serializedUsers = rows.map((r) => ({
    ...r,
    lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
    lockedUntil: r.lockedUntil ? r.lockedUntil.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <AppShell businessName={businessName} user={session} activePath="/pengguna">
      <UsersListClient
        initialUsers={serializedUsers}
        roles={allRoles}
        currentUserId={session.id}
        isSuperAdmin={session.isSuperAdmin}
        canCreate={hasPermission(session, "pengguna:create")}
        canEdit={hasPermission(session, "pengguna:edit")}
        canViewActivity={hasPermission(session, "aktivitas_pengguna:view")}
      />
    </AppShell>
  );
}
