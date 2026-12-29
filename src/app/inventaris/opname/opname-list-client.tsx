"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ClipboardCheck,
  Filter,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  STOK_OPNAME_STATUS_LABELS,
  STOK_OPNAME_STATUSES,
  type StokOpnameListItemView,
  type StokOpnameStatus,
} from "@/lib/stok-opname-constants";

interface GudangOption {
  id: number;
  kode: string;
  nama: string;
  isDefault: boolean;
}

interface KategoriOption {
  id: number;
  name: string;
}

interface ZonaOption {
  id: number;
  kodeZona: string;
  namaZona: string;
}

interface OpnameListClientProps {
  initialItems: StokOpnameListItemView[];
  initialTotal: number;
  initialTotalPages: number;
  canCreate: boolean;
  gudangList: GudangOption[];
  kategoriList: KategoriOption[];
}

function statusBadgeClass(status: StokOpnameStatus): string {
  switch (status) {
    case "DRAFT":
      return "border-[#FF9F0A]/40 bg-[#FF9F0A]/10 text-[#FF9F0A]";
    case "MENUNGGU_PERSETUJUAN":
      return "border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]";
    case "DITOLAK":
      return "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]";
    case "SELESAI":
      return "border-[#32D74B]/40 bg-[#32D74B]/10 text-[#32D74B]";
    case "DIBATALKAN":
      return "border-[#98989D]/40 bg-[#98989D]/10 text-[#98989D]";
    case "VOID":
      return "border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]";
  }
}

export function OpnameListClient({
  initialItems,
  initialTotal,
  initialTotalPages,
  canCreate,
  gudangList,
  kategoriList,
}: OpnameListClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<StokOpnameListItemView[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState("");
  const [filterGudangId, setFilterGudangId] = useState("");
  const [filterStatus, setFilterStatus] = useState("");

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const defaultGudang =
    gudangList.find((g) => g.isDefault) ?? gudangList[0] ?? null;
  const [createGudangId, setCreateGudangId] = useState(
    defaultGudang ? String(defaultGudang.id) : ""
  );
  const [zonaOptions, setZonaOptions] = useState<ZonaOption[]>([]);
  const [loadingZona, setLoadingZona] = useState(false);
  const [createZonaId, setCreateZonaId] = useState("");
  const [createKategoriId, setCreateKategoriId] = useState("");
  const [createNotes, setCreateNotes] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchList = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set("page", String(targetPage));
        params.set("pageSize", "20");
        if (search.trim()) params.set("q", search.trim());
        if (filterGudangId) params.set("gudangId", filterGudangId);
        if (filterStatus) params.set("status", filterStatus);

        const res = await fetch(`/api/stok-opname?${params.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? targetPage);
        setTotalPages(data.totalPages ?? 1);
      } finally {
        setLoading(false);
      }
    },
    [search, filterGudangId, filterStatus]
  );

  // Load Zona Gudang options whenever selected Gudang changes in Create Modal
  useEffect(() => {
    if (!showCreateModal || !createGudangId) {
      setZonaOptions([]);
      return;
    }
    let cancelled = false;
    setLoadingZona(true);
    setCreateZonaId("");
    fetch(`/api/gudang/${createGudangId}/zona`)
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data) => {
        if (!cancelled) {
          setZonaOptions(data.items ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setZonaOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingZona(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showCreateModal, createGudangId]);

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    if (!createGudangId) {
      setCreateError("Gudang wajib dipilih.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        gudangId: Number(createGudangId),
        notes: createNotes.trim() || null,
      };
      if (createZonaId) payload.zonaId = Number(createZonaId);
      if (createKategoriId) payload.kategoriId = Number(createKategoriId);

      const res = await fetch("/api/stok-opname", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data.error ?? "Gagal membuat sesi stok opname.");
        return;
      }

      setShowCreateModal(false);
      router.push(`/inventaris/opname/${data.item.id}`);
    } catch {
      setCreateError("Terjadi kesalahan jaringan saat membuat sesi.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-white">
            <ClipboardCheck className="h-6 w-6 text-[#00E5FF]" />
            Stok Opname
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Hitung fisik multi-Barang per Gudang tanpa membekukan operasional
            Mutasi Stok.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setCreateNotes("");
              setCreateKategoriId("");
              setCreateZonaId("");
              setShowCreateModal(true);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2.5 text-sm font-semibold text-[#121212] transition hover:bg-[#00E5FF]/90"
          >
            <Plus className="h-4 w-4" />
            Buat Sesi Stok Opname
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchList(1);
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-4"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98989D]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari Nomor Dokumen atau catatan..."
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] py-2 pl-9 pr-3 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <select
            value={filterGudangId}
            onChange={(e) => setFilterGudangId(e.target.value)}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Gudang</option>
            {gudangList.map((g) => (
              <option key={g.id} value={g.id}>
                {g.kode} — {g.nama}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Status</option>
            {STOK_OPNAME_STATUSES.map((st) => (
              <option key={st} value={st}>
                {STOK_OPNAME_STATUS_LABELS[st]}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm font-medium text-white transition hover:border-[#00E5FF]/50 hover:bg-[#2C2C2E]"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Filter className="h-4 w-4" />
            )}
            Terapkan Filter
          </button>
        </form>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Gudang & Cakupan</th>
                <th className="px-4 py-3">Progres Hitung</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Dibuat Oleh</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-[#98989D]"
                  >
                    Belum ada sesi Stok Opname yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={row.id}
                    className="transition hover:bg-[#252525]/60"
                  >
                    <td className="px-4 py-3 font-mono font-medium text-white">
                      <Link
                        href={`/inventaris/opname/${row.id}`}
                        className="text-[#00E5FF] hover:underline"
                      >
                        {row.documentNumber}
                      </Link>
                      {row.notes && (
                        <p className="mt-0.5 max-w-xs truncate font-sans text-xs text-[#98989D]">
                          {row.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-white">
                      <div className="font-medium">{row.namaGudang}</div>
                      <div className="text-xs text-[#98989D]">
                        {[
                          row.namaZona ? `Zona: ${row.namaZona}` : null,
                          row.namaKategori
                            ? `Kategori: ${row.namaKategori}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Seluruh Barang Aktif"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-white">
                      <div>
                        {row.countedItems} / {row.totalItems} Barang
                      </div>
                      <div className="text-xs text-[#98989D]">
                        {row.varianceItems} berselisih
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(row.status)}`}
                      >
                        {STOK_OPNAME_STATUS_LABELS[row.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      <div className="text-white">{row.dibuatOlehUsername}</div>
                      <div>
                        {new Date(row.createdAt).toLocaleString("id-ID")}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/inventaris/opname/${row.id}`}
                        className="inline-flex items-center rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-xs font-medium text-white transition hover:border-[#00E5FF]/50"
                      >
                        {row.status === "DRAFT" ? "Lanjutkan Hitung" : "Detail"}
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Menampilkan {items.length} dari {total} sesi
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => void fetchList(page - 1)}
              className="rounded border border-[#2C2C2E] px-2.5 py-1 text-white disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <span>
              Halaman {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => void fetchList(page + 1)}
              className="rounded border border-[#2C2C2E] px-2.5 py-1 text-white disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      {/* Create Draft Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-3">
              <h2 className="text-lg font-semibold text-white">
                Buat Sesi Stok Opname Baru
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-4">
              {createError && (
                <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3 py-2 text-sm text-[#FF453A]">
                  {createError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#98989D]">
                  Gudang <span className="text-[#FF453A]">*</span>
                </label>
                <select
                  required
                  value={createGudangId}
                  onChange={(e) => setCreateGudangId(e.target.value)}
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                >
                  <option value="">Pilih Gudang</option>
                  {gudangList.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.kode} — {g.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#98989D]">
                    Zona Gudang (Opsional)
                  </label>
                  <select
                    value={createZonaId}
                    onChange={(e) => setCreateZonaId(e.target.value)}
                    disabled={loadingZona || zonaOptions.length === 0}
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-50"
                  >
                    <option value="">
                      {loadingZona ? "Memuat zona..." : "Semua Zona"}
                    </option>
                    {zonaOptions.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.kodeZona} — {z.namaZona}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#98989D]">
                    Kategori (Opsional)
                  </label>
                  <select
                    value={createKategoriId}
                    onChange={(e) => setCreateKategoriId(e.target.value)}
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  >
                    <option value="">Semua Kategori</option>
                    {kategoriList.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#98989D]">
                  Catatan Sesi (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={createNotes}
                  onChange={(e) => setCreateNotes(e.target.value)}
                  placeholder="Contoh: Stok Opname rutin akhir bulan"
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <p className="text-xs text-[#98989D]">
                Sistem akan menerbitkan Nomor Dokumen OPN secara otomatis dan
                mengambil snapshot Sisa Stok tanpa menghentikan Mutasi Stok
                gudang.
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:bg-[#252525] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#00E5FF]/90 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Buat Draf Opname
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
