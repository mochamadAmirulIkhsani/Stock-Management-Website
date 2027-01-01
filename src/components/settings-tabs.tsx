import Link from "next/link";

interface SettingsTabsProps {
  activeTab:
    | "umum"
    | "profil-usaha"
    | "keamanan"
    | "gudang"
    | "penomoran-dokumen"
    | "inventaris"
    | "pembelian"
    | "notifikasi"
    | "cadangan";
}

const TABS = [
  { id: "umum", label: "Umum", href: "/pengaturan/umum" },
  { id: "profil-usaha", label: "Profil Usaha", href: "/pengaturan/profil-usaha" },
  { id: "keamanan", label: "Keamanan", href: "/pengaturan/keamanan" },
  { id: "gudang", label: "Gudang", href: "/pengaturan/gudang" },
  {
    id: "penomoran-dokumen",
    label: "Penomoran Dokumen",
    href: "/pengaturan/penomoran-dokumen",
  },
  { id: "inventaris", label: "Inventaris", href: "/pengaturan/inventaris" },
  { id: "pembelian", label: "Pembelian", href: "/pengaturan/pembelian" },
  { id: "notifikasi", label: "Notifikasi", href: "/pengaturan/notifikasi" },
  { id: "cadangan", label: "Cadangan & Pemulihan", href: "/pengaturan/cadangan" },
] as const;

export function SettingsTabs({ activeTab }: SettingsTabsProps) {
  return (
    <nav
      aria-label="Submenu Pengaturan"
      className="flex flex-wrap gap-2 border-b border-[#2C2C2E] pb-3"
    >
      {TABS.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className={`min-h-[40px] inline-flex items-center rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              isActive
                ? "bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/40"
                : "text-[#98989D] hover:bg-[#1E1E1E] hover:text-white border border-transparent"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
