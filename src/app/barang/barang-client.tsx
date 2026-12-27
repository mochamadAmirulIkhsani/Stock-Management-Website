"use client";

import { useCallback, useEffect, useState } from "react";
import { BarcodeScannerModal } from "@/components/barcode-scanner-modal";

interface OptionItem {
  id: number;
  name: string;
}

interface BarangItem {
  id: number;
  kodeSku: string;
  namaBarang: string;
  kategoriId: number | null;
  kategoriName: string | null;
  satuanId: number;
  satuanName: string;
  sisaStok: string;
  stokMinimum: string;
  isArchived: boolean;
}

interface BarangClientProps {
  isAdmin: boolean;
}

function getStockBadge(item: BarangItem): { label: string; className: string } {
  if (item.isArchived) {
    return { label: "Diarsipkan", className: "bg-slate-100 text-slate-700" };
  }
  const sisa = Number(item.sisaStok);
  const min = Number(item.stokMinimum);
  if (sisa <= 0) {
    return { label: "Habis", className: "bg-rose-100 text-rose-800" };
  }
  if (sisa <= min) {
    return { label: "Stok Menipis", className: "bg-amber-100 text-amber-800" };
  }
  return { label: "Aman", className: "bg-emerald-100 text-emerald-800" };
}

export function BarangClient({ isAdmin }: BarangClientProps) {
  const [items, setItems] = useState<BarangItem[]>([]);
  const [kategoriList, setKategoriList] = useState<OptionItem[]>([]);
  const [satuanList, setSatuanList] = useState<OptionItem[]>([]);

  const [q, setQ] = useState("");
  const [kategoriFilter, setKategoriFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("semua");
  const [archivedFilter, setArchivedFilter] = useState("false");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BarangItem | null>(null);
  const [kodeSku, setKodeSku] = useState("");
  const [namaBarang, setNamaBarang] = useState("");
  const [kategoriId, setKategoriId] = useState<string>("");
  const [satuanId, setSatuanId] = useState<string>("");
  const [stokMinimum, setStokMinimum] = useState("0");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    async function loadOptions() {
      const [katRes, satRes] = await Promise.all([
        fetch("/api/kategori", { cache: "no-store" }),
        fetch("/api/satuan", { cache: "no-store" }),
      ]);
      if (katRes.ok) {
        const d = await katRes.json();
        setKategoriList(d.items ?? []);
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
  }, [page, statusFilter, archivedFilter, q, kategoriFilter]);

  useEffect(() => {
    void loadBarang();
  }, [loadBarang]);

  function openCreateModal() {
    setEditingItem(null);
    setKodeSku("");
    setNamaBarang("");
    setKategoriId("");
    setSatuanId(satuanList[0] ? String(satuanList[0].id) : "");
    setStokMinimum("0");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: BarangItem) {
    setEditingItem(item);
    setKodeSku(item.kodeSku);
    setNamaBarang(item.namaBarang);
    setKategoriId(item.kategoriId ? String(item.kategoriId) : "");
    setSatuanId(String(item.satuanId));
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
        kategoriId: kategoriId ? Number(kategoriId) : null,
        satuanId: Number(satuanId),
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
          <h1 className="text-2xl font-semibold text-slate-900">Master Barang</h1>
          <p className="mt-1 text-sm text-slate-600">
            Daftar barang beserta kode SKU, kategori, satuan, dan sisa stok terkini.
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
              return (
                <a
                  key={fmt}
                  href={`/api/reports/sisa-stok?${params.toString()}`}
                  download
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Ekspor {fmt.toUpperCase()}
                </a>
              );
            })}
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              + Tambah Barang
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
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
            placeholder="Cari SKU atau nama barang"
            aria-label="Cari kode SKU atau nama barang"
            className="min-h-[42px] flex-1 rounded-lg border border-[#1f1b16]/15 bg-white px-3 py-2 text-sm text-[#1f1b16] focus:border-[#166534] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            aria-label="Scan barcode SKU dengan kamera"
            className="min-h-[42px] shrink-0 rounded-lg bg-[#1f1b16] px-3.5 py-2 text-xs font-medium text-[#fdfbf7] transition-colors duration-150 hover:bg-[#332d25]"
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
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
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
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter status stok"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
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
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
        >
          <option value="false">Barang Aktif</option>
          <option value="true">Barang Diarsipkan</option>
          <option value="all">Semua (Aktif & Arsip)</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7]">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#7b7266]">Memuat data barang</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#7b7266]">
            Tidak ada barang yang sesuai dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#1f1b16]/10 text-sm">
              <thead className="bg-[#f2eee6]/70 text-left text-xs font-medium text-[#5e554a]">
                <tr>
                  <th className="px-4 py-3">Kode SKU</th>
                  <th className="px-4 py-3">Nama Barang</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3 text-right">Sisa Stok</th>
                  <th className="px-4 py-3 text-right">Stok Minimum</th>
                  <th className="px-4 py-3">Status</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f1b16]/8">
                {items.map((item) => {
                  const badge = getStockBadge(item);
                  const dotColor =
                    badge.label === "Habis"
                      ? "bg-[#dc2626]"
                      : badge.label === "Stok Menipis"
                        ? "bg-[#d97706]"
                        : badge.label === "Diarsipkan"
                          ? "bg-[#7b7266]"
                          : "bg-[#16a34a]";
                  return (
                    <tr key={item.id} className="transition-colors duration-150 hover:bg-[#efe9df]/45">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#5e554a]">
                        {item.kodeSku}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1f1b16]">{item.namaBarang}</td>
                      <td className="px-4 py-3 text-[#5e554a]">
                        {item.kategoriName ?? <span className="text-[#7b7266]">-</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium tabular-nums text-[#1f1b16]">
                        {item.sisaStok} {item.satuanName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-[#5e554a]">
                        {item.stokMinimum} {item.satuanName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[#5e554a]">
                          <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
                          <span>{badge.label}</span>
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleToggleArchive(item)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {item.isArchived ? "Aktifkan" : "Arsipkan"}
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleDelete(item)}
                              className="rounded border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <span>
            Total {total} barang — Halaman {page} dari {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              {editingItem ? "Ubah Metadata Barang" : "Tambah Barang Baru"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Sisa Stok tidak dapat diubah langsung di sini dan hanya berubah melalui Mutasi Stok.
            </p>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Kode SKU *</label>
                <input
                  type="text"
                  value={kodeSku}
                  onChange={(e) => setKodeSku(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Barang *</label>
                <input
                  type="text"
                  value={namaBarang}
                  onChange={(e) => setNamaBarang(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kategori</label>
                  <select
                    value={kategoriId}
                    onChange={(e) => setKategoriId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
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
                  <label className="block text-xs font-medium text-slate-700">Satuan *</label>
                  <select
                    value={satuanId}
                    onChange={(e) => setSatuanId(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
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
                  <label className="block text-xs font-medium text-slate-700">Stok Minimum</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={stokMinimum}
                    onChange={(e) => setStokMinimum(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Sisa Stok</label>
                  <input
                    type="text"
                    value={editingItem ? editingItem.sisaStok : "0.00"}
                    disabled
                    readOnly
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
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
