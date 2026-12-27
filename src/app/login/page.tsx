import { isNotNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (session) {
    redirect("/");
  }

  const db = getDb();
  const [settings] = await db
    .select()
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
        <div className="mb-6 text-center">
          {settings?.logoPath && (
            <img
              src={settings.logoPath}
              alt={settings.businessName}
              className="mx-auto mb-3 h-14 w-14 rounded-lg border border-slate-100 object-contain"
            />
          )}
          <h1 className="text-2xl font-semibold text-slate-900">
            Masuk ke Aplikasi Stok
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {settings?.businessName ?? "Aplikasi Manajemen Stok"}
          </p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
