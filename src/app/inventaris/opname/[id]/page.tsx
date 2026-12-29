import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { getStokOpnameDetail } from "@/lib/stok-opname";
import { OpnameDetailClient } from "./opname-detail-client";

export const dynamic = "force-dynamic";

export default async function InventarisOpnameDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "stok_opname:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Stok Opname." />
    );
  }

  const { id: rawId } = await params;
  const id = parsePositiveIntId(rawId);
  if (!id) {
    notFound();
  }

  const [businessName, detail] = await Promise.all([
    getShellBusinessName(),
    getStokOpnameDetail(id),
  ]);

  if (!detail) {
    notFound();
  }

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/opname"
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <OpnameDetailClient
          initialDetail={detail}
          canCreate={hasPermission(session, "stok_opname:create")}
          canFinalize={hasPermission(session, "stok_opname:finalize")}
          canVoid={hasPermission(session, "mutasi_stok:void")}
        />
      </main>
    </AppShell>
  );
}
