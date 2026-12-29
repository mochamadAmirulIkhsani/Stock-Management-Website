import { asc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { pemasok } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { KinerjaPemasokClient } from "./kinerja-pemasok-client";

export const dynamic = "force-dynamic";

export default async function KinerjaPemasokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "kinerja_pemasok:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Kinerja Pemasok." />
    );
  }

  const db = getDb();
  const [businessName, suppliers] = await Promise.all([
    getShellBusinessName(),
    db
      .select({
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        namaPemasok: pemasok.namaPemasok,
        isArchived: pemasok.isArchived,
      })
      .from(pemasok)
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/pemasok/kinerja"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <KinerjaPemasokClient suppliers={suppliers} />
      </main>
    </AppShell>
  );
}
