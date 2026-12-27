"use client";

import {
  ArrowLeftRight,
  ClipboardList,
  Home,
  Menu,
  Package,
  Ruler,
  Settings,
  Tag,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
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

interface NavItem {
  href: NavPath;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}

const PRIMARY_NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Beranda", icon: Home },
  { href: "/mutasi", label: "Mutasi Stok", icon: ArrowLeftRight },
  { href: "/barang", label: "Barang", icon: Package },
  { href: "/kategori", label: "Kategori", icon: Tag },
  { href: "/satuan", label: "Satuan", icon: Ruler },
];

const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin/users", label: "Pengguna", icon: Users },
  { href: "/admin/audit-log", label: "Audit Log", icon: ClipboardList },
  { href: "/admin/settings", label: "Pengaturan Toko", icon: Settings },
];

export function AppNav({ businessName, user, activePath }: AppNavProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const allNavItems =
    user.role === "ADMIN"
      ? [...PRIMARY_NAV_ITEMS, ...ADMIN_NAV_ITEMS]
      : PRIMARY_NAV_ITEMS;

  return (
    <>
      {/* Desktop Fixed Left Sidebar (240px) */}
      <aside
        aria-label="Navigasi utama"
        className="hidden md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-60 md:flex-col md:border-r md:border-[#1f1b16]/10 md:bg-[#f2eee6]"
      >
        <div className="flex min-h-16 items-center border-b border-[#1f1b16]/10 px-4 py-3">
          <Link
            href="/"
            className="text-base font-medium leading-snug text-[#1f1b16] transition-colors duration-150 hover:text-[#166534]"
          >
            {businessName}
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Menu sidebar">
          <div className="mb-2 px-2.5 text-xs font-medium text-[#7b7266]">
            Operasional
          </div>
          <div className="space-y-1">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activePath === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors duration-150 ease-out ${
                    active
                      ? "bg-[#efe9df] text-[#1f1b16] shadow-[inset_0_0_0_1px_rgba(31,27,22,0.09)]"
                      : "text-[#5e554a] hover:bg-[#efe9df]/60 hover:text-[#1f1b16]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-[#166534]" : "text-[#7b7266]"
                    }`}
                    strokeWidth={1.5}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          {user.role === "ADMIN" && (
            <>
              <div className="mt-6 mb-2 px-2.5 text-xs font-medium text-[#7b7266]">
                Administrasi
              </div>
              <div className="space-y-1">
                {ADMIN_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activePath === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors duration-150 ease-out ${
                        active
                          ? "bg-[#efe9df] text-[#1f1b16] shadow-[inset_0_0_0_1px_rgba(31,27,22,0.09)]"
                          : "text-[#5e554a] hover:bg-[#efe9df]/60 hover:text-[#1f1b16]"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-[#166534]" : "text-[#7b7266]"
                        }`}
                        strokeWidth={1.5}
                      />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </>
          )}
        </nav>

        <div className="border-t border-[#1f1b16]/10 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate font-medium text-[#1f1b16]">
              {user.username}
            </span>
            <span className="font-mono text-xs text-[#7b7266]">
              {user.role === "ADMIN" ? "Admin" : "Staf"}
            </span>
          </div>
          <div className="[&>button]:w-full">
            <SignOutButton />
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#1f1b16]/10 bg-[#f2eee6] md:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link
            href="/"
            className="truncate text-base font-medium text-[#1f1b16]"
          >
            {businessName}
          </Link>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Buka menu navigasi"
            aria-expanded={drawerOpen}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#1f1b16]/12 bg-[#fdfbf7] px-3 text-sm font-medium text-[#1f1b16] transition-colors duration-150 hover:bg-[#efe9df]"
          >
            <Menu className="h-4 w-4 text-[#5e554a]" strokeWidth={1.5} />
            <span>Menu</span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#1f1b16]/40 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi mobile"
        >
          <div className="flex h-full w-72 max-w-[85vw] flex-col border-l border-[#1f1b16]/10 bg-[#f2eee6]">
            <div className="flex items-center justify-between border-b border-[#1f1b16]/10 px-4 py-3">
              <span className="truncate text-base font-medium text-[#1f1b16]">
                {businessName}
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#1f1b16]/12 bg-[#fdfbf7] px-3 text-sm font-medium text-[#5e554a] hover:bg-[#efe9df]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
                <span>Tutup</span>
              </button>
            </div>

            <nav
              className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
              aria-label="Navigasi drawer"
            >
              {allNavItems.map((item) => {
                const Icon = item.icon;
                const active = activePath === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                      active
                        ? "bg-[#efe9df] text-[#1f1b16] shadow-[inset_0_0_0_1px_rgba(31,27,22,0.09)]"
                        : "text-[#5e554a] hover:bg-[#efe9df]/60 hover:text-[#1f1b16]"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? "text-[#166534]" : "text-[#7b7266]"
                      }`}
                      strokeWidth={1.5}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-[#1f1b16]/10 p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-[#1f1b16]">{user.username}</span>
                <span className="font-mono text-xs text-[#7b7266]">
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
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#1f1b16]/10 bg-[#f2eee6] md:hidden"
      >
        <Link
          href="/"
          className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium ${
            activePath === "/" ? "text-[#1f1b16]" : "text-[#5e554a]"
          }`}
        >
          <Home className="h-4 w-4" strokeWidth={1.5} />
          <span>Beranda</span>
        </Link>
        <Link
          href="/mutasi?type=MASUK"
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium text-[#166534]"
        >
          <span>+ Masuk</span>
        </Link>
        <Link
          href="/mutasi?type=KELUAR"
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium text-[#b91c1c]"
        >
          <span>- Keluar</span>
        </Link>
        <Link
          href="/barang"
          className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium ${
            activePath === "/barang" ? "text-[#1f1b16]" : "text-[#5e554a]"
          }`}
        >
          <Package className="h-4 w-4" strokeWidth={1.5} />
          <span>Barang</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-[#5e554a]"
        >
          <Menu className="h-4 w-4" strokeWidth={1.5} />
          <span>Lainnya</span>
        </button>
      </nav>
    </>
  );
}
