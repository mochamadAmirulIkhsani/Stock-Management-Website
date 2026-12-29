"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
}

interface LookupOption {
  id: number;
  name: string;
}

interface LokasiOption {
  id: number;
  kodeLokasi: string;
  namaLokasi: string;
}

interface GlobalWarehouseBreakdown {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  sisaStok: string;
  stokMinimum: string | null;
  lokasiId: number | null;
  kodeLokasi: string | null;
  namaLokasi: string | null;
  isGudangLowStock: boolean;
}

interface GlobalStokRow {
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  globalSisaStok: string;
  globalStokMinimum: string;
  isGlobalLowStock: boolean;
  hasWarehouseLowStock: boolean;
  isLowStock: boolean;
  warehouses: GlobalWarehouseBreakdown[];
}

interface PerGudangStokRow {
  gudangId: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  sisaStok: string;
  stokMinimum: string | null;
  globalSisaStok: string;
  globalStokMinimum: string;
  lokasiId: number | null;
  kodeLokasi: string | null;
  namaLokasi: string | null;
  isGudangLowStock: boolean;
  isGlobalLowStock: boolean;
  isLowStock: boolean;
}

interface SisaStokClientProps {
  warehouses: WarehouseOption[];
  categories: LookupOption[];
  canEditPlacement: boolean;
}

export function SisaStokClient({
  warehouses,
  categories,
  canEditPlacement,
}: SisaStokClientProps) {
  const [gudangId, setGudangId] = useState<string>("all");
  const [kategoriId, setKategoriId] = useState<string>("");
  const [merekId, setMerekId] = useState<string>("");
  const [status, setStatus] = useState<string>("semua");
  const [q, setQ] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [total, setTotal] = useState<number>(0);

  const [merekOptions, setMerekOptions] = useState<LookupOption[]>([]);
  const [mode, setMode] = useState<"global" | "per_gudang">("global");
  const [globalRows, setGlobalRows] = useState<GlobalStokRow[]>([]);
  const [perGudangRows, setPerGudangRows] = useState<PerGudangStokRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Edit placement modal (lokasiId & stokMinimum per gudang)
  const [editTarget, setEditTarget] = useState<{
    gudangId: number;
    barangId: number;
    kodeSku: string;
    namaBarang: string;
    lokasiId: number | null;
    stokMinimum: string | null;
  } | null>(null);
  const [lokasiOptions, setLokasiOptions] = useState<LokasiOption[]>([]);
  const [editLokasiId, setEditLokasiId] = useState<string>("");
  const [editStokMin, setEditStokMin] = useState<string>("");
  const [saving, setSaving] = useState(false);

  // Load optional Merek lookup if M2.2 endpoint is available
  useEffect(() => {
    fetch("/api/lookups/merek")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.items)) {
          setMerekOptions(data.items);
        }
      })
      .catch(() => {});
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (gudangId !== "all") params.set("gudangId", gudangId);
      if (kategoriId) params.set("kategoriId", kategoriId);
      if (merekId) params.set("merekId", merekId);
      if (status !== "semua") params.set("status", status);
      if (q.trim()) params.set("q", q.trim());
      params.set("page", String(page));

      const res = await fetch(`/api/stok-gudang?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat ringkasan sisa stok.");
        return;
      }

      setMode(data.mode);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
      if (data.mode === "per_gudang") {
        setPerGudangRows(data.items ?? []);
      } else {
        setGlobalRows(data.items ?? []);
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [gudangId, kategoriId, merekId, status, q, page]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  async function openEditModal(target: {
    gudangId: number;
    barangId: number;
    kodeSku: string;
    namaBarang: string;
    lokasiId: number | null;
    stokMinimum: string | null;
  }) {
    setEditTarget(target);
    setEditLokasiId(target.lokasiId ? String(target.lokasiId) : "");
    setEditStokMin(target.stokMinimum ?? "");
    setLokasiOptions([]);
    setError(null);
    try {
      const res = await fetch(`/api/gudang/${target.gudangId}/lokasi`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setLokasiOptions(data.items ?? []);
      }
    } catch {
      // ignore
    }
  }

  async function handleSavePlacement(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(
        `/api/stok-gudang/${editTarget.gudangId}/${editTarget.barangId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            lokasiId: editLokasiId ? Number(editLokasiId) : null,
            stokMinimum: editStokMin.trim() || null,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui lokasi & stok minimum.");
        return;
      }
      setEditTarget(null);
      setSuccess(
        `Lokasi & stok minimum untuk ${editTarget.kodeSku} berhasil diperbarui.`
      );
      await fetchData();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          Ringkasan Sisa Stok
        </h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Pantau Sisa Stok global dan per Gudang, identifikasi stok menipis,
          serta atur Lokasi Gudang utama dan batas minimum per gudang.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="rounded-lg border border-[#32D74B]/40 bg-[#1E1E1E] px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Cari SKU atau nama barang..."
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
        />

        <select
          aria-label="Filter Gudang"
          value={gudangId}
          onChange={(e) => {
            setGudangId(e.target.value);
            setPage(1);
          }}
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="all">Semua Gudang (Global)</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.kodeGudang} — {w.namaGudang}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter Kategori"
          value={kategoriId}
          onChange={(e) => {
            setKategoriId(e.target.value);
            setPage(1);
          }}
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Kategori</option>
          <option value="none">Tanpa Kategori</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>

        {merekOptions.length > 0 && (
          <select
            aria-label="Filter Merek"
            value={merekId}
            onChange={(e) => {
              setMerekId(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Merek</option>
            <option value="none">Tanpa Merek</option>
            {merekOptions.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter Status Stok"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="semua">Semua Status Stok</option>
          <option value="menipis">Stok Menipis</option>
          <option value="habis">Stok Habis (0)</option>
          <option value="aman">Stok Aman</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        {mode === "global" ? (
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3">Kategori</th>
                <th className="px-4 py-3 text-right">Sisa Stok Global</th>
                <th className="px-4 py-3">Rincian Per Gudang</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#98989D]">
                    Memuat data stok...
                  </td>
                </tr>
              ) : globalRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#98989D]">
                    Tidak ada data Sisa Stok yang sesuai filter.
                  </td>
                </tr>
              ) : (
                globalRows.map((row) => (
                  <tr key={row.barangId} className="hover:bg-[#252525]/60">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#00E5FF]">
                        {row.kodeSku}
                      </div>
                      <div className="font-medium text-white">
                        {row.namaBarang}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      {row.kategoriName ?? "—"}
                      {row.merekName ? ` · ${row.merekName}` : ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-semibold text-white">
                        {row.globalSisaStok} {row.satuanName}
                      </div>
                      <div className="text-xs text-[#98989D]">
                        Min global: {row.globalStokMinimum}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {row.warehouses.length === 0 ? (
                        <span className="text-xs text-[#98989D]">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {row.warehouses.map((w) => (
                            <span
                              key={w.gudangId}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${
                                w.isGudangLowStock
                                  ? "border-amber-400/40 bg-amber-500/10 text-amber-300"
                                  : "border-[#2C2C2E] bg-[#121212] text-white"
                              }`}
                            >
                              <span className="font-mono text-[11px] text-[#00E5FF]">
                                {w.kodeGudang}
                              </span>
                              <span>{w.sisaStok}</span>
                              {w.kodeLokasi && (
                                <span className="text-[#98989D]">
                                  ({w.kodeLokasi})
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {Number(row.globalSisaStok) <= 0 ? (
                        <span className="rounded-full border border-[#FF453A]/40 bg-[#FF453A]/15 px-2.5 py-0.5 text-xs text-[#FF453A]">
                          Habis
                        </span>
                      ) : row.isLowStock ? (
                        <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-xs text-amber-300">
                          Menipis
                        </span>
                      ) : (
                        <span className="rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-xs text-[#32D74B]">
                          Aman
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3">Lokasi Gudang</th>
                <th className="px-4 py-3 text-right">Sisa Stok Gudang</th>
                <th className="px-4 py-3 text-right">Min. Per Gudang</th>
                <th className="px-4 py-3">Status</th>
                {canEditPlacement && (
                  <th className="px-4 py-3 text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={canEditPlacement ? 6 : 5}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat data stok...
                  </td>
                </tr>
              ) : perGudangRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={canEditPlacement ? 6 : 5}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada data Sisa Stok yang sesuai filter.
                  </td>
                </tr>
              ) : (
                perGudangRows.map((row) => (
                  <tr key={row.barangId} className="hover:bg-[#252525]/60">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#00E5FF]">
                        {row.kodeSku}
                      </div>
                      <div className="font-medium text-white">
                        {row.namaBarang}
                      </div>
                      <div className="text-xs text-[#98989D]">
                        Global: {row.globalSisaStok} {row.satuanName}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-white">
                      {row.kodeLokasi
                        ? `${row.kodeLokasi} — ${row.namaLokasi}`
                        : "Belum ditetapkan"}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-white">
                      {row.sisaStok} {row.satuanName}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-[#98989D]">
                      {row.stokMinimum ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      {Number(row.sisaStok) <= 0 ? (
                        <span className="rounded-full border border-[#FF453A]/40 bg-[#FF453A]/15 px-2.5 py-0.5 text-xs text-[#FF453A]">
                          Habis
                        </span>
                      ) : row.isLowStock ? (
                        <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-xs text-amber-300">
                          Menipis
                        </span>
                      ) : (
                        <span className="rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-xs text-[#32D74B]">
                          Aman
                        </span>
                      )}
                    </td>
                    {canEditPlacement && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            openEditModal({
                              gudangId: row.gudangId,
                              barangId: row.barangId,
                              kodeSku: row.kodeSku,
                              namaBarang: row.namaBarang,
                              lokasiId: row.lokasiId,
                              stokMinimum: row.stokMinimum,
                            })
                          }
                          className="rounded-md border border-[#2C2C2E] px-2.5 py-1 text-xs text-white hover:bg-[#252525]"
                        >
                          Atur Lokasi / Min
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-[#98989D]">
        <span>Total {total} Barang</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded border border-[#2C2C2E] px-3 py-1.5 text-white disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span>
            Halaman {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded border border-[#2C2C2E] px-3 py-1.5 text-white disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      </div>

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
            <h2 className="text-lg font-semibold text-white">
              Atur Lokasi &amp; Stok Minimum
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              {editTarget.kodeSku} — {editTarget.namaBarang}
            </p>
            <form onSubmit={handleSavePlacement} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#98989D]">
                  Lokasi Gudang Utama (Opsional)
                </label>
                <select
                  value={editLokasiId}
                  onChange={(e) => setEditLokasiId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                >
                  <option value="">Tidak ada lokasi khusus</option>
                  {lokasiOptions.map((l) => (
                    <option key={l.id} value={String(l.id)}>
                      {l.kodeLokasi} — {l.namaLokasi}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#98989D]">
                  Stok Minimum Per Gudang (Opsional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editStokMin}
                  onChange={(e) => setEditStokMin(e.target.value)}
                  placeholder="Kosongkan jika tidak ada ambang khusus"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
