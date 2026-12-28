import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { getSession, hasPermission } from "@/lib/auth";
import { listGudangWithCapacity } from "@/lib/gudang";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { GudangClient } from "./gudang-client";

export const dynamic = "force-dynamic";

export default async function GudangPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "gudang:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Daftar Gudang." />
    );
  }

  const db = getDb();
  const [businessName, { items, settings }] = await Promise.all([
    getShellBusinessName(),
    listGudangWithCapacity(db, { archived: "all" }),
  ]);

  const serialized = items.map((item) => ({
    ...item,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  }));

  return (
    <AppShell businessName={businessName} user={session} activePath="/gudang">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <GudangClient
          initialItems={serialized}
          settings={settings}
          canManage={hasPermission(session, "gudang:manage")}
        />
      </main>
    </AppShell>
  );
}
