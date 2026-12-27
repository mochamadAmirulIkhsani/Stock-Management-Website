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
import type { PermissionCode } from "@/lib/rbac";

function userHasAnyPermission(
  user: SessionUser,
  required: readonly PermissionCode[]
): boolean {
  if (user.isSuperAdmin || user.roleSlug === "super_admin") return true;
  return required.some((perm) => user.permissions.includes(perm));
}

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
  requiredPermissions: readonly PermissionCode[];
}

const PRIMARY_NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Beranda", icon: Home, requiredPermissions: ["beranda:view"] },
  {
    href: "/mutasi",
    label: "Mutasi Stok",
    icon: ArrowLeftRight,
    requiredPermissions: ["mutasi_stok:view", "barang_masuk:view", "barang_keluar:view"],
  },
  { href: "/barang", label: "Barang", icon: Package, requiredPermissions: ["barang:view"] },
  {
    href: "/kategori",
    label: "Kategori",
    icon: Tag,
    requiredPermissions: ["barang:view", "kategori:manage"],
  },
  {
    href: "/satuan",
    label: "Satuan",
    icon: Ruler,
    requiredPermissions: ["barang:view", "satuan:manage"],
  },
];

const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin/users", label: "Pengguna", icon: Users, requiredPermissions: ["pengguna:view"] },
  {
    href: "/admin/audit-log",
    label: "Audit Log",
    icon: ClipboardList,
    requiredPermissions: ["log_aktivitas:view"],
  },
  {
    href: "/admin/settings",
    label: "Pengaturan Toko",
    icon: Settings,
    requiredPermissions: ["pengaturan:view"],
  },
];

export function AppNav({ businessName, user, activePath }: AppNavProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const visiblePrimaryItems = PRIMARY_NAV_ITEMS.filter((item) =>
    userHasAnyPermission(user, item.requiredPermissions)
  );
  const visibleAdminItems = ADMIN_NAV_ITEMS.filter((item) =>
    userHasAnyPermission(user, item.requiredPermissions)
  );
  const allNavItems = [...visiblePrimaryItems, ...visibleAdminItems];

  return (
    <>
      {/* Desktop Fixed Left Sidebar (240px) */}
      <aside
        aria-label="Navigasi utama"
        className="hidden md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-60 md:flex-col md:border-r md:border-[#2C2C2E] md:bg-[#1E1E1E]"
      >
        <div className="flex min-h-16 items-center border-b border-[#2C2C2E] px-4 py-3">
          <Link
            href="/"
            className="text-base font-semibold leading-snug text-white transition-colors duration-150 hover:text-[#00E5FF]"
          >
            {businessName}
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Menu sidebar">
          <div className="mb-2 px-2.5 text-xs font-medium text-[#98989D]">
            Operasional
          </div>
          <div className="space-y-1">
            {visiblePrimaryItems.map((item) => {
              const Icon = item.icon;
              const active = activePath === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors duration-150 ${
                    active
                      ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                      : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-[#00E5FF]" : "text-[#98989D]"
                    }`}
                    strokeWidth={1.5}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          {visibleAdminItems.length > 0 && (
            <>
              <div className="mt-6 mb-2 px-2.5 text-xs font-medium text-[#98989D]">
                Administrasi
              </div>
              <div className="space-y-1">
                {visibleAdminItems.map((item) => {
                  const Icon = item.icon;
                  const active = activePath === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors duration-150 ${
                        active
                          ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                          : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-[#00E5FF]" : "text-[#98989D]"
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

        <div className="space-y-3 border-t border-[#2C2C2E] p-4">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate font-medium text-white">
              {user.username}
            </span>
            <span className="font-mono text-xs text-[#00E5FF]">
              {user.roleName}
            </span>
          </div>
          <div className="[&>button]:w-full">
            <SignOutButton />
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#2C2C2E] bg-[#1E1E1E] md:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="truncate text-base font-semibold text-white">
            {businessName}
          </Link>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Buka menu navigasi"
            aria-expanded={drawerOpen}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 text-sm font-medium text-white hover:bg-[#252525]"
          >
            <Menu className="h-4 w-4 text-[#00E5FF]" strokeWidth={1.5} />
            <span>Menu</span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi mobile"
        >
          <div className="flex h-full w-72 max-w-[85vw] flex-col border-l border-[#2C2C2E] bg-[#1E1E1E]">
            <div className="flex items-center justify-between border-b border-[#2C2C2E] px-4 py-3">
              <span className="truncate text-base font-semibold text-white">
                {businessName}
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 text-sm font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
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
                        ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                        : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? "text-[#00E5FF]" : "text-[#98989D]"
                      }`}
                      strokeWidth={1.5}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="space-y-3 border-t border-[#2C2C2E] p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-white">{user.username}</span>
                <span className="font-mono text-xs text-[#00E5FF]">
                  {user.roleName}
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
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#2C2C2E] bg-[#1E1E1E] md:hidden"
      >
        <Link
          href="/"
          className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium ${
            activePath === "/" ? "text-[#00E5FF]" : "text-[#98989D]"
          }`}
        >
          <Home className="h-4 w-4" strokeWidth={1.5} />
          <span>Beranda</span>
        </Link>
        <Link
          href="/mutasi?type=MASUK"
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium text-[#32D74B]"
        >
          <span>+ Masuk</span>
        </Link>
        <Link
          href="/mutasi?type=KELUAR"
          className="flex min-h-[56px] flex-col items-center justify-center px-1 text-xs font-medium text-[#FF453A]"
        >
          <span>- Keluar</span>
        </Link>
        <Link
          href="/barang"
          className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium ${
            activePath === "/barang" ? "text-[#00E5FF]" : "text-[#98989D]"
          }`}
        >
          <Package className="h-4 w-4" strokeWidth={1.5} />
          <span>Barang</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs font-medium text-[#98989D]"
        >
          <Menu className="h-4 w-4" strokeWidth={1.5} />
          <span>Lainnya</span>
        </button>
      </nav>
    </>
  );
}
