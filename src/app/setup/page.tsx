import { notFound } from "next/navigation";
import { isSetupComplete } from "@/lib/setup";
import { SetupWizardForm } from "./setup-wizard-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (await isSetupComplete()) {
    notFound();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-12">
      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-slate-900">
            Pengaturan Awal Aplikasi Stok
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Lengkapi identitas usaha dan buat akun Admin pertama untuk mengaktifkan sistem.
          </p>
        </div>
        <SetupWizardForm />
      </div>
    </main>
  );
}
