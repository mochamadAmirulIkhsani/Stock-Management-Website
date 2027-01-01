import { describe, expect, it } from "vitest";
import {
  ACTIVE_FEATURE_IDS,
  canAccessRoute,
  getVisibleMobileBottomBarItems,
  getVisibleNavigation,
  getVisibleQuickCreateActions,
  resolveBreadcrumbs,
  resolveLegacyRedirect,
} from "@/lib/navigation";
import {
  ALL_PERMISSION_CODES,
  DEFAULT_ROLE_PERMISSIONS,
  SYSTEM_ROLE_SLUGS,
  type PermissionCode,
} from "@/lib/rbac";

function makeUser(
  roleSlug: string,
  permissions: readonly PermissionCode[],
  isSuperAdmin = false
) {
  return {
    roleSlug,
    isSuperAdmin,
    permissions: [...permissions],
  };
}

describe("Navigation RBAC & Progressive Disclosure", () => {
  it("activates all 16 sidebar modules and all M1-M5 submenus with zero hidden placeholders for Super Admin", () => {
    const superAdmin = makeUser(
      SYSTEM_ROLE_SLUGS.SUPER_ADMIN,
      ALL_PERMISSION_CODES,
      true
    );
    const nav = getVisibleNavigation(superAdmin);

    const allMenuIds = nav.flatMap((s) => s.menus.map((m) => m.id));
    const allSubmenuIds = nav.flatMap((s) =>
      s.menus.flatMap((m) => m.submenus.map((sub) => sub.id))
    );

    // All 16 sidebar modules (M1 through M5) are visible
    expect(allMenuIds).toEqual([
      "beranda",
      "barang",
      "inventaris",
      "barang-masuk",
      "barang-keluar",
      "pembelian",
      "pemasok",
      "pelanggan",
      "gudang",
      "persetujuan",
      "laporan",
      "notifikasi",
      "manajemen-pengguna",
      "peran-hak-akses",
      "log-aktivitas",
      "pengaturan",
    ]);
    expect(allMenuIds).toHaveLength(16);

    expect(nav.map((s) => s.id)).toEqual([
      "menu-utama",
      "manajemen",
      "administrasi-sistem",
    ]);

    // M5 Laporan & Analitik (all 9 submenus)
    expect(allSubmenuIds).toContain("lap-sisa-stok");
    expect(allSubmenuIds).toContain("lap-mutasi-stok");
    expect(allSubmenuIds).toContain("lap-valuasi-stok");
    expect(allSubmenuIds).toContain("lap-stok-opname");
    expect(allSubmenuIds).toContain("lap-pembelian");
    expect(allSubmenuIds).toContain("lap-penjualan");
    expect(allSubmenuIds).toContain("lap-pemasok");
    expect(allSubmenuIds).toContain("lap-pelanggan");
    expect(allSubmenuIds).toContain("lap-gudang");

    // M5 Notifikasi
    expect(allSubmenuIds).toContain("semua-notifikasi");

    // M5 Log Aktivitas (all 4 streams)
    expect(allSubmenuIds).toContain("log-pengguna");
    expect(allSubmenuIds).toContain("log-inventaris");
    expect(allSubmenuIds).toContain("log-dokumen");
    expect(allSubmenuIds).toContain("log-sistem");

    // M5 Pengaturan (Notifikasi + Cadangan & Pemulihan)
    expect(allSubmenuIds).toContain("pengaturan-notifikasi");
    expect(allSubmenuIds).toContain("cadangan-pemulihan");

    // M4.1 + M4.2 + M4.4 + M4.5 Persetujuan, Pengaturan Pembelian, Pembelian, & Kinerja Pemasok submenus are present
    expect(allSubmenuIds).toContain("permintaan-pembelian");
    expect(allSubmenuIds).toContain("pesanan-pembelian");
    expect(allSubmenuIds).toContain("retur-pembelian");
    expect(allSubmenuIds).toContain("riwayat-pembelian");
    expect(allSubmenuIds).toContain("kinerja-pemasok");
    expect(allSubmenuIds).toContain("persetujuan-menunggu");
    expect(allSubmenuIds).toContain("persetujuan-disetujui");
    expect(allSubmenuIds).toContain("persetujuan-ditolak");
    expect(allSubmenuIds).toContain("persetujuan-riwayat");
    expect(allSubmenuIds).toContain("pengaturan-pembelian");

    // M1 + M2 + M3.1 + M3.2 + M3.3 shipped submenus are present
    expect(allSubmenuIds).toContain("valuasi-stok");
    expect(allSubmenuIds).toContain("semua-masuk");
    expect(allSubmenuIds).toContain("catat-masuk");
    expect(allSubmenuIds).toContain("riwayat-penerimaan");
    expect(allSubmenuIds).toContain("semua-keluar");
    expect(allSubmenuIds).toContain("catat-keluar");
    expect(allSubmenuIds).toContain("riwayat-pengeluaran");
    expect(allSubmenuIds).toContain("semua-barang");
    expect(allSubmenuIds).toContain("kategori");
    expect(allSubmenuIds).toContain("merek");
    expect(allSubmenuIds).toContain("satuan");
    expect(allSubmenuIds).toContain("sisa-stok");
    expect(allSubmenuIds).toContain("mutasi-stok");
    expect(allSubmenuIds).toContain("penyesuaian-stok");
    expect(allSubmenuIds).toContain("transfer-stok");
    expect(allSubmenuIds).toContain("stok-opname");
    expect(allSubmenuIds).toContain("daftar-gudang");
    expect(allSubmenuIds).toContain("zona-lokasi");
    expect(allSubmenuIds).toContain("kapasitas-gudang");
    expect(allSubmenuIds).toContain("semua-pengguna");
    expect(allSubmenuIds).toContain("semua-peran");
    expect(allSubmenuIds).toContain("pengaturan-umum");
    expect(allSubmenuIds).toContain("profil-usaha");
    expect(allSubmenuIds).toContain("pengaturan-keamanan");
    expect(allSubmenuIds).toContain("pengaturan-gudang");
    expect(allSubmenuIds).toContain("penomoran-dokumen");
    expect(allSubmenuIds).toContain("pengaturan-inventaris");
    expect(ACTIVE_FEATURE_IDS.size).toBeGreaterThan(0);
  });

  it("hides Administrasi Sistem completely for Admin and shows only permitted operational & management submenus", () => {
    const admin = makeUser(
      SYSTEM_ROLE_SLUGS.ADMIN,
      DEFAULT_ROLE_PERMISSIONS.admin
    );
    const nav = getVisibleNavigation(admin);

    expect(nav.map((s) => s.id)).toEqual(["menu-utama", "manajemen"]);
    const menuIds = nav[0].menus.map((m) => m.id);
    expect(menuIds).toEqual([
      "beranda",
      "barang",
      "inventaris",
      "barang-masuk",
      "barang-keluar",
      "pembelian",
      "pemasok",
      "pelanggan",
      "gudang",
    ]);
    expect(nav[1].menus.map((m) => m.id)).toEqual([
      "persetujuan",
      "laporan",
      "notifikasi",
    ]);
    const adminLaporan = nav[1].menus.find((m) => m.id === "laporan");
    expect(adminLaporan?.submenus).toHaveLength(9);

    const barang = nav[0].menus.find((m) => m.id === "barang");
    expect(barang?.submenus.map((s) => s.id)).toEqual([
      "semua-barang",
      "kategori",
      "merek",
      "satuan",
    ]);
  });

  it("shows accurate RBAC visibility for Manajer Gudang, Staf Gudang, Staf Pembelian, and Pemantau", () => {
    const manager = makeUser(
      SYSTEM_ROLE_SLUGS.WAREHOUSE_MANAGER,
      DEFAULT_ROLE_PERMISSIONS.warehouse_manager
    );
    const managerNav = getVisibleNavigation(manager);
    expect(managerNav.map((s) => s.id)).toEqual(["menu-utama", "manajemen"]);
    const managerLaporan = managerNav[1].menus.find((m) => m.id === "laporan");
    expect(managerLaporan?.submenus.map((s) => s.id)).toEqual([
      "lap-sisa-stok",
      "lap-mutasi-stok",
      "lap-stok-opname",
      "lap-gudang",
    ]);

    const purchasing = makeUser(
      SYSTEM_ROLE_SLUGS.PURCHASING_STAFF,
      DEFAULT_ROLE_PERMISSIONS.purchasing_staff
    );
    const purchasingNav = getVisibleNavigation(purchasing);
    expect(purchasingNav.map((s) => s.id)).toEqual(["menu-utama", "manajemen"]);
    expect(purchasingNav[1].menus.map((m) => m.id)).toEqual([
      "laporan",
      "notifikasi",
    ]);
    const purchasingLaporan = purchasingNav[1].menus.find(
      (m) => m.id === "laporan"
    );
    expect(purchasingLaporan?.submenus.map((s) => s.id)).toEqual([
      "lap-pembelian",
      "lap-pemasok",
    ]);

    const staff = makeUser(
      SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF,
      DEFAULT_ROLE_PERMISSIONS.warehouse_staff
    );
    const staffNav = getVisibleNavigation(staff);
    expect(staffNav.map((s) => s.id)).toEqual(["menu-utama", "manajemen"]);
    const staffBarang = staffNav[0].menus.find((m) => m.id === "barang");
    expect(staffBarang?.submenus.map((s) => s.id)).toEqual(["semua-barang"]);
    expect(staffNav[0].menus.map((m) => m.id)).toEqual([
      "beranda",
      "barang",
      "inventaris",
      "barang-masuk",
      "barang-keluar",
    ]);
    expect(staffNav[1].menus.map((m) => m.id)).toEqual(["notifikasi"]);

    const viewer = makeUser(
      SYSTEM_ROLE_SLUGS.VIEWER,
      DEFAULT_ROLE_PERMISSIONS.viewer
    );
    const viewerNav = getVisibleNavigation(viewer);
    expect(viewerNav.map((s) => s.id)).toEqual(["menu-utama", "manajemen"]);
    // Viewer has stok:view & valuasi_stok:view -> sees Inventaris (Ringkasan Sisa Stok & Valuasi Stok), not Gudang
    expect(viewerNav[0].menus.map((m) => m.id)).toEqual([
      "beranda",
      "barang",
      "inventaris",
    ]);
    const viewerInv = viewerNav[0].menus.find((m) => m.id === "inventaris");
    expect(viewerInv?.submenus.map((s) => s.id)).toEqual([
      "sisa-stok",
      "valuasi-stok",
    ]);
    expect(viewerNav[1].menus.map((m) => m.id)).toEqual([
      "laporan",
      "notifikasi",
    ]);
    const viewerLaporan = viewerNav[1].menus.find((m) => m.id === "laporan");
    expect(viewerLaporan?.submenus).toHaveLength(9);
  });

  it("filters mobile bottom bar items strictly by RBAC permissions and routes + Masuk / - Keluar to M3 document forms", () => {
    const staff = makeUser(
      SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF,
      DEFAULT_ROLE_PERMISSIONS.warehouse_staff
    );
    expect(
      getVisibleMobileBottomBarItems(staff).map((i) => ({
        id: i.id,
        href: i.href,
      }))
    ).toEqual([
      { id: "beranda", href: "/" },
      { id: "masuk", href: "/barang-masuk/catat" },
      { id: "keluar", href: "/barang-keluar/catat" },
      { id: "barang", href: "/barang" },
    ]);

    const viewer = makeUser(
      SYSTEM_ROLE_SLUGS.VIEWER,
      DEFAULT_ROLE_PERMISSIONS.viewer
    );
    expect(getVisibleMobileBottomBarItems(viewer).map((i) => i.id)).toEqual([
      "beranda",
      "barang",
    ]);

    const purchasing = makeUser(
      SYSTEM_ROLE_SLUGS.PURCHASING_STAFF,
      DEFAULT_ROLE_PERMISSIONS.purchasing_staff
    );
    expect(
      getVisibleMobileBottomBarItems(purchasing).map((i) => ({
        id: i.id,
        href: i.href,
      }))
    ).toEqual([
      { id: "beranda", href: "/" },
      { id: "masuk", href: "/barang-masuk/catat" },
      { id: "barang", href: "/barang" },
    ]);
  });
});

describe("Breadcrumbs resolution", () => {
  it("hides breadcrumbs on root /", () => {
    expect(resolveBreadcrumbs("/")).toEqual([]);
  });

  it("formats 2-level Indonesian breadcrumbs with meaningful entity identifiers", () => {
    expect(resolveBreadcrumbs("/barang/kategori")).toEqual([
      { label: "Beranda", href: "/" },
      { label: "Barang", href: "/barang" },
      { label: "Kategori" },
    ]);

    expect(resolveBreadcrumbs("/inventaris/mutasi")).toEqual([
      { label: "Beranda", href: "/" },
      { label: "Inventaris", href: "/inventaris/sisa-stok" },
      { label: "Mutasi Stok" },
    ]);

    expect(resolveBreadcrumbs("/barang", "SKU-001")).toEqual([
      { label: "Beranda", href: "/" },
      { label: "Barang", href: "/barang" },
      { label: "Semua Barang", href: "/barang" },
      { label: "SKU-001" },
    ]);

    expect(resolveBreadcrumbs("/log-aktivitas/pengguna")).toEqual([
      { label: "Beranda", href: "/" },
      { label: "Log Aktivitas", href: "/log-aktivitas/pengguna" },
      { label: "Aktivitas Pengguna" },
    ]);

    expect(resolveBreadcrumbs("/akun/profil")).toEqual([
      { label: "Beranda", href: "/" },
      { label: "Akun" },
      { label: "Profil Saya" },
    ]);

    expect(resolveBreadcrumbs("/akun/pengaturan")).toEqual([
      { label: "Beranda", href: "/" },
      { label: "Akun" },
      { label: "Pengaturan Akun" },
    ]);
  });
});

describe("Legacy v1 HTTP 308 redirects", () => {
  it("maps all 6 v1 URLs to canonical Indonesian routes with status 308 and preserves query strings", () => {
    expect(resolveLegacyRedirect("/kategori")).toEqual({
      destination: "/barang/kategori",
      status: 308,
    });
    expect(resolveLegacyRedirect("/satuan")).toEqual({
      destination: "/barang/satuan",
      status: 308,
    });
    expect(resolveLegacyRedirect("/mutasi", "?type=MASUK&barangId=7")).toEqual({
      destination: "/inventaris/mutasi?type=MASUK&barangId=7",
      status: 308,
    });
    expect(resolveLegacyRedirect("/admin/users")).toEqual({
      destination: "/pengguna",
      status: 308,
    });
    expect(resolveLegacyRedirect("/admin/audit-log")).toEqual({
      destination: "/log-aktivitas/pengguna",
      status: 308,
    });
    expect(resolveLegacyRedirect("/admin/settings")).toEqual({
      destination: "/pengaturan/profil-usaha",
      status: 308,
    });
    expect(resolveLegacyRedirect("/barang")).toBeNull();
  });
});

describe("Route RBAC authorization guards", () => {
  it("allows Super Admin on all routes and blocks unauthorized roles on direct URLs", () => {
    const superAdmin = makeUser(
      SYSTEM_ROLE_SLUGS.SUPER_ADMIN,
      ALL_PERMISSION_CODES,
      true
    );
    const staff = makeUser(
      SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF,
      DEFAULT_ROLE_PERMISSIONS.warehouse_staff
    );
    const viewer = makeUser(
      SYSTEM_ROLE_SLUGS.VIEWER,
      DEFAULT_ROLE_PERMISSIONS.viewer
    );

    expect(canAccessRoute(superAdmin, "/peran")).toBe(true);
    expect(canAccessRoute(superAdmin, "/pengaturan/keamanan")).toBe(true);
    expect(canAccessRoute(superAdmin, "/log-aktivitas/pengguna")).toBe(true);

    // Staff cannot access admin or master-manage-only pages
    expect(canAccessRoute(staff, "/")).toBe(true);
    expect(canAccessRoute(staff, "/barang")).toBe(true);
    expect(canAccessRoute(staff, "/inventaris/mutasi")).toBe(true);
    expect(canAccessRoute(staff, "/inventaris/penyesuaian")).toBe(false);
    expect(canAccessRoute(staff, "/inventaris/penyesuaian/1")).toBe(false);
    expect(canAccessRoute(staff, "/inventaris/opname")).toBe(true);
    expect(canAccessRoute(staff, "/inventaris/opname/123")).toBe(true);
    expect(canAccessRoute(staff, "/inventaris/valuasi")).toBe(false);
    expect(canAccessRoute(staff, "/barang-masuk")).toBe(true);
    expect(canAccessRoute(staff, "/barang-masuk/catat")).toBe(true);
    expect(canAccessRoute(staff, "/barang-masuk/riwayat")).toBe(true);
    expect(canAccessRoute(staff, "/barang-masuk/123")).toBe(true);
    expect(canAccessRoute(staff, "/barang-keluar")).toBe(true);
    expect(canAccessRoute(staff, "/barang-keluar/catat")).toBe(true);
    expect(canAccessRoute(staff, "/barang-keluar/riwayat")).toBe(true);
    expect(canAccessRoute(staff, "/barang-keluar/123")).toBe(true);
    expect(canAccessRoute(staff, "/akun/profil")).toBe(true);
    expect(canAccessRoute(staff, "/barang/kategori")).toBe(false);
    expect(canAccessRoute(staff, "/barang/merek")).toBe(false);
    expect(canAccessRoute(staff, "/barang/satuan")).toBe(false);
    expect(canAccessRoute(staff, "/pemasok")).toBe(false);
    expect(canAccessRoute(staff, "/pemasok/kinerja")).toBe(false);
    expect(canAccessRoute(staff, "/pembelian/riwayat")).toBe(false);
    expect(canAccessRoute(staff, "/pelanggan")).toBe(false);
    expect(canAccessRoute(staff, "/pengguna")).toBe(false);
    expect(canAccessRoute(staff, "/peran")).toBe(false);
    expect(canAccessRoute(staff, "/log-aktivitas/pengguna")).toBe(false);
    expect(canAccessRoute(staff, "/pengaturan/umum")).toBe(false);

    // Viewer cannot access mutasi, opname, or admin pages
    expect(canAccessRoute(viewer, "/barang")).toBe(true);
    expect(canAccessRoute(viewer, "/inventaris/mutasi")).toBe(false);
    expect(canAccessRoute(viewer, "/inventaris/opname")).toBe(false);
    expect(canAccessRoute(viewer, "/inventaris/opname/1")).toBe(false);
    expect(canAccessRoute(viewer, "/inventaris/valuasi")).toBe(true);
    expect(canAccessRoute(viewer, "/barang-masuk")).toBe(false);
    expect(canAccessRoute(viewer, "/barang-masuk/catat")).toBe(false);
    expect(canAccessRoute(viewer, "/barang-masuk/riwayat")).toBe(false);
    expect(canAccessRoute(viewer, "/barang-keluar")).toBe(false);
    expect(canAccessRoute(viewer, "/barang-keluar/catat")).toBe(false);
    expect(canAccessRoute(viewer, "/barang-keluar/riwayat")).toBe(false);
    expect(canAccessRoute(viewer, "/pengguna")).toBe(false);
    expect(canAccessRoute(viewer, "/pemasok/kinerja")).toBe(false);
    expect(canAccessRoute(viewer, "/pembelian/riwayat")).toBe(false);

    const purchasing = makeUser(
      SYSTEM_ROLE_SLUGS.PURCHASING_STAFF,
      DEFAULT_ROLE_PERMISSIONS.purchasing_staff
    );
    expect(canAccessRoute(purchasing, "/pemasok/kinerja")).toBe(true);
    expect(canAccessRoute(purchasing, "/pembelian/riwayat")).toBe(true);
    expect(canAccessRoute(purchasing, "/laporan/pembelian")).toBe(true);
    expect(canAccessRoute(purchasing, "/laporan/pemasok")).toBe(true);
    expect(canAccessRoute(purchasing, "/laporan/sisa-stok")).toBe(false);
    expect(canAccessRoute(purchasing, "/laporan/valuasi-stok")).toBe(false);
    expect(canAccessRoute(purchasing, "/laporan/penjualan")).toBe(false);
    expect(canAccessRoute(purchasing, "/notifikasi")).toBe(true);
    expect(canAccessRoute(staff, "/laporan/sisa-stok")).toBe(false);
    expect(canAccessRoute(staff, "/notifikasi")).toBe(true);
    expect(canAccessRoute(staff, "/pengaturan/notifikasi")).toBe(false);
    expect(canAccessRoute(staff, "/pengaturan/cadangan")).toBe(false);
    expect(canAccessRoute(viewer, "/laporan/valuasi-stok")).toBe(true);
    expect(canAccessRoute(viewer, "/laporan/penjualan")).toBe(true);

    // Laporan Valuasi Stok requires BOTH laporan_valuasi:view and valuasi_stok:view
    const onlyLapVal = makeUser("custom_lap_val", ["laporan_valuasi:view"]);
    const onlyValStok = makeUser("custom_val_stok", ["valuasi_stok:view"]);
    const bothVal = makeUser("custom_both_val", [
      "laporan_valuasi:view",
      "valuasi_stok:view",
    ]);
    expect(canAccessRoute(onlyLapVal, "/laporan/valuasi-stok")).toBe(false);
    expect(canAccessRoute(onlyValStok, "/laporan/valuasi-stok")).toBe(false);
    expect(canAccessRoute(bothVal, "/laporan/valuasi-stok")).toBe(true);
    expect(
      getVisibleNavigation(onlyLapVal)
        .flatMap((s) => s.menus)
        .flatMap((m) => m.submenus)
        .some((sub) => sub.id === "lap-valuasi-stok")
    ).toBe(false);
    expect(
      getVisibleNavigation(bothVal)
        .flatMap((s) => s.menus)
        .flatMap((m) => m.submenus)
        .some((sub) => sub.id === "lap-valuasi-stok")
    ).toBe(true);

    expect(canAccessRoute(superAdmin, "/pengaturan/notifikasi")).toBe(true);
    expect(canAccessRoute(superAdmin, "/pengaturan/cadangan")).toBe(true);
    expect(canAccessRoute(superAdmin, "/log-aktivitas/sistem")).toBe(true);
  });

  it("aligns /peran and /peran/hak-akses for both peran:view-only and peran:manage-only users", () => {
    const peranViewOnly = makeUser("custom_role_viewer", ["peran:view"]);
    const peranManageOnly = makeUser("custom_role_manager", ["peran:manage"]);

    // peran:view-only can open /peran and /peran/hak-akses (read-only), but not /peran/buat
    expect(canAccessRoute(peranViewOnly, "/peran")).toBe(true);
    expect(canAccessRoute(peranViewOnly, "/peran/hak-akses")).toBe(true);
    expect(canAccessRoute(peranViewOnly, "/peran/buat")).toBe(false);

    const viewNav = getVisibleNavigation(peranViewOnly);
    const viewPeranSubmenus =
      viewNav
        .flatMap((s) => s.menus)
        .find((m) => m.id === "peran-hak-akses")
        ?.submenus.map((sub) => sub.href) ?? [];
    expect(viewPeranSubmenus).toEqual(["/peran", "/peran/hak-akses"]);

    // peran:manage-only can open /peran, /peran/buat, and /peran/hak-akses
    expect(canAccessRoute(peranManageOnly, "/peran")).toBe(true);
    expect(canAccessRoute(peranManageOnly, "/peran/buat")).toBe(true);
    expect(canAccessRoute(peranManageOnly, "/peran/hak-akses")).toBe(true);

    const manageNav = getVisibleNavigation(peranManageOnly);
    const managePeranSubmenus =
      manageNav
        .flatMap((s) => s.menus)
        .find((m) => m.id === "peran-hak-akses")
        ?.submenus.map((sub) => sub.href) ?? [];
    expect(managePeranSubmenus).toEqual([
      "/peran",
      "/peran/buat",
      "/peran/hak-akses",
    ]);
  });
});

describe("Hybrid Quick Create RBAC & Progressive Disclosure", () => {
  it("hides Quick Create completely for Pemantau (zero create permissions)", () => {
    const viewer = makeUser(
      SYSTEM_ROLE_SLUGS.VIEWER,
      DEFAULT_ROLE_PERMISSIONS.viewer
    );
    expect(getVisibleQuickCreateActions(viewer)).toEqual([]);
  });

  it("shows only permitted operational actions for Staf Gudang (navigate mode to M3 INB/OUT forms)", () => {
    const staff = makeUser(
      SYSTEM_ROLE_SLUGS.WAREHOUSE_STAFF,
      DEFAULT_ROLE_PERMISSIONS.warehouse_staff
    );
    const actions = getVisibleQuickCreateActions(staff);
    expect(
      actions.map((a) => ({
        id: a.id,
        featureId: a.featureId,
        mode: a.mode,
        href: a.href,
      }))
    ).toEqual([
      {
        id: "barang-masuk",
        featureId: "barang-masuk.catat",
        mode: "navigate",
        href: "/barang-masuk/catat",
      },
      {
        id: "barang-keluar",
        featureId: "barang-keluar.catat",
        mode: "navigate",
        href: "/barang-keluar/catat",
      },
      {
        id: "transfer-stok",
        featureId: "inventaris.transfer",
        mode: "navigate",
        href: "/inventaris/transfer/buat",
      },
    ]);
  });

  it("shows hybrid inline modal for Tambah Barang and navigate actions for Admin, Staf Pembelian, & Super Admin", () => {
    const admin = makeUser(
      SYSTEM_ROLE_SLUGS.ADMIN,
      DEFAULT_ROLE_PERMISSIONS.admin
    );
    const adminActions = getVisibleQuickCreateActions(admin);
    expect(adminActions.map((a) => ({ id: a.id, mode: a.mode }))).toEqual([
      { id: "barang-masuk", mode: "navigate" },
      { id: "barang-keluar", mode: "navigate" },
      { id: "permintaan-pembelian", mode: "navigate" },
      { id: "pesanan-pembelian", mode: "navigate" },
      { id: "retur-pembelian", mode: "navigate" },
      { id: "tambah-barang", mode: "modal" },
      { id: "transfer-stok", mode: "navigate" },
      { id: "tambah-pemasok", mode: "modal" },
      { id: "tambah-pelanggan", mode: "modal" },
    ]);

    const purchasing = makeUser(
      SYSTEM_ROLE_SLUGS.PURCHASING_STAFF,
      DEFAULT_ROLE_PERMISSIONS.purchasing_staff
    );
    expect(
      getVisibleQuickCreateActions(purchasing).map((a) => ({
        id: a.id,
        href: a.href,
      }))
    ).toEqual([
      { id: "barang-masuk", href: "/barang-masuk/catat" },
      { id: "permintaan-pembelian", href: "/pembelian/permintaan/buat" },
      { id: "pesanan-pembelian", href: "/pembelian/pesanan/buat" },
      { id: "retur-pembelian", href: "/pembelian/retur/buat" },
      { id: "tambah-pemasok", href: "/pemasok" },
    ]);

    const superAdmin = makeUser(
      SYSTEM_ROLE_SLUGS.SUPER_ADMIN,
      ALL_PERMISSION_CODES,
      true
    );
    const superActions = getVisibleQuickCreateActions(superAdmin);
    expect(superActions.map((a) => a.id)).toEqual([
      "barang-masuk",
      "barang-keluar",
      "permintaan-pembelian",
      "pesanan-pembelian",
      "retur-pembelian",
      "tambah-barang",
      "tambah-pengguna",
      "buat-peran",
      "transfer-stok",
      "tambah-pemasok",
      "tambah-pelanggan",
    ]);
  });
});
