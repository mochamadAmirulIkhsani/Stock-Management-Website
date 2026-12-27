import { ShieldAlert } from "lucide-react";
import Link from "next/link";

interface ForbiddenViewProps {
  message?: string;
}

export function ForbiddenView({
  message = "Anda tidak memiliki hak akses untuk membuka halaman ini.",
}: ForbiddenViewProps) {
  return (
    <main
      data-testid="forbidden-page"
      className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center bg-[#121212] px-4 py-12 text-center"
    >
      <div className="w-full rounded-2xl border border-[#FF453A]/30 bg-[#1E1E1E] p-8 shadow-xl">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#3A1C1C] text-[#FF453A]">
          <ShieldAlert className="h-6 w-6" strokeWidth={1.6} />
        </div>
        <p className="mt-4 font-mono text-xs font-semibold tracking-wider text-[#FF453A]">
          HTTP 403
        </p>
        <h1 className="mt-1 text-xl font-semibold text-white">Akses Ditolak</h1>
        <p className="mt-2 text-sm text-[#98989D]">{message}</p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF]"
        >
          Kembali ke Beranda
        </Link>
      </div>
    </main>
  );
}
