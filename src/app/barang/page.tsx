import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangClient } from "./barang-client";

export const dynamic = "force-dynamic";

export default async function BarangPage({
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

  if (!hasPermission(session, "barang:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat daftar Barang." />
    );
  }

  const params = await searchParams;
  const initialQuery = params.q ?? "";
  const businessName = await getShellBusinessName();

  return (
    <AppShell businessName={businessName} user={session} activePath="/barang">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <BarangClient
          initialQuery={initialQuery}
          isAdmin={hasAnyPermission(session, [
            "barang:create",
            "barang:edit",
            "barang:delete",
          ])}
        />
      </main>
    </AppShell>
  );
}
