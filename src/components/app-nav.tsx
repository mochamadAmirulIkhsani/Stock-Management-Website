import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import type { SessionUser } from "@/lib/auth";

interface AppNavProps {
  businessName: string;
  user: SessionUser;
  activePath: "/" | "/mutasi" | "/barang" | "/kategori" | "/satuan";
}

const NAV_ITEMS: Array<{
  href: "/" | "/mutasi" | "/barang" | "/kategori" | "/satuan";
  label: string;
}> = [
  { href: "/", label: "Beranda" },
  { href: "/mutasi", label: "Mutasi Stok" },
  { href: "/barang", label: "Barang" },
  { href: "/kategori", label: "Kategori" },
  { href: "/satuan", label: "Satuan" },
];

export function AppNav({ businessName, user, activePath }: AppNavProps) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <Link href="/" className="text-base font-semibold text-slate-900">
            {businessName}
          </Link>
          <nav className="flex flex-wrap items-center gap-1.5" aria-label="Navigasi utama">
            {NAV_ITEMS.map((item) => {
              const active = activePath === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-sm text-slate-600">
            <span className="font-medium text-slate-900">{user.username}</span>{" "}
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {user.role === "ADMIN" ? "Admin" : "Staf"}
            </span>
          </div>
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
