import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { getSession, hasPermission } from "@/lib/auth";
import { parsePositiveIntId } from "@/lib/master-data";
import { getReturPembelianById } from "@/lib/retur-pembelian";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { ReturDetailClient } from "./retur-detail-client";

export const dynamic = "force-dynamic";

export default async function ReturPembelianDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "retur_pembelian:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Retur Pembelian." />
    );
  }

  const { id: rawId } = await props.params;
  const id = parsePositiveIntId(rawId);
  if (!id) {
    notFound();
  }

  const db = getDb();
  const [businessName, detail] = await Promise.all([
    getShellBusinessName(),
    getReturPembelianById(id, db),
  ]);

  if (!detail) {
    notFound();
  }

  const canManageDraft = hasPermission(session, "retur_pembelian:create");
  const canVoid = hasPermission(session, "mutasi_stok:void");

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/pembelian/retur/${id}`}
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <ReturDetailClient
          initialDetail={detail}
          canManageDraft={canManageDraft}
          canVoid={canVoid}
        />
      </main>
    </AppShell>
  );
}
