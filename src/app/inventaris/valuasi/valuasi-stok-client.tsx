"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  formatIdrCurrency,
  formatUnitCostIdr,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
  formatCentsBigIntToDecimal,
  type ValuasiGlobalRow,
  type ValuasiPerGudangRow,
  type ValuasiSummary,
} from "@/lib/valuasi-stok-constants";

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

interface ValuasiStokClientProps {
  warehouses: WarehouseOption[];
  categories: LookupOption[];
  brands: LookupOption[];
  canManage: boolean;
}

interface RevaluasiTarget {
  gudangId: number;
  kodeGudang: string;
  namaGudang: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  sisaStok: string;
  biayaRataRata: string;
  nilaiPersediaan: string;
}

const EMPTY_SUMMARY: ValuasiSummary = {
  totalNilaiPersediaan: "0.00",
  totalBarangBernilai: 0,
  totalBiayaBelumDiatur: 0,
  totalUnitStok: "0.00",
};

export function ValuasiStokClient({
  warehouses,
  categories,
  brands,
  canManage,
}: ValuasiStokClientProps) {
  const [gudangId, setGudangId] = useState<string>("all");
  const [asOf, setAsOf] = useState<string>("");
  const [kategoriId, setKategoriId] = useState<string>("");
  const [merekId, setMerekId] = useState<string>("");
  const [onlyUnsetCost, setOnlyUnsetCost] = useState<boolean>(false);
  const [q, setQ] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [total, setTotal] = useState<number>(0);

  const [mode, setMode] = useState<"global" | "per_gudang">("global");
  const [summary, setSummary] = useState<ValuasiSummary>(EMPTY_SUMMARY);
  const [globalRows, setGlobalRows] = useState<ValuasiGlobalRow[]>([]);
  const [perGudangRows, setPerGudangRows] = useState<ValuasiPerGudangRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Revaluasi Biaya modal state
  const [revalTarget, setRevalTarget] = useState<RevaluasiTarget | null>(null);
  const [newUnitCost, setNewUnitCost] = useState<string>("");
  const [revalNote, setRevalNote] = useState<string>("");
  const [revalSubmitting, setRevalSubmitting] = useState<boolean>(false);
  const [revalError, setRevalError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (gudangId !== "all") params.set("gudangId", gudangId);
      if (asOf) params.set("asOf", asOf);
      if (kategoriId) params.set("kategoriId", kategoriId);
      if (merekId) params.set("merekId", merekId);
      if (onlyUnsetCost) params.set("onlyUnsetCost", "true");
      if (q.trim()) params.set("q", q.trim());
      params.set("page", String(page));

      const res = await fetch(`/api/valuasi-stok?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat data Valuasi Stok.");
        return;
      }

      setMode(data.mode);
      setSummary(data.summary ?? EMPTY_SUMMARY);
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
  }, [gudangId, asOf, kategoriId, merekId, onlyUnsetCost, q, page]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  function openRevaluasiModal(target: RevaluasiTarget) {
    setRevalTarget(target);
    setNewUnitCost(
      Number(target.biayaRataRata) > 0 ? target.biayaRataRata : ""
    );
    setRevalNote("");
    setRevalError(null);
    setError(null);
    setSuccess(null);
  }

  async function handleRevaluasiSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!revalTarget) return;
    setRevalError(null);
    setRevalSubmitting(true);

    try {
      const res = await fetch("/api/valuasi-stok/revaluasi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gudangId: revalTarget.gudangId,
          barangId: revalTarget.barangId,
          newUnitCost: newUnitCost.trim(),
          note: revalNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRevalError(data.error ?? "Gagal memproses Revaluasi Biaya.");
        return;
      }

      setSuccess(
        `Revaluasi Biaya [${revalTarget.kodeSku}] di ${revalTarget.namaGudang} berhasil disimpan. Valuasi Stok terbaru: ${formatIdrCurrency(data.stokGudang.nilaiPersediaan)}.`
      );
      setRevalTarget(null);
      setNewUnitCost("");
      setRevalNote("");
      await fetchData();
    } catch {
      setRevalError("Terjadi kesalahan jaringan saat memproses Revaluasi Biaya.");
    } finally {
      setRevalSubmitting(false);
    }
  }

  const revalPreview = (() => {
    if (!revalTarget) return null;
    const trimmed = newUnitCost.trim();
    if (!trimmed || !/^\d+(\.\d{1,4})?$/.test(trimmed)) return null;
    const qtyCents = parseDecimalToCentsBigInt(revalTarget.sisaStok);
    const nextMicro = parseUnitCostToMicro(trimmed);
    const nextValCents = mulQtyAndUnitCostToValueCents(qtyCents, nextMicro);
    const oldValCents = parseDecimalToCentsBigInt(revalTarget.nilaiPersediaan);
    const deltaCents = nextValCents - oldValCents;
    return {
      newTotalValue: formatCentsBigIntToDecimal(nextValCents),
      deltaValue: formatCentsBigIntToDecimal(deltaCents),
      isPositive: deltaCents > 0n,
      isNegative: deltaCents < 0n,
    };
  })();

  function resetFilters() {
    setGudangId("all");
    setAsOf("");
    setKategoriId("");
    setMerekId("");
    setOnlyUnsetCost(false);
    setQ("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Valuasi Stok</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Pantau Biaya Rata-Rata Satuan (MWA) dan total Valuasi Stok per Gudang
            maupun agregasi global, termasuk snapshot historis pada tanggal tertentu.
          </p>
        </div>
        {asOf && (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1 text-xs font-medium text-[#00E5FF]">
            Snapshot Historis per {asOf}
          </span>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs font-medium text-[#98989D]">
            Total Valuasi Stok (IDR)
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-[#00E5FF]">
            {formatIdrCurrency(summary.totalNilaiPersediaan)}
          </div>
          <div className="mt-1 text-xs text-[#98989D]">
            {mode === "global" ? "Agregasi seluruh Gudang" : "Khusus Gudang terpilih"}
          </div>
        </div>

        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs font-medium text-[#98989D]">
            Total Sisa Stok
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-white">
            {Number(summary.totalUnitStok).toLocaleString("id-ID", {
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="mt-1 text-xs text-[#98989D]">
            {summary.totalBarangBernilai} Barang bernilai &gt; Rp 0
          </div>
        </div>

        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs font-medium text-[#98989D]">
            Biaya Belum Diatur
          </div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              summary.totalBiayaBelumDiatur > 0
                ? "text-[#FF9F0A]"
                : "text-[#32D74B]"
            }`}
          >
            {summary.totalBiayaBelumDiatur}
          </div>
          <div className="mt-1 text-xs text-[#98989D]">
            Barang dengan Sisa Stok &gt; 0 &amp; biaya Rp 0
          </div>
        </div>

        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs font-medium text-[#98989D]">
            Metode Valuasi
          </div>
          <div className="mt-2 text-base font-semibold text-white">
            MWA per Gudang
          </div>
          <div className="mt-1 text-xs text-[#98989D]">
            Moving Weighted Average (4 desimal)
          </div>
        </div>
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

      {/* Filter Toolbar */}
      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label
              htmlFor="valuasi-search"
              className="block text-xs font-medium text-[#98989D]"
            >
              Cari Barang (SKU / Nama)
            </label>
            <input
              id="valuasi-search"
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Ketik kode SKU atau nama Barang..."
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="valuasi-gudang"
              className="block text-xs font-medium text-[#98989D]"
            >
              Gudang
            </label>
            <select
              id="valuasi-gudang"
              value={gudangId}
              onChange={(e) => {
                setGudangId(e.target.value);
                setPage(1);
              }}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="all">Semua Gudang (Global)</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  [{w.kodeGudang}] {w.namaGudang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="valuasi-asof"
              className="block text-xs font-medium text-[#98989D]"
            >
              Per Tanggal (Historis)
            </label>
            <input
              id="valuasi-asof"
              type="date"
              value={asOf}
              onChange={(e) => {
                setAsOf(e.target.value);
                setPage(1);
              }}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="valuasi-kategori"
              className="block text-xs font-medium text-[#98989D]"
            >
              Kategori
            </label>
            <select
              id="valuasi-kategori"
              value={kategoriId}
              onChange={(e) => {
                setKategoriId(e.target.value);
                setPage(1);
              }}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="valuasi-merek"
              className="block text-xs font-medium text-[#98989D]"
            >
              Merek
            </label>
            <select
              id="valuasi-merek"
              value={merekId}
              onChange={(e) => {
                setMerekId(e.target.value);
                setPage(1);
              }}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Merek</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#2C2C2E] pt-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-white">
            <input
              type="checkbox"
              checked={onlyUnsetCost}
              onChange={(e) => {
                setOnlyUnsetCost(e.target.checked);
                setPage(1);
              }}
              className="h-4 w-4 rounded border-[#2C2C2E] bg-[#121212] text-[#00E5FF] focus:ring-[#00E5FF]"
            />
            <span>Hanya tampilkan &ldquo;Biaya Belum Diatur&rdquo;</span>
          </label>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#252525]"
          >
            Reset Filter
          </button>
        </div>
      </section>

      {/* Valuation Table */}
      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#98989D]">
            Memuat data Valuasi Stok...
          </div>
        ) : (mode === "global" ? globalRows.length : perGudangRows.length) ===
          0 ? (
          <div className="p-8 text-center text-sm text-[#98989D]">
            Tidak ada data Barang yang sesuai dengan filter Valuasi Stok.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
                <thead className="bg-[#121212] text-xs font-medium text-[#98989D]">
                  <tr>
                    <th className="px-4 py-3">Barang</th>
                    <th className="px-4 py-3">Kategori / Merek</th>
                    <th className="px-4 py-3 text-right">Sisa Stok</th>
                    <th className="px-4 py-3 text-right">
                      Biaya Rata-Rata Satuan
                    </th>
                    <th className="px-4 py-3 text-right">Valuasi Stok</th>
                    {mode === "global" ? (
                      <th className="px-4 py-3">Rincian per Gudang</th>
                    ) : (
                      canManage && (
                        <th className="px-4 py-3 text-right">Aksi</th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2C2C2E] bg-[#1E1E1E]">
                  {mode === "global"
                    ? globalRows.map((row) => (
                        <tr
                          key={row.barangId}
                          className="transition-colors hover:bg-[#252525]"
                        >
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-white">
                                {row.namaBarang}
                              </span>
                              {row.isCostUnset && (
                                <span className="inline-flex rounded border border-[#FF9F0A]/40 bg-[#FF9F0A]/15 px-2 py-0.5 text-[11px] font-medium text-[#FF9F0A]">
                                  Biaya Belum Diatur
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-xs text-[#98989D]">
                              {row.kodeSku}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#98989D]">
                            <div>{row.kategoriName ?? "—"}</div>
                            <div>{row.merekName ?? "—"}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-white">
                            {row.sisaStok} {row.satuanName}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-white">
                            {formatUnitCostIdr(row.biayaRataRata)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#00E5FF]">
                            {formatIdrCurrency(row.nilaiPersediaan)}
                          </td>
                          <td className="px-4 py-3">
                            {row.warehouses.length === 0 ? (
                              <span className="text-xs text-[#98989D]">
                                Tidak ada stok aktif
                              </span>
                            ) : (
                              <div className="space-y-1.5">
                                {row.warehouses.map((w) => (
                                  <div
                                    key={w.gudangId}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-xs"
                                  >
                                    <div>
                                      <span className="font-medium text-white">
                                        {w.namaGudang}
                                      </span>
                                      <span className="ml-2 font-mono text-[#98989D]">
                                        {w.sisaStok} {row.satuanName} ×{" "}
                                        {formatUnitCostIdr(w.biayaRataRata)}
                                      </span>
                                      {w.isCostUnset && (
                                        <span className="ml-2 inline-flex rounded border border-[#FF9F0A]/40 bg-[#FF9F0A]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#FF9F0A]">
                                          Biaya Belum Diatur
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono font-medium text-white">
                                        {formatIdrCurrency(w.nilaiPersediaan)}
                                      </span>
                                      {canManage &&
                                        !asOf &&
                                        Number(w.sisaStok) > 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openRevaluasiModal({
                                                gudangId: w.gudangId,
                                                kodeGudang: w.kodeGudang,
                                                namaGudang: w.namaGudang,
                                                barangId: row.barangId,
                                                kodeSku: row.kodeSku,
                                                namaBarang: row.namaBarang,
                                                satuanName: row.satuanName,
                                                sisaStok: w.sisaStok,
                                                biayaRataRata: w.biayaRataRata,
                                                nilaiPersediaan:
                                                  w.nilaiPersediaan,
                                              })
                                            }
                                            className="rounded border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2 py-0.5 text-[11px] font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
                                          >
                                            Revaluasi Biaya
                                          </button>
                                        )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    : perGudangRows.map((row) => (
                        <tr
                          key={`${row.gudangId}-${row.barangId}`}
                          className="transition-colors hover:bg-[#252525]"
                        >
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-white">
                                {row.namaBarang}
                              </span>
                              {row.isCostUnset && (
                                <span className="inline-flex rounded border border-[#FF9F0A]/40 bg-[#FF9F0A]/15 px-2 py-0.5 text-[11px] font-medium text-[#FF9F0A]">
                                  Biaya Belum Diatur
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-xs text-[#98989D]">
                              {row.kodeSku}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#98989D]">
                            <div>{row.kategoriName ?? "—"}</div>
                            <div>{row.merekName ?? "—"}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-white">
                            {row.sisaStok} {row.satuanName}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-white">
                            {formatUnitCostIdr(row.biayaRataRata)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#00E5FF]">
                            {formatIdrCurrency(row.nilaiPersediaan)}
                          </td>
                          {canManage && (
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {!asOf && Number(row.sisaStok) > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openRevaluasiModal({
                                      gudangId: row.gudangId,
                                      kodeGudang: row.kodeGudang,
                                      namaGudang: row.namaGudang,
                                      barangId: row.barangId,
                                      kodeSku: row.kodeSku,
                                      namaBarang: row.namaBarang,
                                      satuanName: row.satuanName,
                                      sisaStok: row.sisaStok,
                                      biayaRataRata: row.biayaRataRata,
                                      nilaiPersediaan: row.nilaiPersediaan,
                                    })
                                  }
                                  className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
                                >
                                  Revaluasi Biaya
                                </button>
                              ) : (
                                <span className="text-xs text-[#98989D]">—</span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2C2C2E] px-5 py-3 text-xs text-[#98989D]">
              <div>
                Halaman <span className="font-semibold text-white">{page}</span>{" "}
                dari{" "}
                <span className="font-semibold text-white">{totalPages}</span> (
                {total} Barang)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 font-medium text-white hover:bg-[#252525] disabled:opacity-50"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 font-medium text-white hover:bg-[#252525] disabled:opacity-50"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Revaluasi Biaya Modal (only rendered for valuasi_stok:manage) */}
      {canManage && revalTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="revaluasi-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-xl">
            <h2
              id="revaluasi-modal-title"
              className="text-lg font-semibold text-white"
            >
              Revaluasi Biaya
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Ubah Biaya Rata-Rata Satuan tanpa mengubah Sisa Stok. Aksi ini
              dicatat sebagai entri REVALUASI imutabel di Mutasi Stok.
            </p>

            <div className="mt-4 rounded-xl border border-[#2C2C2E] bg-[#121212] p-3 text-xs">
              <div className="flex justify-between py-1">
                <span className="text-[#98989D]">Barang</span>
                <span className="font-medium text-white">
                  [{revalTarget.kodeSku}] {revalTarget.namaBarang}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#98989D]">Gudang</span>
                <span className="font-medium text-white">
                  [{revalTarget.kodeGudang}] {revalTarget.namaGudang}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#98989D]">Sisa Stok Saat Ini</span>
                <span className="font-mono font-medium text-white">
                  {revalTarget.sisaStok} {revalTarget.satuanName}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#98989D]">
                  Biaya Rata-Rata Satuan Saat Ini
                </span>
                <span className="font-mono font-medium text-white">
                  {formatUnitCostIdr(revalTarget.biayaRataRata)}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#98989D]">Valuasi Stok Saat Ini</span>
                <span className="font-mono font-medium text-[#00E5FF]">
                  {formatIdrCurrency(revalTarget.nilaiPersediaan)}
                </span>
              </div>
            </div>

            <form onSubmit={handleRevaluasiSubmit} className="mt-4 space-y-4">
              {revalError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-3 py-2 text-xs text-rose-200"
                >
                  {revalError}
                </div>
              )}

              <div>
                <label
                  htmlFor="reval-new-unit-cost"
                  className="block text-sm font-medium text-white"
                >
                  Biaya Rata-Rata Satuan Baru (IDR)
                </label>
                <input
                  id="reval-new-unit-cost"
                  type="text"
                  inputMode="decimal"
                  required
                  value={newUnitCost}
                  onChange={(e) => setNewUnitCost(e.target.value)}
                  placeholder="Contoh: 15000 atau 12500.5000"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
                {revalPreview && (
                  <p className="mt-1.5 text-xs text-[#98989D]">
                    Valuasi Stok Baru:{" "}
                    <span className="font-mono font-semibold text-[#00E5FF]">
                      {formatIdrCurrency(revalPreview.newTotalValue)}
                    </span>{" "}
                    (Selisih:{" "}
                    <span
                      className={`font-mono font-semibold ${
                        revalPreview.isPositive
                          ? "text-[#32D74B]"
                          : revalPreview.isNegative
                            ? "text-[#FF453A]"
                            : "text-white"
                      }`}
                    >
                      {revalPreview.isPositive ? "+" : ""}
                      {formatIdrCurrency(revalPreview.deltaValue)}
                    </span>
                    )
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reval-note"
                  className="block text-sm font-medium text-white"
                >
                  Catatan Alasan (Wajib)
                </label>
                <textarea
                  id="reval-note"
                  rows={3}
                  required
                  maxLength={500}
                  value={revalNote}
                  onChange={(e) => setRevalNote(e.target.value)}
                  placeholder="Contoh: Penetapan biaya awal stok pasca migrasi v1"
                  className="mt-1.5 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setRevalTarget(null);
                    setRevalError(null);
                  }}
                  className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-4 py-2 text-sm font-medium text-white hover:bg-[#252525]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={revalSubmitting}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {revalSubmitting ? "Menyimpan..." : "Simpan Revaluasi Biaya"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
