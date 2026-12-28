import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { PelangganClient } from "./pelanggan-client";

export const dynamic = "force-dynamic";

export default async function PelangganPage({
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

  if (!hasPermission(session, "pelanggan:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat daftar Pelanggan." />
    );
  }

  const params = await searchParams;
  const initialQuery = params.q ?? "";
  const businessName = await getShellBusinessName();

  return (
    <AppShell businessName={businessName} user={session} activePath="/pelanggan">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PelangganClient
          initialQuery={initialQuery}
          canCreate={hasPermission(session, "pelanggan:create")}
          canEdit={hasPermission(session, "pelanggan:edit")}
          canDelete={hasPermission(session, "pelanggan:delete")}
        />
      </main>
    </AppShell>
  );
}
