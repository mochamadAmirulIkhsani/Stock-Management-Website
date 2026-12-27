import { ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";

interface PeranHeaderProps {
  activeTab: "list" | "create" | "matrix";
  canManage: boolean;
}

export function PeranHeader({ activeTab, canManage }: PeranHeaderProps) {
  const tabs = [
    { id: "list" as const, href: "/peran", label: "Daftar Peran", show: true },
    {
      id: "create" as const,
      href: "/peran/buat",
      label: "Buat Peran Baru",
      show: canManage,
    },
    {
      id: "matrix" as const,
      href: "/peran/hak-akses",
      label: "Matriks Hak Akses",
      show: true,
    },
  ].filter((t) => t.show);

  return (
    <header className="mb-6 border-b border-[#2C2C2E] pb-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] text-[#00E5FF]">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">
              Peran &amp; Hak Akses
            </h1>
            <p className="mt-1 text-sm text-[#98989D]">
              Kelola peran pengguna dan hak akses granular di seluruh modul aplikasi.
            </p>
          </div>
        </div>
        <Link
          href="/"
          className="inline-flex h-9 items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 text-sm font-medium text-[#98989D] transition-colors hover:bg-[#252525] hover:text-white"
        >
          Kembali ke Beranda
        </Link>
      </div>

      <nav
        aria-label="Navigasi Peran dan Hak Akses"
        className="mt-5 flex flex-wrap gap-2"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium transition-colors ${
                active
                  ? "border border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]"
                  : "border border-[#2C2C2E] bg-[#1E1E1E] text-[#98989D] hover:bg-[#252525] hover:text-white"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

export function PeranForbiddenView({
  message = "Anda tidak memiliki hak akses untuk membuka halaman Peran & Hak Akses.",
}: {
  message?: string;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <div className="w-full rounded-xl border border-[#FF453A]/30 bg-[#1E1E1E] p-8 shadow-lg">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FF453A]/10 text-[#FF453A]">
          <ShieldAlert className="h-6 w-6" strokeWidth={1.75} />
        </div>
        <h1 className="text-xl font-semibold text-white">Akses Ditolak</h1>
        <p className="mt-2 text-sm text-[#98989D]">{message}</p>
        <Link
          href="/"
          className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-[#00E5FF] px-4 text-sm font-semibold text-[#121212] transition-opacity hover:opacity-90"
        >
          Kembali ke Beranda
        </Link>
      </div>
    </main>
  );
}
