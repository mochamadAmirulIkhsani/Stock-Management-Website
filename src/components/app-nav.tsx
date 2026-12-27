"use client";

import Link from "next/link";
import { useState } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import type { SessionUser } from "@/lib/auth";

export type NavPath =
  | "/"
  | "/mutasi"
  | "/barang"
  | "/kategori"
  | "/satuan"
  | "/admin/users"
  | "/admin/audit-log"
  | "/admin/settings";

interface AppNavProps {
  businessName: string;
  user: SessionUser;
  activePath: NavPath;
}

const PRIMARY_NAV_ITEMS: Array<{ href: NavPath; label: string }> = [
  { href: "/", label: "Beranda" },
  { href: "/mutasi", label: "Mutasi Stok" },
  { href: "/barang", label: "Barang" },
  { href: "/kategori", label: "Kategori" },
  { href: "/satuan", label: "Satuan" },
];

const ADMIN_NAV_ITEMS: Array<{ href: NavPath; label: string }> = [
  { href: "/admin/users", label: "Pengguna" },
  { href: "/admin/audit-log", label: "Audit Log" },
  { href: "/admin/settings", label: "Pengaturan Toko" },
];

export function AppNav({ businessName, user, activePath }: AppNavProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const allNavItems =
    user.role === "ADMIN"
      ? [...PRIMARY_NAV_ITEMS, ...ADMIN_NAV_ITEMS]
      : PRIMARY_NAV_ITEMS;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4 sm:gap-6">
            <Link
              href="/"
              className="truncate text-base font-semibold text-slate-900"
            >
              {businessName}
            </Link>
            <nav
              className="hidden md:flex md:flex-wrap md:items-center md:gap-1.5"
              aria-label="Navigasi utama"
            >
              {allNavItems.map((item) => {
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

          <div className="hidden items-center gap-3 md:flex">
            <div className="text-sm text-slate-600">
              <span className="font-medium text-slate-900">{user.username}</span>{" "}
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {user.role === "ADMIN" ? "Admin" : "Staf"}
              </span>
            </div>
            <SignOutButton />
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Buka menu navigasi"
            aria-expanded={drawerOpen}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 md:hidden"
          >
            Menu
          </button>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi mobile"
        >
          <div className="flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <span className="truncate text-base font-semibold text-slate-900">
                {businessName}
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Tutup
              </button>
            </div>

            <nav
              className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
              aria-label="Navigasi drawer"
            >
              {allNavItems.map((item) => {
                const active = activePath === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex min-h-[48px] items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between text-sm text-slate-600">
                <span className="font-medium text-slate-900">{user.username}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {user.role === "ADMIN" ? "Admin" : "Staf"}
                </span>
              </div>
              <div className="[&>button]:w-full [&>button]:min-h-[44px]">
                <SignOutButton />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi bawah mobile"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white md:hidden"
      >
        <Link
          href="/"
          className={`flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium ${
            activePath === "/" ? "text-slate-900 font-semibold" : "text-slate-600"
          }`}
        >
          <span>Beranda</span>
        </Link>
        <Link
          href="/mutasi?type=MASUK"
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-semibold text-emerald-700"
        >
          <span>+ Masuk</span>
        </Link>
        <Link
          href="/mutasi?type=KELUAR"
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-semibold text-rose-700"
        >
          <span>- Keluar</span>
        </Link>
        <Link
          href="/barang"
          className={`flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium ${
            activePath === "/barang" ? "text-slate-900 font-semibold" : "text-slate-600"
          }`}
        >
          <span>Barang</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium text-slate-600"
        >
          <span>Lainnya</span>
        </button>
      </nav>
    </>
  );
}
