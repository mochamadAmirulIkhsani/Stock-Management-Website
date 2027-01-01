import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BerandaClient } from "@/components/beranda-client";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { getDashboardData } from "@/lib/dashboard";
import { isSetupComplete } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const db = getDb();
  const [[settings], dashboard] = await Promise.all([
    db
      .select()
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1),
    getDashboardData(db, { user: session }),
  ]);

  const businessName = settings?.businessName ?? "Aplikasi Manajemen Stok";

  return (
    <AppShell businessName={businessName} user={session} activePath="/">
      <BerandaClient
        initialData={dashboard}
        businessName={businessName}
        logoPath={settings?.logoPath ?? null}
        addressContact={settings?.addressContact ?? null}
      />
    </AppShell>
  );
}
