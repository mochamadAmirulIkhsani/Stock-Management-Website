"use client";

import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Keyboard,
  Loader2,
  Plus,
  Search,
  Server,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NotificationBell } from "@/components/notification-bell";
import type { SessionUser } from "@/lib/auth";
import {
  TIPE_PELANGGAN_LABELS,
  TIPE_PELANGGAN_VALUES,
} from "@/lib/counterparties-constants";
import {
  getVisibleQuickCreateActions,
  type QuickCreateAction,
} from "@/lib/navigation";

interface SearchResultItem {
  id: string;
  title: string;
  code: string;
  meta: string;
  href: string;
}

interface SearchResultGroup {
  id: string;
  label: string;
  seeAllHref?: string;
  items: SearchResultItem[];
}

interface LookupOption {
  id: number;
  kode: string | null;
  nama: string;
}

interface HelpInfoResponse {
  appVersion: string;
  mode: string;
  supportContact: string | null;
  currency: string;
  timezone: string;
}

export function TopbarUtilities({ user }: { user: SessionUser }) {
  const router = useRouter();
  const quickCreateActions = useMemo(
    () => getVisibleQuickCreateActions(user),
    [user]
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [barangModalOpen, setBarangModalOpen] = useState(false);
  const [pemasokModalOpen, setPemasokModalOpen] = useState(false);
  const [pelangganModalOpen, setPelangganModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const quickCreateRef = useRef<HTMLDivElement | null>(null);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K and Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickCreateOpen(false);
        setHelpOpen(false);
        setBarangModalOpen(false);
        setPemasokModalOpen(false);
        setPelangganModalOpen(false);
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        setQuickCreateOpen(false);
        setBarangModalOpen(false);
        setPemasokModalOpen(false);
        setPelangganModalOpen(false);
        setHelpOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Close Quick Create dropdown when clicking outside
  useEffect(() => {
    if (!quickCreateOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        quickCreateRef.current &&
        !quickCreateRef.current.contains(e.target as Node)
      ) {
        setQuickCreateOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [quickCreateOpen]);

  // Auto-dismiss success toast
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const handleQuickCreateSelect = useCallback(
    (action: QuickCreateAction) => {
      setQuickCreateOpen(false);
      if (action.mode === "modal" && action.id === "tambah-barang") {
        setBarangModalOpen(true);
        return;
      }
      if (action.mode === "modal" && action.id === "tambah-pemasok") {
        setPemasokModalOpen(true);
        return;
      }
      if (action.mode === "modal" && action.id === "tambah-pelanggan") {
        setPelangganModalOpen(true);
        return;
      }
      router.push(action.href);
    },
    [router]
  );

  const operasionalActions = quickCreateActions.filter(
    (a) => a.category === "Dokumen Operasional"
  );
  const masterActions = quickCreateActions.filter(
    (a) => a.category === "Master Data"
  );
  const adminActions = quickCreateActions.filter(
    (a) => a.category === "Administrasi"
  );

  return (
    <>
      <div className="flex items-center gap-2">
        {/* Global Search Trigger (Ctrl+K / Cmd+K) */}
        <button
          type="button"
          data-testid="global-search-trigger"
          aria-label="Pencarian Global (Ctrl+K)"
          onClick={() => {
            setQuickCreateOpen(false);
            setHelpOpen(false);
            setSearchOpen(true);
          }}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 text-xs text-[#98989D] transition-colors hover:border-[#00E5FF]/50 hover:bg-[#252525] hover:text-white"
        >
          <Search className="h-4 w-4 shrink-0 text-[#00E5FF]" strokeWidth={1.6} />
          <span className="hidden lg:inline">Cari...</span>
          <kbd className="hidden rounded border border-[#2C2C2E] bg-[#1E1E1E] px-1.5 py-0.5 font-mono text-[10px] text-[#98989D] sm:inline">
            Ctrl+K
          </kbd>
        </button>

        {/* Hybrid Quick Create Dropdown (hidden completely if user has 0 create permissions) */}
        {quickCreateActions.length > 0 && (
          <div ref={quickCreateRef} className="relative">
            <button
              type="button"
              data-testid="quick-create-trigger"
              aria-expanded={quickCreateOpen}
              aria-label="Buat Cepat"
              onClick={() => {
                setSearchOpen(false);
                setHelpOpen(false);
                setQuickCreateOpen((prev) => !prev);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#00E5FF] px-3 text-xs font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF]"
            >
              <Plus className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="hidden sm:inline">Buat Cepat</span>
            </button>

            {quickCreateOpen && (
              <div
                data-testid="quick-create-menu"
                className="absolute right-0 top-11 z-50 w-72 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-2 shadow-2xl"
              >
                <div className="flex items-center justify-between border-b border-[#2C2C2E] px-2.5 pb-2 pt-1">
                  <span className="text-xs font-semibold text-white">
                    Buat Cepat ({quickCreateActions.length} aksi)
                  </span>
                  <span className="font-mono text-[10px] text-[#98989D]">
                    Hibrida
                  </span>
                </div>

                {operasionalActions.length > 0 && (
                  <div className="mt-2">
                    <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[#98989D]">
                      Dokumen Operasional · Form Penuh
                    </div>
                    <div className="space-y-0.5">
                      {operasionalActions.map((action) => (
                        <button
                          key={action.id}
                          type="button"
                          data-testid={`quick-create-action-${action.id}`}
                          onClick={() => handleQuickCreateSelect(action)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-[#252525]"
                        >
                          <span className={action.accent ?? "text-white"}>
                            {action.label}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#98989D]">
                            Halaman
                            <ArrowRight className="h-3 w-3" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {masterActions.length > 0 && (
                  <div
                    className={
                      operasionalActions.length > 0
                        ? "mt-2 border-t border-[#2C2C2E] pt-2"
                        : "mt-2"
                    }
                  >
                    <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[#98989D]">
                      Master Data · Modal Inline
                    </div>
                    <div className="space-y-0.5">
                      {masterActions.map((action) => (
                        <button
                          key={action.id}
                          type="button"
                          data-testid={`quick-create-action-${action.id}`}
                          onClick={() => handleQuickCreateSelect(action)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-[#252525]"
                        >
                          <span>{action.label}</span>
                          <span className="rounded bg-[#252525] px-1.5 py-0.5 font-mono text-[10px] text-[#00E5FF]">
                            Modal
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {adminActions.length > 0 && (
                  <div
                    className={
                      operasionalActions.length > 0 || masterActions.length > 0
                        ? "mt-2 border-t border-[#2C2C2E] pt-2"
                        : "mt-2"
                    }
                  >
                    <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[#98989D]">
                      Administrasi · Form Penuh
                    </div>
                    <div className="space-y-0.5">
                      {adminActions.map((action) => (
                        <button
                          key={action.id}
                          type="button"
                          data-testid={`quick-create-action-${action.id}`}
                          onClick={() => handleQuickCreateSelect(action)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-[#252525]"
                        >
                          <span>{action.label}</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#98989D]">
                            Halaman
                            <ArrowRight className="h-3 w-3" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Notification Bell with 30s Adaptive Polling */}
        <NotificationBell />

        {/* Help & Support Trigger */}
        <button
          type="button"
          data-testid="help-support-trigger"
          aria-label="Bantuan dan Dukungan"
          title="Bantuan & Dukungan"
          onClick={() => {
            setSearchOpen(false);
            setQuickCreateOpen(false);
            setHelpOpen(true);
          }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#121212] text-[#98989D] transition-colors hover:border-[#00E5FF]/50 hover:bg-[#252525] hover:text-white"
        >
          <HelpCircle className="h-4 w-4" strokeWidth={1.6} />
        </button>
      </div>

      {/* Inline Toast for Quick Create Modal Success */}
      {toastMessage && (
        <div
          data-testid="quick-create-toast"
          role="status"
          className="fixed bottom-20 right-4 z-[80] flex items-center gap-2 rounded-xl border border-[#32D74B]/40 bg-[#1E1E1E] px-4 py-2.5 text-xs font-medium text-white shadow-2xl md:bottom-6"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#32D74B]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Global Search Modal */}
      <GlobalSearchModal
        open={searchOpen}
        roleName={user.roleName}
        onClose={() => setSearchOpen(false)}
        onNavigate={(href) => {
          setSearchOpen(false);
          router.push(href);
        }}
      />

      {/* Hybrid Quick Create Inline Modal for Tambah Barang */}
      <QuickCreateBarangModal
        open={barangModalOpen}
        onClose={() => setBarangModalOpen(false)}
        onCreated={(kodeSku, namaBarang) => {
          setBarangModalOpen(false);
          setToastMessage(`Barang ${kodeSku} (${namaBarang}) berhasil ditambahkan.`);
          router.refresh();
        }}
      />

      {/* Hybrid Quick Create Inline Modal for Tambah Pemasok */}
      <QuickCreatePemasokModal
        open={pemasokModalOpen}
        onClose={() => setPemasokModalOpen(false)}
        onCreated={(kodePemasok, namaPemasok) => {
          setPemasokModalOpen(false);
          setToastMessage(
            `Pemasok ${kodePemasok} (${namaPemasok}) berhasil ditambahkan.`
          );
          router.refresh();
        }}
      />

      {/* Hybrid Quick Create Inline Modal for Tambah Pelanggan */}
      <QuickCreatePelangganModal
        open={pelangganModalOpen}
        onClose={() => setPelangganModalOpen(false)}
        onCreated={(kodePelanggan, namaPelanggan) => {
          setPelangganModalOpen(false);
          setToastMessage(
            `Pelanggan ${kodePelanggan} (${namaPelanggan}) berhasil ditambahkan.`
          );
          router.refresh();
        }}
      />

      {/* Local Help & Support Modal */}
      <HelpSupportModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}

function GlobalSearchModal({
  open,
  roleName,
  onClose,
  onNavigate,
}: {
  open: boolean;
  roleName: string;
  onClose: () => void;
  onNavigate: (href: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<SearchResultGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
    setQuery("");
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (query.trim()) {
          params.set("q", query.trim());
        }
        const res = await fetch(`/api/search?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error("Gagal memuat hasil pencarian.");
        }
        const data = await res.json();
        setGroups(data.groups ?? []);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Gagal memuat hasil pencarian.");
        }
      } finally {
        setLoading(false);
      }
    }, query.trim() ? 150 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  if (!open) return null;

  return (
    <div
      data-testid="global-search-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian Global"
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/75 px-4 pt-[10vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[#2C2C2E] px-4 py-3">
          <Search
            className="h-4 w-4 shrink-0 text-[#00E5FF]"
            strokeWidth={1.75}
          />
          <input
            ref={inputRef}
            data-testid="global-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari Barang (SKU/Barcode), Merek, Pemasok, Pelanggan, Gudang, Nomor Dokumen (INB/OUT/PR/PO/RET/ADJ/TRF/OPN), atau Menu..."
            className="w-full bg-transparent text-sm text-white placeholder-[#98989D] focus:outline-none"
          />
          {loading && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00E5FF]" />
          )}
          <kbd className="hidden rounded border border-[#2C2C2E] bg-[#121212] px-1.5 py-0.5 font-mono text-[10px] text-[#98989D] sm:inline">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pencarian"
            className="rounded-lg p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-[#2C2C2E] bg-[#121212]/60 px-4 py-1.5 text-[11px] text-[#98989D]">
          <span>
            Filter RBAC server-side aktif:{" "}
            <strong className="font-mono text-[#00E5FF]">{roleName}</strong>
          </span>
          <span className="font-mono">Maks. 5 hasil / kelompok</span>
        </div>

        <div className="max-h-[58vh] space-y-4 overflow-y-auto p-3">
          {error ? (
            <div className="py-8 text-center text-xs text-[#FF453A]">
              {error}
            </div>
          ) : groups.length === 0 && !loading ? (
            <div className="py-10 text-center text-sm text-[#98989D]">
              Tidak ada hasil yang diizinkan
              {query.trim() ? ` untuk "${query.trim()}"` : ""}.
            </div>
          ) : (
            groups.map((grp) => (
              <div key={grp.id} data-testid={`search-group-${grp.id}`}>
                <div className="mb-1.5 flex items-center justify-between px-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98989D]">
                    {grp.label}
                  </span>
                  {grp.seeAllHref && (
                    <button
                      type="button"
                      data-testid={`search-see-all-${grp.id}`}
                      onClick={() => onNavigate(grp.seeAllHref!)}
                      className="text-[11px] font-medium text-[#00E5FF] hover:underline"
                    >
                      Lihat semua
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {grp.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`search-item-${item.id}`}
                      onClick={() => onNavigate(item.href)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[#252525]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-white">
                          {item.title}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[#98989D]">
                          {item.meta}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#00E5FF]">
                        {item.code}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function QuickCreateBarangModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (kodeSku: string, namaBarang: string) => void;
}) {
  const [kodeSku, setKodeSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [namaBarang, setNamaBarang] = useState("");
  const [satuanId, setSatuanId] = useState("");
  const [kategoriId, setKategoriId] = useState("");
  const [merekId, setMerekId] = useState("");
  const [hargaBeliDefault, setHargaBeliDefault] = useState("");
  const [hargaJualDefault, setHargaJualDefault] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [stokMinimum, setStokMinimum] = useState("0");
  const [satuanList, setSatuanList] = useState<LookupOption[]>([]);
  const [kategoriList, setKategoriList] = useState<LookupOption[]>([]);
  const [merekList, setMerekList] = useState<LookupOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setKodeSku("");
      setBarcode("");
      setNamaBarang("");
      setSatuanId("");
      setKategoriId("");
      setMerekId("");
      setHargaBeliDefault("");
      setHargaJualDefault("");
      setDeskripsi("");
      setStokMinimum("0");
      setError(null);
      return;
    }

    let cancelled = false;
    async function loadLookups() {
      setLoadingOptions(true);
      try {
        const [satRes, katRes, mrkRes] = await Promise.all([
          fetch("/api/lookups/satuan", { cache: "no-store" }),
          fetch("/api/lookups/kategori", { cache: "no-store" }),
          fetch("/api/lookups/merek", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        if (satRes.ok) {
          const satData = await satRes.json();
          const items: LookupOption[] = satData.items ?? [];
          setSatuanList(items);
          if (items.length > 0) {
            setSatuanId((prev) => prev || String(items[0].id));
          }
        }
        if (katRes.ok) {
          const katData = await katRes.json();
          setKategoriList(katData.items ?? []);
        }
        if (mrkRes.ok) {
          const mrkData = await mrkRes.json();
          setMerekList(mrkData.items ?? []);
        }
      } catch {
        if (!cancelled) {
          setError("Gagal memuat daftar satuan, kategori, dan merek.");
        }
      } finally {
        if (!cancelled) {
          setLoadingOptions(false);
        }
      }
    }

    void loadLookups();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/barang", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kodeSku: kodeSku.trim(),
          barcode: barcode.trim() ? barcode.trim() : null,
          namaBarang: namaBarang.trim(),
          satuanId: Number(satuanId),
          kategoriId: kategoriId ? Number(kategoriId) : null,
          merekId: merekId ? Number(merekId) : null,
          hargaBeliDefault: hargaBeliDefault.trim() ? hargaBeliDefault.trim() : null,
          hargaJualDefault: hargaJualDefault.trim() ? hargaJualDefault.trim() : null,
          deskripsi: deskripsi.trim() ? deskripsi.trim() : null,
          stokMinimum: stokMinimum.trim() || "0",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Gagal menambah barang.");
        return;
      }
      onCreated(kodeSku.trim(), namaBarang.trim());
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan barang.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      data-testid="quick-create-barang-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Tambah Barang"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Tambah Barang
            </h2>
            <p className="mt-0.5 text-xs text-[#98989D]">
              Modal cepat — konteks halaman aktif tetap terjaga
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal Tambah Barang"
            className="rounded-lg p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          {error && (
            <div className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-3 py-2 text-xs text-[#FF453A]">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qc-barang-sku"
                className="block text-xs font-medium text-[#98989D]"
              >
                Kode SKU <span className="text-[#FF453A]">*</span>
              </label>
              <input
                id="qc-barang-sku"
                type="text"
                required
                value={kodeSku}
                onChange={(e) => setKodeSku(e.target.value)}
                placeholder="Contoh: SKU-099"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-barang-barcode"
                className="block text-xs font-medium text-[#98989D]"
              >
                Barcode
              </label>
              <input
                id="qc-barang-barcode"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Opsional"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="qc-barang-nama"
              className="block text-xs font-medium text-[#98989D]"
            >
              Nama Barang <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="qc-barang-nama"
              type="text"
              required
              value={namaBarang}
              onChange={(e) => setNamaBarang(e.target.value)}
              placeholder="Contoh: Kopi Arabika 250g"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label
                htmlFor="qc-barang-satuan"
                className="block text-xs font-medium text-[#98989D]"
              >
                Satuan <span className="text-[#FF453A]">*</span>
              </label>
              <select
                id="qc-barang-satuan"
                required
                disabled={loadingOptions}
                value={satuanId}
                onChange={(e) => setSatuanId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-50"
              >
                <option value="">Pilih</option>
                {satuanList.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="qc-barang-kategori"
                className="block text-xs font-medium text-[#98989D]"
              >
                Kategori
              </label>
              <select
                id="qc-barang-kategori"
                disabled={loadingOptions}
                value={kategoriId}
                onChange={(e) => setKategoriId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-50"
              >
                <option value="">Tanpa</option>
                {kategoriList.map((k) => (
                  <option key={k.id} value={String(k.id)}>
                    {k.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="qc-barang-merek"
                className="block text-xs font-medium text-[#98989D]"
              >
                Merek
              </label>
              <select
                id="qc-barang-merek"
                disabled={loadingOptions}
                value={merekId}
                onChange={(e) => setMerekId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-50"
              >
                <option value="">Tanpa</option>
                {merekList.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.nama}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qc-barang-harga-beli"
                className="block text-xs font-medium text-[#98989D]"
              >
                Harga Beli (IDR)
              </label>
              <input
                id="qc-barang-harga-beli"
                type="number"
                min="0"
                step="0.01"
                value={hargaBeliDefault}
                onChange={(e) => setHargaBeliDefault(e.target.value)}
                placeholder="Opsional"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-barang-harga-jual"
                className="block text-xs font-medium text-[#98989D]"
              >
                Harga Jual (IDR)
              </label>
              <input
                id="qc-barang-harga-jual"
                type="number"
                min="0"
                step="0.01"
                value={hargaJualDefault}
                onChange={(e) => setHargaJualDefault(e.target.value)}
                placeholder="Opsional"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="qc-barang-deskripsi"
              className="block text-xs font-medium text-[#98989D]"
            >
              Deskripsi
            </label>
            <textarea
              id="qc-barang-deskripsi"
              rows={2}
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              placeholder="Catatan singkat barang (opsional)"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="qc-barang-stok-min"
              className="block text-xs font-medium text-[#98989D]"
            >
              Stok Minimum
            </label>
            <input
              id="qc-barang-stok-min"
              type="number"
              min="0"
              step="0.01"
              value={stokMinimum}
              onChange={(e) => setStokMinimum(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || loadingOptions}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#00E5FF] px-4 py-2 text-xs font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Simpan Barang</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function QuickCreatePemasokModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (kodePemasok: string, namaPemasok: string) => void;
}) {
  const [kodePemasok, setKodePemasok] = useState("");
  const [namaPemasok, setNamaPemasok] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setKodePemasok("");
      setNamaPemasok("");
      setContactPerson("");
      setPhone("");
      setEmail("");
      setPaymentTermsDays("");
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pemasok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kodePemasok: kodePemasok.trim() || undefined,
          namaPemasok: namaPemasok.trim(),
          contactPerson: contactPerson.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          paymentTermsDays:
            paymentTermsDays.trim() === "" ? null : Number(paymentTermsDays),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Gagal menambah pemasok.");
        return;
      }
      onCreated(
        data.item?.kodePemasok ?? kodePemasok.trim(),
        data.item?.namaPemasok ?? namaPemasok.trim()
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan pemasok.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      data-testid="quick-create-pemasok-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Tambah Pemasok"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Tambah Pemasok
            </h2>
            <p className="mt-0.5 text-xs text-[#98989D]">
              Modal cepat — kosongkan kode untuk penomoran otomatis (SUP)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal Tambah Pemasok"
            className="rounded-lg p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          {error && (
            <div className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-3 py-2 text-xs text-[#FF453A]">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="qc-pemasok-kode"
              className="block text-xs font-medium text-[#98989D]"
            >
              Kode Pemasok (Opsional)
            </label>
            <input
              id="qc-pemasok-kode"
              type="text"
              value={kodePemasok}
              onChange={(e) => setKodePemasok(e.target.value)}
              placeholder="Kosongkan untuk kode otomatis (SUP-0001)"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="qc-pemasok-nama"
              className="block text-xs font-medium text-[#98989D]"
            >
              Nama Pemasok <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="qc-pemasok-nama"
              type="text"
              required
              value={namaPemasok}
              onChange={(e) => setNamaPemasok(e.target.value)}
              placeholder="Contoh: PT Sumber Makmur"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qc-pemasok-pic"
                className="block text-xs font-medium text-[#98989D]"
              >
                Nama Kontak (PIC)
              </label>
              <input
                id="qc-pemasok-pic"
                type="text"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="Budi Santoso"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-pemasok-phone"
                className="block text-xs font-medium text-[#98989D]"
              >
                Telepon
              </label>
              <input
                id="qc-pemasok-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qc-pemasok-email"
                className="block text-xs font-medium text-[#98989D]"
              >
                Email
              </label>
              <input
                id="qc-pemasok-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kontak@pemasok.id"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-pemasok-terms"
                className="block text-xs font-medium text-[#98989D]"
              >
                Termin Pembayaran (Hari)
              </label>
              <input
                id="qc-pemasok-terms"
                type="number"
                min="0"
                step="1"
                value={paymentTermsDays}
                onChange={(e) => setPaymentTermsDays(e.target.value)}
                placeholder="Contoh: 30"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#00E5FF] px-4 py-2 text-xs font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Simpan Pemasok</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function QuickCreatePelangganModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (kodePelanggan: string, namaPelanggan: string) => void;
}) {
  const [kodePelanggan, setKodePelanggan] = useState("");
  const [namaPelanggan, setNamaPelanggan] = useState("");
  const [tipePelanggan, setTipePelanggan] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setKodePelanggan("");
      setNamaPelanggan("");
      setTipePelanggan("");
      setContactPerson("");
      setPhone("");
      setEmail("");
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pelanggan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kodePelanggan: kodePelanggan.trim() || undefined,
          namaPelanggan: namaPelanggan.trim(),
          tipePelanggan: tipePelanggan || null,
          contactPerson: contactPerson.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Gagal menambah pelanggan.");
        return;
      }
      onCreated(
        data.item?.kodePelanggan ?? kodePelanggan.trim(),
        data.item?.namaPelanggan ?? namaPelanggan.trim()
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan pelanggan.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      data-testid="quick-create-pelanggan-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Tambah Pelanggan"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Tambah Pelanggan
            </h2>
            <p className="mt-0.5 text-xs text-[#98989D]">
              Modal cepat — kosongkan kode untuk penomoran otomatis (CUS)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal Tambah Pelanggan"
            className="rounded-lg p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          {error && (
            <div className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-3 py-2 text-xs text-[#FF453A]">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="qc-pelanggan-kode"
              className="block text-xs font-medium text-[#98989D]"
            >
              Kode Pelanggan (Opsional)
            </label>
            <input
              id="qc-pelanggan-kode"
              type="text"
              value={kodePelanggan}
              onChange={(e) => setKodePelanggan(e.target.value)}
              placeholder="Kosongkan untuk kode otomatis (CUS-0001)"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="qc-pelanggan-nama"
              className="block text-xs font-medium text-[#98989D]"
            >
              Nama Pelanggan <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="qc-pelanggan-nama"
              type="text"
              required
              value={namaPelanggan}
              onChange={(e) => setNamaPelanggan(e.target.value)}
              placeholder="Contoh: Toko Sinar Terang"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="qc-pelanggan-tipe"
              className="block text-xs font-medium text-[#98989D]"
            >
              Tipe Pelanggan
            </label>
            <select
              id="qc-pelanggan-tipe"
              value={tipePelanggan}
              onChange={(e) => setTipePelanggan(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Tanpa Tipe</option>
              {TIPE_PELANGGAN_VALUES.map((tipe) => (
                <option key={tipe} value={tipe}>
                  {TIPE_PELANGGAN_LABELS[tipe]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qc-pelanggan-pic"
                className="block text-xs font-medium text-[#98989D]"
              >
                Nama Kontak (PIC)
              </label>
              <input
                id="qc-pelanggan-pic"
                type="text"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="Andi Wijaya"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-pelanggan-phone"
                className="block text-xs font-medium text-[#98989D]"
              >
                Telepon
              </label>
              <input
                id="qc-pelanggan-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08199887766"
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="qc-pelanggan-email"
              className="block text-xs font-medium text-[#98989D]"
            >
              Email
            </label>
            <input
              id="qc-pelanggan-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="kontak@pelanggan.id"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#00E5FF] px-4 py-2 text-xs font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Simpan Pelanggan</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function HelpSupportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [info, setInfo] = useState<HelpInfoResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function loadHelpInfo() {
      setLoading(true);
      try {
        const res = await fetch("/api/help-info", { cache: "no-store" });
        if (!cancelled && res.ok) {
          const data = await res.json();
          setInfo(data);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadHelpInfo();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      data-testid="help-support-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Bantuan dan Dukungan"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-3">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-[#00E5FF]" strokeWidth={1.5} />
            <h2 className="text-base font-semibold text-white">
              Bantuan &amp; Dukungan
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Bantuan dan Dukungan"
            className="rounded-lg p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3.5">
            <div className="flex items-center gap-2 font-semibold text-white">
              <BookOpen className="h-4 w-4 text-[#00E5FF]" />
              Panduan Operasional Singkat
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[#98989D]">
              <li>
                <strong className="text-white">Barang &amp; Master Data</strong>:
                kelola Kode SKU, Satuan, dan Kategori sebelum mencatat mutasi.
              </li>
              <li>
                <strong className="text-white">Mutasi Stok</strong>: catat
                Barang Masuk, Barang Keluar, dan Stok Opname secara append-only
                tanpa stok minus.
              </li>
              <li>
                <strong className="text-white">Peran &amp; Hak Akses</strong>:
                navigasi, Pencarian Global, dan Buat Cepat otomatis mengikuti
                hak akses peran Anda.
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3.5">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Keyboard className="h-4 w-4 text-[#00E5FF]" />
              Pintasan Keyboard
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[#98989D]">
              <div className="flex items-center justify-between">
                <span>Pencarian Global</span>
                <kbd className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-1.5 py-0.5 font-mono text-[10px] text-white">
                  Ctrl + K
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>Tutup Dialog</span>
                <kbd className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-1.5 py-0.5 font-mono text-[10px] text-white">
                  ESC
                </kbd>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3.5">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Server className="h-4 w-4 text-[#32D74B]" />
                Info Sistem
              </div>
              <div
                data-testid="help-system-info"
                className="mt-1.5 space-y-0.5 font-mono text-[11px] text-[#98989D]"
              >
                <div>Versi: v{info?.appVersion ?? "0.1.0"}</div>
                <div>Mode: {info?.mode ?? "Client Instance"}</div>
                {info && (
                  <div>
                    Zona: {info.timezone} ({info.currency})
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3.5">
              <div className="flex items-center gap-2 font-semibold text-white">
                <ExternalLink className="h-4 w-4 text-[#00E5FF]" />
                Kontak Dukungan
              </div>
              <div
                data-testid="help-support-contact"
                className="mt-1.5 text-[11px] leading-relaxed text-[#98989D]"
              >
                {loading && !info ? (
                  <span>Memuat informasi dukungan...</span>
                ) : info?.supportContact ? (
                  <span className="whitespace-pre-wrap text-white">
                    {info.supportContact}
                  </span>
                ) : (
                  <span>
                    Belum dikonfigurasi. Admin dapat mengaturnya di Pengaturan →
                    Umum.
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
