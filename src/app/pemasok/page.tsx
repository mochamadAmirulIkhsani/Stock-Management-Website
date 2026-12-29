import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PemasokClient } from "./pemasok-client";

export const dynamic = "force-dynamic";

export default async function PemasokPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "pemasok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat daftar Pemasok." />
    );
  }

  const params = await searchParams;
  const initialQuery = params.q ?? "";
  const businessName = await getShellBusinessName();

  return (
    <AppShell businessName={businessName} user={session} activePath="/pemasok">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PemasokClient
          initialQuery={initialQuery}
          canCreate={hasPermission(session, "pemasok:create")}
          canEdit={hasPermission(session, "pemasok:edit")}
          canDelete={hasPermission(session, "pemasok:delete")}
        />
      </main>
    </AppShell>
  );
}
