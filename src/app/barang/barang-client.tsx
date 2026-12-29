"use client";

import { useCallback, useEffect, useState } from "react";
import { BarcodeScannerModal } from "@/components/barcode-scanner-modal";

interface OptionItem {
  id: number;
  name: string;
}

interface StokGudangItem {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
  sisaStok: string;
}

interface BarangItem {
  id: number;
  kodeSku: string;
  namaBarang: string;
  kategoriId: number | null;
  kategoriName: string | null;
  merekId: number | null;
  merekName: string | null;
  satuanId: number;
  satuanName: string;
  barcode: string | null;
  deskripsi: string | null;
  hargaBeliDefault: string | null;
  hargaJualDefault: string | null;
  sisaStok: string;
  stokMinimum: string;
  isArchived: boolean;
  stokPerGudang: StokGudangItem[];
}

interface BarangClientProps {
  isAdmin: boolean;
  initialQuery?: string;
}

const idrFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function formatIdr(value: string | null): string {
  if (value === null || value === "") return "-";
  const num = Number(value);
  if (!Number.isFinite(num)) return "-";
  return idrFormatter.format(num);
}

function getStockBadge(item: BarangItem): { label: string; className: string } {
  if (item.isArchived) {
    return { label: "Diarsipkan", className: "bg-[#252525] text-white" };
  }
  const sisa = Number(item.sisaStok);
  const min = Number(item.stokMinimum);
  if (sisa <= 0) {
    return { label: "Habis", className: "bg-rose-100 text-rose-800" };
  }
  if (sisa <= min) {
    return { label: "Stok Menipis", className: "bg-amber-100 text-amber-800" };
  }
  return { label: "Aman", className: "bg-emerald-100 text-[#32D74B]" };
}

export function BarangClient({
  isAdmin,
  initialQuery = "",
}: BarangClientProps) {
  const [items, setItems] = useState<BarangItem[]>([]);
  const [kategoriList, setKategoriList] = useState<OptionItem[]>([]);
  const [merekList, setMerekList] = useState<OptionItem[]>([]);
  const [satuanList, setSatuanList] = useState<OptionItem[]>([]);

  const [q, setQ] = useState(initialQuery);
  const [kategoriFilter, setKategoriFilter] = useState("");
  const [merekFilter, setMerekFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("semua");
  const [archivedFilter, setArchivedFilter] = useState("false");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Detail modal state
  const [detailItem, setDetailItem] = useState<BarangItem | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BarangItem | null>(null);
  const [kodeSku, setKodeSku] = useState("");
  const [namaBarang, setNamaBarang] = useState("");
  const [barcode, setBarcode] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [kategoriId, setKategoriId] = useState<string>("");
  const [merekId, setMerekId] = useState<string>("");
  const [satuanId, setSatuanId] = useState<string>("");
  const [hargaBeliDefault, setHargaBeliDefault] = useState("");
  const [hargaJualDefault, setHargaJualDefault] = useState("");
  const [stokMinimum, setStokMinimum] = useState("0");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    async function loadOptions() {
      const [katRes, mrkRes, satRes] = await Promise.all([
        fetch("/api/kategori", { cache: "no-store" }),
        fetch("/api/merek", { cache: "no-store" }),
        fetch("/api/satuan", { cache: "no-store" }),
      ]);
      if (katRes.ok) {
        const d = await katRes.json();
        setKategoriList(d.items ?? []);
      }
      if (mrkRes.ok) {
        const d = await mrkRes.json();
        setMerekList(d.items ?? []);
      }
      if (satRes.ok) {
        const d = await satRes.json();
        setSatuanList(d.items ?? []);
      }
    }
    void loadOptions();
  }, []);

  const loadBarang = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        status: statusFilter,
        archived: archivedFilter,
      });
      if (q.trim()) params.set("q", q.trim());
      if (kategoriFilter) params.set("kategoriId", kategoriFilter);
      if (merekFilter) params.set("merekId", merekFilter);

      const res = await fetch(`/api/barang?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat data barang.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, archivedFilter, q, kategoriFilter, merekFilter]);

  useEffect(() => {
    void loadBarang();
  }, [loadBarang]);

  function openCreateModal() {
    setEditingItem(null);
    setKodeSku("");
    setNamaBarang("");
    setBarcode("");
    setDeskripsi("");
    setKategoriId("");
    setMerekId("");
    setSatuanId(satuanList[0] ? String(satuanList[0].id) : "");
    setHargaBeliDefault("");
    setHargaJualDefault("");
    setStokMinimum("0");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: BarangItem) {
    setEditingItem(item);
    setKodeSku(item.kodeSku);
    setNamaBarang(item.namaBarang);
    setBarcode(item.barcode ?? "");
    setDeskripsi(item.deskripsi ?? "");
    setKategoriId(item.kategoriId ? String(item.kategoriId) : "");
    setMerekId(item.merekId ? String(item.merekId) : "");
    setSatuanId(String(item.satuanId));
    setHargaBeliDefault(item.hargaBeliDefault ?? "");
    setHargaJualDefault(item.hargaJualDefault ?? "");
    setStokMinimum(item.stokMinimum);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload = {
        kodeSku: kodeSku.trim(),
        namaBarang: namaBarang.trim(),
        barcode: barcode.trim() ? barcode.trim() : null,
        deskripsi: deskripsi.trim() ? deskripsi.trim() : null,
        kategoriId: kategoriId ? Number(kategoriId) : null,
        merekId: merekId ? Number(merekId) : null,
        satuanId: Number(satuanId),
        hargaBeliDefault: hargaBeliDefault.trim() ? hargaBeliDefault.trim() : null,
        hargaJualDefault: hargaJualDefault.trim() ? hargaJualDefault.trim() : null,
        stokMinimum: stokMinimum.trim() || "0",
      };

      const url = editingItem ? `/api/barang/${editingItem.id}` : "/api/barang";
      const method = editingItem ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Gagal menyimpan data barang.");
        return;
      }
      setModalOpen(false);
      await loadBarang();
    } catch {
      setFormError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleArchive(item: BarangItem) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/barang/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: !item.isArchived }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status arsip barang.");
        return;
      }
      await loadBarang();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(item: BarangItem) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/barang/${item.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menghapus barang.");
        return;
      }
      await loadBarang();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold text-white">Master Barang</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Daftar barang beserta kode SKU, barcode, kategori, merek, harga referensi IDR, dan sisa stok per gudang.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {(["xlsx", "csv", "pdf"] as const).map((fmt) => {
              const params = new URLSearchParams({
                format: fmt,
                status: statusFilter,
                archived: archivedFilter,
              });
              if (q.trim()) params.set("q", q.trim());
              if (kategoriFilter) params.set("kategoriId", kategoriFilter);
              if (merekFilter) params.set("merekId", merekFilter);
              return (
                <a
                  key={fmt}
                  href={`/api/reports/sisa-stok?${params.toString()}`}
                  download
                  className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-xs font-medium text-white hover:bg-[#121212]"
                >
                  Ekspor {fmt.toUpperCase()}
                </a>
              );
            })}
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF]"
            >
              + Tambah Barang
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="flex gap-2">
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setPage(1);
                void loadBarang();
              }
            }}
            placeholder="Cari SKU, barcode, atau nama barang"
            aria-label="Cari kode SKU, barcode, atau nama barang"
            className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            aria-label="Scan barcode dengan kamera"
            className="min-h-[42px] shrink-0 rounded-lg bg-[#00E5FF] px-3.5 py-2 text-xs font-medium text-[#121212] transition-colors duration-150 hover:bg-[#33ECFF]"
          >
            Scan
          </button>
        </div>

        <select
          value={kategoriFilter}
          onChange={(e) => {
            setKategoriFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter kategori"
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Kategori</option>
          <option value="none">Tanpa Kategori</option>
          {kategoriList.map((k) => (
            <option key={k.id} value={String(k.id)}>
              {k.name}
            </option>
          ))}
        </select>

        <select
          value={merekFilter}
          onChange={(e) => {
            setMerekFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter merek"
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Merek</option>
          <option value="none">Tanpa Merek</option>
          {merekList.map((m) => (
            <option key={m.id} value={String(m.id)}>
              {m.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter status stok"
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="semua">Semua Status Stok</option>
          <option value="aman">Aman</option>
          <option value="stok_menipis">Stok Menipis</option>
          <option value="habis">Habis</option>
        </select>

        <select
          value={archivedFilter}
          onChange={(e) => {
            setArchivedFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter arsip"
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="false">Barang Aktif</option>
          <option value="true">Barang Diarsipkan</option>
          <option value="all">Semua (Aktif & Arsip)</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#98989D]">Memuat data barang</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#98989D]">
            Tidak ada barang yang sesuai dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
              <thead className="bg-[#121212] text-left text-xs font-medium text-[#98989D]">
                <tr>
                  <th className="px-4 py-3">Kode SKU / Barcode</th>
                  <th className="px-4 py-3">Nama Barang</th>
                  <th className="px-4 py-3">Kategori / Merek</th>
                  <th className="px-4 py-3 text-right">Harga Default (IDR)</th>
                  <th className="px-4 py-3 text-right">Sisa Stok</th>
                  <th className="px-4 py-3 text-right">Stok Minimum</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E]">
                {items.map((item) => {
                  const badge = getStockBadge(item);
                  const dotColor =
                    badge.label === "Habis"
                      ? "bg-[#FF453A]"
                      : badge.label === "Stok Menipis"
                        ? "bg-[#FF9F0A]"
                        : badge.label === "Diarsipkan"
                          ? "bg-[#7b7266]"
                          : "bg-[#32D74B]";
                  return (
                    <tr key={item.id} className="transition-colors duration-150 hover:bg-[#252525]">
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-mono text-xs text-white">{item.kodeSku}</div>
                        {item.barcode && (
                          <div className="mt-0.5 font-mono text-[11px] text-[#98989D]">
                            BC: {item.barcode}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">{item.namaBarang}</div>
                        {item.deskripsi && (
                          <div className="mt-0.5 max-w-xs truncate text-xs text-[#98989D]">
                            {item.deskripsi}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#98989D]">
                        <div>{item.kategoriName ?? "-"}</div>
                        {item.merekName && (
                          <div className="mt-0.5 text-[11px] text-[#00E5FF]">
                            {item.merekName}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <div className="text-[#98989D]">
                          Beli: <span className="text-white">{formatIdr(item.hargaBeliDefault)}</span>
                        </div>
                        <div className="mt-0.5 text-[#98989D]">
                          Jual: <span className="text-white">{formatIdr(item.hargaJualDefault)}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                        <div className="font-medium text-white">
                          {item.sisaStok} {item.satuanName}
                        </div>
                        {item.stokPerGudang.length > 0 && (
                          <div className="mt-1 space-y-0.5 text-[11px] text-[#98989D]">
                            {item.stokPerGudang.slice(0, 2).map((sg) => (
                              <div key={sg.gudangId}>
                                {sg.namaGudang}: {sg.sisaStok}
                              </div>
                            ))}
                            {item.stokPerGudang.length > 2 && (
                              <div className="text-[#00E5FF]">
                                +{item.stokPerGudang.length - 2} gudang lainnya
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-[#98989D]">
                        {item.stokMinimum} {item.satuanName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[#98989D]">
                          <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
                          <span>{badge.label}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs font-medium text-[#00E5FF] hover:bg-[#121212]"
                          >
                            Detail
                          </button>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#121212]"
                              >
                                Ubah
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleToggleArchive(item)}
                                className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#121212] disabled:opacity-50"
                              >
                                {item.isArchived ? "Aktifkan" : "Arsipkan"}
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDelete(item)}
                                className="rounded border border-[#FF453A]/40 px-2.5 py-1 text-xs font-medium text-[#FF453A] hover:bg-[#3A1C1C] disabled:opacity-50"
                              >
                                Hapus
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2C2C2E] bg-[#121212] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Total {total} barang — Halaman {page} dari {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1 font-medium text-white hover:bg-[#252525] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1 font-medium text-white hover:bg-[#252525] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      {/* Detail Modal (Per-Gudang Breakdown + Metadata) */}
      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Barang"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#2C2C2E] pb-3">
              <div>
                <h2 className="text-lg font-semibold text-white">{detailItem.namaBarang}</h2>
                <p className="mt-0.5 font-mono text-xs text-[#00E5FF]">
                  SKU: {detailItem.kodeSku}
                  {detailItem.barcode ? ` · Barcode: ${detailItem.barcode}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="rounded-lg border border-[#2C2C2E] px-2.5 py-1 text-xs text-[#98989D] hover:bg-[#252525] hover:text-white"
              >
                Tutup
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3">
                  <div className="text-[#98989D]">Kategori</div>
                  <div className="mt-1 font-medium text-white">
                    {detailItem.kategoriName ?? "-"}
                  </div>
                </div>
                <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3">
                  <div className="text-[#98989D]">Merek</div>
                  <div className="mt-1 font-medium text-white">
                    {detailItem.merekName ?? "-"}
                  </div>
                </div>
                <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3">
                  <div className="text-[#98989D]">Harga Beli Default (IDR)</div>
                  <div className="mt-1 font-mono font-medium text-white">
                    {formatIdr(detailItem.hargaBeliDefault)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3">
                  <div className="text-[#98989D]">Harga Jual Default (IDR)</div>
                  <div className="mt-1 font-mono font-medium text-white">
                    {formatIdr(detailItem.hargaJualDefault)}
                  </div>
                </div>
              </div>

              {detailItem.deskripsi && (
                <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3">
                  <div className="text-[#98989D]">Deskripsi</div>
                  <p className="mt-1 whitespace-pre-wrap text-white">{detailItem.deskripsi}</p>
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-white">Sisa Stok per Gudang</span>
                  <span className="font-mono text-[#00E5FF]">
                    Total: {detailItem.sisaStok} {detailItem.satuanName}
                  </span>
                </div>
                {detailItem.stokPerGudang.length === 0 ? (
                  <div className="rounded-xl border border-[#2C2C2E] bg-[#121212] p-3 text-[#98989D]">
                    Belum ada catatan Sisa Stok per Gudang.
                  </div>
                ) : (
                  <div className="divide-y divide-[#2C2C2E] overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#121212]">
                    {detailItem.stokPerGudang.map((sg) => (
                      <div
                        key={sg.gudangId}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <div>
                          <span className="font-medium text-white">{sg.namaGudang}</span>
                          <span className="ml-2 font-mono text-[11px] text-[#98989D]">
                            {sg.kodeGudang}
                          </span>
                        </div>
                        <span className="font-mono font-medium tabular-nums text-white">
                          {sg.sisaStok} {detailItem.satuanName}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-white">
              {editingItem ? "Ubah Metadata Barang" : "Tambah Barang Baru"}
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Sisa Stok tidak dapat diubah langsung di sini dan hanya berubah melalui Mutasi Stok.
            </p>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-3 py-2 text-xs text-[#FF453A]"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-white">Kode SKU *</label>
                  <input
                    type="text"
                    value={kodeSku}
                    onChange={(e) => setKodeSku(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-white">Barcode</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Opsional (EAN/UPC)"
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-white">Nama Barang *</label>
                <input
                  type="text"
                  value={namaBarang}
                  onChange={(e) => setNamaBarang(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-white">Kategori</label>
                  <select
                    value={kategoriId}
                    onChange={(e) => setKategoriId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  >
                    <option value="">Tanpa Kategori</option>
                    {kategoriList.map((k) => (
                      <option key={k.id} value={String(k.id)}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-white">Merek</label>
                  <select
                    value={merekId}
                    onChange={(e) => setMerekId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  >
                    <option value="">Tanpa Merek</option>
                    {merekList.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-white">Satuan *</label>
                  <select
                    value={satuanId}
                    onChange={(e) => setSatuanId(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  >
                    <option value="" disabled>
                      Pilih satuan
                    </option>
                    {satuanList.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-white">
                    Harga Beli Default (IDR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={hargaBeliDefault}
                    onChange={(e) => setHargaBeliDefault(e.target.value)}
                    placeholder="Opsional"
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-white">
                    Harga Jual Default (IDR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={hargaJualDefault}
                    onChange={(e) => setHargaJualDefault(e.target.value)}
                    placeholder="Opsional"
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-white">Deskripsi</label>
                <textarea
                  rows={2}
                  value={deskripsi}
                  onChange={(e) => setDeskripsi(e.target.value)}
                  placeholder="Catatan atau spesifikasi singkat barang (opsional)"
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-white">Stok Minimum</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={stokMinimum}
                    onChange={(e) => setStokMinimum(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-white">Sisa Stok</label>
                  <input
                    type="text"
                    value={editingItem ? editingItem.sisaStok : "0.00"}
                    disabled
                    readOnly
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm text-[#98989D]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#121212]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
                >
                  {submitting ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        onDetected={(code) => {
          setQ(code);
          setPage(1);
        }}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
}
