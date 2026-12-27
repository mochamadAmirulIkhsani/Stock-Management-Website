import { asc } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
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
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
        <div className="w-full rounded-2xl border border-[#FF453A]/40 bg-[#1E1E1E] p-8">
          <h1 className="text-xl font-semibold text-white">Akses Ditolak</h1>
          <p className="mt-2 text-sm text-[#98989D]">
            Anda tidak memiliki hak akses untuk menambah pengguna baru.
          </p>
          <Link
            href="/pengguna"
            className="mt-6 inline-block rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF]"
          >
            Kembali ke Daftar Pengguna
          </Link>
        </div>
      </main>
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
