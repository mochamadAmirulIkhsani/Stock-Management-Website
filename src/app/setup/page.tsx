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
      <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 sm:p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-white">
            Pengaturan Awal Aplikasi Stok
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Lengkapi identitas usaha dan buat akun Admin pertama untuk mengaktifkan sistem.
          </p>
        </div>
        <SetupWizardForm />
      </div>
    </main>
  );
}
