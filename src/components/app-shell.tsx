"use client";

import {
  BarChart3,
  Bell,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Home,
  LogOut,
  Menu,
  Package,
  PackageMinus,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  User,
  UserCog,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import type { SessionUser } from "@/lib/auth";
import { TopbarUtilities } from "@/components/topbar-utilities";
import {
  findActiveNavigationMatch,
  getVisibleMobileBottomBarItems,
  getVisibleNavigation,
  resolveBreadcrumbs,
  type BreadcrumbSegment,
  type NavIconKey,
  type NavSectionId,
  type VisibleNavMenu,
} from "@/lib/navigation";

export const SIDEBAR_COLLAPSED_STORAGE_KEY = "stock_app_sidebar_collapsed";

const ICON_MAP: Record<
  NavIconKey,
  ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  home: Home,
  package: Package,
  boxes: Boxes,
  "package-plus": PackagePlus,
  "package-minus": PackageMinus,
  "shopping-cart": ShoppingCart,
  truck: Truck,
  users: Users,
  warehouse: Warehouse,
  "check-circle": CheckCircle2,
  "bar-chart": BarChart3,
  bell: Bell,
  "user-cog": UserCog,
  "shield-check": ShieldCheck,
  "scroll-text": ScrollText,
  settings: Settings,
};

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function BreadcrumbsList({
  segments,
  wrap = false,
}: {
  segments: BreadcrumbSegment[];
  wrap?: boolean;
}) {
  if (segments.length === 0) {
    return null;
  }

  return (
    <nav
      aria-label="Breadcrumb"
      className={`flex min-w-0 items-center gap-1.5 text-xs sm:text-sm ${
        wrap ? "flex-wrap" : "overflow-hidden"
      }`}
    >
      {segments.map((seg, idx) => {
        const isLast = idx === segments.length - 1;
        return (
          <span
            key={`${seg.label}-${idx}`}
            className="flex min-w-0 items-center gap-1.5"
          >
            {idx > 0 && (
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-[#98989D]/60"
                strokeWidth={1.5}
              />
            )}
            {seg.href && !isLast ? (
              <Link
                href={seg.href}
                className={`${
                  wrap ? "" : "truncate"
                } text-[#98989D] transition-colors hover:text-[#00E5FF]`}
              >
                {seg.label}
              </Link>
            ) : (
              <span
                className={`${wrap ? "" : "truncate"} ${
                  isLast ? "font-medium text-white" : "text-[#98989D]"
                }`}
              >
                {seg.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

export interface AppShellProps {
  businessName: string;
  user: SessionUser;
  activePath?: string;
  entityLabel?: string | null;
  topbarRightSlot?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  businessName,
  user,
  activePath,
  entityLabel,
  topbarRightSlot,
  children,
}: AppShellProps) {
  const router = useRouter();
  const routePathname = usePathname();
  const currentPath = activePath ?? routePathname ?? "/";

  const visibleSections = useMemo(() => getVisibleNavigation(user), [user]);
  const mobileBottomItems = useMemo(
    () => getVisibleMobileBottomBarItems(user),
    [user]
  );
  const activeMatch = useMemo(
    () => findActiveNavigationMatch(currentPath, visibleSections),
    [currentPath, visibleSections]
  );
  const breadcrumbs = useMemo(
    () => resolveBreadcrumbs(currentPath, entityLabel),
    [currentPath, entityLabel]
  );

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [expandedMenuId, setExpandedMenuId] = useState<string | null>(
    activeMatch.menuId
  );
  const [flyoutState, setFlyoutState] = useState<{
    menu: VisibleNavMenu;
    top: number;
  } | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileActiveSection, setMobileActiveSection] = useState<NavSectionId>(
    activeMatch.sectionId ?? visibleSections[0]?.id ?? "menu-utama"
  );
  const [signingOut, setSigningOut] = useState(false);

  // Hydrate sidebar collapsed state from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (saved === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage access errors in restricted browsers
    }
  }, []);

  // Sync single-accordion expanded group & mobile section tab when route changes
  useEffect(() => {
    if (activeMatch.menuId) {
      setExpandedMenuId(activeMatch.menuId);
    }
    if (activeMatch.sectionId) {
      setMobileActiveSection(activeMatch.sectionId);
    } else if (
      visibleSections.length > 0 &&
      !visibleSections.some((s) => s.id === mobileActiveSection)
    ) {
      setMobileActiveSection(visibleSections[0].id);
    }
  }, [activeMatch.menuId, activeMatch.sectionId, visibleSections, mobileActiveSection]);

  function updateSidebarCollapsed(next: boolean) {
    setSidebarCollapsed(next);
    setFlyoutState(null);
    try {
      window.localStorage.setItem(
        SIDEBAR_COLLAPSED_STORAGE_KEY,
        next ? "1" : "0"
      );
    } catch {
      // Ignore storage write errors
    }
  }

  function toggleAccordionMenu(menuId: string) {
    setExpandedMenuId((prev) => (prev === menuId ? null : menuId));
  }

  function openFlyoutFor(menu: VisibleNavMenu, el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    const maxTop =
      typeof window !== "undefined"
        ? Math.max(64, window.innerHeight - 280)
        : 400;
    setFlyoutState({ menu, top: Math.min(rect.top, maxTop) });
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const displayName = user.namaLengkap?.trim() || user.username;
  const userInitials = getInitials(displayName);
  const brandInitials = getInitials(businessName);

  const activeMobileSectionObj =
    visibleSections.find((s) => s.id === mobileActiveSection) ??
    visibleSections[0] ??
    null;

  return (
    <div
      data-testid="app-shell"
      className="min-h-screen bg-[#121212] text-white"
      onClick={() => {
        if (profileMenuOpen) setProfileMenuOpen(false);
      }}
    >
      {/* DESKTOP FIXED LEFT SIDEBAR (256px expanded <-> 68px collapsed icon rail) */}
      <aside
        data-testid="desktop-sidebar"
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        aria-label="Navigasi utama"
        className={`hidden md:fixed md:inset-y-0 md:left-0 md:z-40 md:flex md:flex-col md:border-r md:border-[#2C2C2E] md:bg-[#1E1E1E] md:transition-[width] md:duration-200 ${
          sidebarCollapsed ? "md:w-[68px]" : "md:w-64"
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#2C2C2E] px-3">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#00E5FF] font-mono text-xs font-bold text-[#121212]">
              {brandInitials}
            </span>
            {!sidebarCollapsed && (
              <span className="truncate text-sm font-semibold text-white">
                {businessName}
              </span>
            )}
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              data-testid="sidebar-collapse-btn"
              onClick={() => updateSidebarCollapsed(true)}
              aria-label="Ciutkan sidebar"
              title="Ciutkan sidebar"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#98989D] transition-colors hover:bg-[#252525] hover:text-white"
            >
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.6} />
            </button>
          )}
        </div>

        {/* Scrollable RBAC & Progressive Disclosure 2-Level Menu Tree */}
        <nav
          className="flex-1 overflow-y-auto px-2.5 py-3"
          aria-label="Menu sidebar"
        >
          {visibleSections.map((section, secIdx) => (
            <div
              key={section.id}
              data-testid={`sidebar-section-${section.id}`}
              className={secIdx > 0 ? "mt-4" : ""}
            >
              {sidebarCollapsed ? (
                secIdx > 0 && (
                  <div
                    className="mx-2 my-2.5 border-t border-[#2C2C2E]"
                    title={section.label}
                  />
                )
              ) : (
                <div className="mb-1.5 flex items-center justify-between px-2.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-[#98989D]">
                  <span>{section.label}</span>
                  <span className="font-mono text-[10px] text-[#98989D]/70">
                    {section.menus.length}
                  </span>
                </div>
              )}

              <div className="space-y-0.5">
                {section.menus.map((menu) => {
                  const Icon = ICON_MAP[menu.icon];
                  const isDirect = menu.submenus.length === 0;
                  const isMenuActive = activeMatch.menuId === menu.id;
                  const isExpanded = expandedMenuId === menu.id;

                  if (sidebarCollapsed) {
                    if (isDirect && menu.href) {
                      return (
                        <div key={menu.id} className="flex justify-center">
                          <Link
                            href={menu.href}
                            data-testid={`collapsed-menu-${menu.id}`}
                            title={menu.label}
                            aria-label={menu.label}
                            onMouseEnter={() => setFlyoutState(null)}
                            className={`relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
                              isMenuActive
                                ? "bg-[#252525] text-[#00E5FF] shadow-[inset_2px_0_0_#00E5FF]"
                                : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                            }`}
                          >
                            <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                          </Link>
                        </div>
                      );
                    }

                    return (
                      <div key={menu.id} className="flex justify-center">
                        <button
                          type="button"
                          data-testid={`collapsed-menu-${menu.id}`}
                          title={menu.label}
                          aria-label={menu.label}
                          aria-expanded={flyoutState?.menu.id === menu.id}
                          onMouseEnter={(e) => openFlyoutFor(menu, e.currentTarget)}
                          onClick={(e) => openFlyoutFor(menu, e.currentTarget)}
                          className={`relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
                            isMenuActive || flyoutState?.menu.id === menu.id
                              ? "bg-[#252525] text-[#00E5FF] shadow-[inset_2px_0_0_#00E5FF]"
                              : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                          }`}
                        >
                          <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div key={menu.id}>
                      {isDirect && menu.href ? (
                        <Link
                          href={menu.href}
                          data-testid={`sidebar-menu-${menu.id}`}
                          className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-medium transition-colors ${
                            isMenuActive
                              ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                              : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isMenuActive ? "text-[#00E5FF]" : "text-[#98989D]"
                            }`}
                            strokeWidth={1.6}
                          />
                          <span className="truncate">{menu.label}</span>
                        </Link>
                      ) : (
                        <>
                          <button
                            type="button"
                            data-testid={`sidebar-menu-${menu.id}`}
                            aria-expanded={isExpanded}
                            onClick={() => toggleAccordionMenu(menu.id)}
                            className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs font-medium transition-colors ${
                              isMenuActive
                                ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                                : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  isMenuActive
                                    ? "text-[#00E5FF]"
                                    : "text-[#98989D]"
                                }`}
                                strokeWidth={1.6}
                              />
                              <span className="truncate">{menu.label}</span>
                            </span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 shrink-0 text-[#98989D] transition-transform duration-150 ${
                                isExpanded ? "rotate-180 text-white" : ""
                              }`}
                              strokeWidth={1.6}
                            />
                          </button>

                          {isExpanded && (
                            <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[#2C2C2E] py-0.5 pl-3">
                              {menu.submenus.map((sub) => {
                                const subActive =
                                  activeMatch.submenuId === sub.id;
                                return (
                                  <Link
                                    key={sub.id}
                                    href={sub.href}
                                    data-testid={`sidebar-sub-${sub.id}`}
                                    className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                                      subActive
                                        ? "bg-[#00E5FF]/15 font-medium text-[#00E5FF]"
                                        : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                                    }`}
                                  >
                                    <span
                                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        subActive
                                          ? "bg-[#00E5FF]"
                                          : "bg-[#2C2C2E]"
                                      }`}
                                    />
                                    <span className="truncate">{sub.label}</span>
                                  </Link>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Compact Sidebar Footer: User Card + Logout Icon */}
        <div className="shrink-0 border-t border-[#2C2C2E] p-2.5">
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <Link
                href="/akun/profil"
                title={`${displayName} (${user.roleName}) — Profil Saya`}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#00E5FF]/15 font-mono text-xs font-bold text-[#00E5FF] hover:bg-[#00E5FF]/25"
              >
                {userInitials}
              </Link>
              <button
                type="button"
                data-testid="sidebar-logout-btn"
                title="Keluar"
                aria-label="Keluar"
                disabled={signingOut}
                onClick={handleSignOut}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#98989D] transition-colors hover:bg-[#3A1C1C] hover:text-[#FF453A] disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.6} />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#121212] px-2.5 py-2">
              <Link
                href="/akun/profil"
                className="flex min-w-0 items-center gap-2.5 text-left"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#00E5FF]/15 font-mono text-xs font-bold text-[#00E5FF]">
                  {userInitials}
                </span>
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-xs font-medium text-white">
                    {displayName}
                  </span>
                  <span className="block truncate font-mono text-[10px] text-[#00E5FF]">
                    {user.roleName}
                  </span>
                </span>
              </Link>
              <button
                type="button"
                data-testid="sidebar-logout-btn"
                title="Keluar"
                aria-label="Keluar"
                disabled={signingOut}
                onClick={handleSignOut}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#98989D] transition-colors hover:bg-[#3A1C1C] hover:text-[#FF453A] disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.6} />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* FIXED-POSITIONED COLLAPSED SUBMENU FLYOUT */}
      {sidebarCollapsed && flyoutState && (
        <div
          data-testid="collapsed-flyout"
          style={{ top: `${flyoutState.top}px` }}
          onMouseLeave={() => setFlyoutState(null)}
          className="fixed left-[74px] z-50 hidden w-60 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-2 shadow-2xl md:block"
        >
          <div className="flex items-center justify-between border-b border-[#2C2C2E] px-2.5 pb-2 pt-1">
            <span className="text-xs font-semibold text-white">
              {flyoutState.menu.label}
            </span>
            <button
              type="button"
              onClick={() => setFlyoutState(null)}
              aria-label="Tutup flyout"
              className="rounded p-0.5 text-[#98989D] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-1.5 space-y-0.5">
            {flyoutState.menu.submenus.map((sub) => {
              const subActive = activeMatch.submenuId === sub.id;
              return (
                <Link
                  key={sub.id}
                  href={sub.href}
                  data-testid={`flyout-sub-${sub.id}`}
                  onClick={() => setFlyoutState(null)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    subActive
                      ? "bg-[#00E5FF]/15 font-medium text-[#00E5FF]"
                      : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                  }`}
                >
                  <span className="truncate">{sub.label}</span>
                  {subActive && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00E5FF]" />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* MAIN COLUMN */}
      <div
        className={`min-h-screen transition-[padding] duration-200 ${
          sidebarCollapsed ? "md:pl-[68px]" : "md:pl-64"
        }`}
      >
        {/* 1-ROW 56px TOPBAR (Desktop + Mobile Header) */}
        <header
          data-testid="desktop-topbar"
          onClick={(e) => e.stopPropagation()}
          className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#2C2C2E] bg-[#1E1E1E]/95 px-4 backdrop-blur md:px-6"
        >
          {/* Left: Expand toggle (desktop collapsed) + Mobile menu button + Desktop Breadcrumbs */}
          <div className="flex min-w-0 items-center gap-2.5">
            {sidebarCollapsed && (
              <button
                type="button"
                data-testid="sidebar-expand-btn"
                onClick={() => updateSidebarCollapsed(false)}
                aria-label="Perluas sidebar"
                title="Perluas sidebar"
                className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#121212] text-[#00E5FF] transition-colors hover:bg-[#252525] md:inline-flex"
              >
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.6} />
              </button>
            )}

            <button
              type="button"
              data-testid="mobile-header-drawer-btn"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              aria-expanded={mobileDrawerOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#121212] text-[#00E5FF] md:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.6} />
            </button>

            <Link
              href="/"
              className="truncate text-sm font-semibold text-white md:hidden"
            >
              {businessName}
            </Link>

            <div
              data-testid="desktop-breadcrumbs"
              className="hidden min-w-0 md:block"
            >
              <BreadcrumbsList segments={breadcrumbs} />
            </div>
          </div>

          {/* Right: Global Search, Quick Create, Help & Support + Extensible Slot + Profile Dropdown */}
          <div className="flex shrink-0 items-center gap-2">
            <TopbarUtilities user={user} />
            {topbarRightSlot}

            <div className="relative">
              <button
                type="button"
                data-testid="profile-menu-trigger"
                aria-expanded={profileMenuOpen}
                aria-label="Menu profil pengguna"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 text-xs transition-colors hover:border-[#00E5FF]/50 hover:bg-[#252525]"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#00E5FF]/15 font-mono text-[11px] font-bold text-[#00E5FF]">
                  {userInitials}
                </span>
                <span className="hidden max-w-[140px] truncate font-medium text-white sm:inline">
                  {displayName}
                </span>
                <ChevronDown
                  className="hidden h-3.5 w-3.5 text-[#98989D] sm:inline"
                  strokeWidth={1.6}
                />
              </button>

              {profileMenuOpen && (
                <div
                  data-testid="profile-menu"
                  className="absolute right-0 top-11 z-50 w-60 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-2 shadow-2xl"
                >
                  <div className="border-b border-[#2C2C2E] px-2.5 pb-2.5 pt-1">
                    <div className="truncate text-xs font-semibold text-white">
                      {displayName}
                    </div>
                    <div className="truncate text-[11px] text-[#98989D]">
                      {user.username} · {user.email}
                    </div>
                    <div className="mt-1 inline-flex rounded bg-[#00E5FF]/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#00E5FF]">
                      {user.roleName}
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-0.5">
                    <Link
                      href="/akun/profil"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#98989D] transition-colors hover:bg-[#252525] hover:text-white"
                    >
                      <User className="h-3.5 w-3.5" strokeWidth={1.6} />
                      <span>Profil Saya</span>
                    </Link>
                    <Link
                      href="/akun/pengaturan"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[#98989D] transition-colors hover:bg-[#252525] hover:text-white"
                    >
                      <Settings className="h-3.5 w-3.5" strokeWidth={1.6} />
                      <span>Pengaturan Akun</span>
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void handleSignOut();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#FF453A] transition-colors hover:bg-[#3A1C1C] disabled:opacity-50"
                    >
                      <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* DEDICATED MOBILE BREADCRUMB SUB-BAR (Hidden on / and >= md; full-width, no truncation) */}
        {breadcrumbs.length > 0 && (
          <div
            data-testid="mobile-breadcrumb-bar"
            className="border-b border-[#2C2C2E] bg-[#18181A] px-4 py-2 md:hidden"
          >
            <BreadcrumbsList segments={breadcrumbs} wrap />
          </div>
        )}

        {/* PAGE CONTENT */}
        <div className="pb-20 md:pb-8">{children}</div>
      </div>

      {/* MOBILE 5-SLOT RBAC BOTTOM BAR (< md) */}
      <nav
        data-testid="mobile-bottom-bar"
        aria-label="Navigasi bawah mobile"
        className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-[#2C2C2E] bg-[#1E1E1E] md:hidden"
      >
        {mobileBottomItems.map((item) => {
          const isActive =
            item.id === "beranda"
              ? currentPath === "/"
              : item.id === "barang"
                ? currentPath === "/barang" ||
                  currentPath.startsWith("/barang/")
                : false;

          return (
            <Link
              key={item.id}
              href={item.href}
              data-testid={`mobile-bottom-${item.id}`}
              className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium ${
                item.tone === "positive"
                  ? "text-[#32D74B]"
                  : item.tone === "negative"
                    ? "text-[#FF453A]"
                    : isActive
                      ? "text-[#00E5FF]"
                      : "text-[#98989D]"
              }`}
            >
              {item.id === "beranda" && (
                <Home className="h-4 w-4" strokeWidth={1.5} />
              )}
              {item.id === "barang" && (
                <Package className="h-4 w-4" strokeWidth={1.5} />
              )}
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          data-testid="mobile-drawer-open-btn"
          onClick={() => setMobileDrawerOpen(true)}
          className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-[#98989D] hover:text-white"
        >
          <Menu className="h-4 w-4" strokeWidth={1.5} />
          <span>Lainnya</span>
        </button>
      </nav>

      {/* SECTION-TABBED MOBILE DRAWER (Utama | Manajemen | Sistem, auto-hiding empty sections) */}
      {mobileDrawerOpen && (
        <div
          data-testid="mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi mobile"
          onClick={() => setMobileDrawerOpen(false)}
          className="fixed inset-0 z-50 flex justify-end bg-black/75 md:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-[86vw] max-w-[320px] flex-col border-l border-[#2C2C2E] bg-[#1E1E1E]"
          >
            {/* Drawer Header */}
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#2C2C2E] px-4">
              <span className="truncate text-sm font-semibold text-white">
                {businessName}
              </span>
              <button
                type="button"
                data-testid="mobile-drawer-close-btn"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#121212] text-[#98989D] hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.6} />
              </button>
            </div>

            {/* Section Tabs (auto-hides empty sections) */}
            {visibleSections.length > 1 && (
              <div
                role="tablist"
                aria-label="Seksi navigasi"
                className="grid shrink-0 gap-1 border-b border-[#2C2C2E] bg-[#121212] p-2"
                style={{
                  gridTemplateColumns: `repeat(${visibleSections.length}, minmax(0, 1fr))`,
                }}
              >
                {visibleSections.map((section) => {
                  const active = section.id === activeMobileSectionObj?.id;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`mobile-drawer-tab-${section.id}`}
                      onClick={() => setMobileActiveSection(section.id)}
                      className={`min-h-[36px] rounded-lg px-2 py-1.5 text-center text-xs font-medium transition-colors ${
                        active
                          ? "bg-[#252525] text-[#00E5FF]"
                          : "text-[#98989D] hover:text-white"
                      }`}
                    >
                      {section.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Active Section Menu List */}
            <nav
              aria-label="Navigasi drawer"
              className="flex-1 overflow-y-auto px-3 py-3"
            >
              {activeMobileSectionObj && (
                <div className="space-y-1">
                  {activeMobileSectionObj.menus.map((menu) => {
                    const Icon = ICON_MAP[menu.icon];
                    const isDirect = menu.submenus.length === 0;
                    const isMenuActive = activeMatch.menuId === menu.id;
                    const isExpanded = expandedMenuId === menu.id;

                    if (isDirect && menu.href) {
                      return (
                        <Link
                          key={menu.id}
                          href={menu.href}
                          onClick={() => setMobileDrawerOpen(false)}
                          className={`flex min-h-[42px] items-center gap-2.5 rounded-lg px-3 text-xs font-medium ${
                            isMenuActive
                              ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                              : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 ${
                              isMenuActive ? "text-[#00E5FF]" : "text-[#98989D]"
                            }`}
                            strokeWidth={1.6}
                          />
                          <span>{menu.label}</span>
                        </Link>
                      );
                    }

                    return (
                      <div key={menu.id}>
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleAccordionMenu(menu.id)}
                          className={`flex min-h-[42px] w-full items-center justify-between rounded-lg px-3 text-left text-xs font-medium ${
                            isMenuActive
                              ? "bg-[#252525] text-white shadow-[inset_2px_0_0_#00E5FF]"
                              : "text-[#98989D] hover:bg-[#252525] hover:text-white"
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 ${
                                isMenuActive
                                  ? "text-[#00E5FF]"
                                  : "text-[#98989D]"
                              }`}
                              strokeWidth={1.6}
                            />
                            <span>{menu.label}</span>
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 transition-transform ${
                              isExpanded ? "rotate-180 text-[#00E5FF]" : ""
                            }`}
                          />
                        </button>

                        {isExpanded && (
                          <div className="ml-5 mt-1 space-y-0.5 border-l border-[#2C2C2E] pl-3">
                            {menu.submenus.map((sub) => {
                              const subActive = activeMatch.submenuId === sub.id;
                              return (
                                <Link
                                  key={sub.id}
                                  href={sub.href}
                                  onClick={() => setMobileDrawerOpen(false)}
                                  className={`flex min-h-[38px] w-full items-center rounded-md px-2.5 text-left text-xs ${
                                    subActive
                                      ? "bg-[#00E5FF]/15 font-medium text-[#00E5FF]"
                                      : "text-[#98989D] hover:text-white"
                                  }`}
                                >
                                  {sub.label}
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </nav>

            {/* Drawer Footer */}
            <div className="shrink-0 border-t border-[#2C2C2E] p-3">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#121212] px-3 py-2.5">
                <Link
                  href="/akun/profil"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="min-w-0"
                >
                  <div className="truncate text-xs font-medium text-white">
                    {displayName}
                  </div>
                  <div className="font-mono text-[10px] text-[#00E5FF]">
                    {user.roleName}
                  </div>
                </Link>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    void handleSignOut();
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C2C2E] px-2.5 py-1.5 text-xs text-[#FF453A] hover:bg-[#3A1C1C] disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />
                  <span>Keluar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
