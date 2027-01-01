"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatUiIdr,
  formatUiNumber,
  ReportErrorBanner,
  ReportExportButtons,
  ReportFilterBar,
  ReportKpiGrid,
  ReportPageHeader,
  ReportPaginationBar,
} from "@/components/reports/report-shell";
import { formatUnitCostIdr } from "@/lib/valuasi-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface LookupOption {
  id: number;
  name: string;
}

interface ValuasiRow {
  gudangId: number;
  gudangLabel: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  sisaStok: string;
  biayaRataRata: string;
  nilaiPersediaan: string;
  isCostUnset: boolean;
  statusBiaya: "Biaya Belum Diatur" | "Terhitung" | "Stok Kosong";
}

export function ValuasiStokReportClient({
  warehouses,
  categories,
  brands,
  todayWib,
  canExport,
}: {
  warehouses: WarehouseOption[];
  categories: LookupOption[];
  brands: LookupOption[];
  todayWib: string;
  canExport: boolean;
}) {
  const [asOfDate, setAsOfDate] = useState<string>(todayWib);
  const [gudangId, setGudangId] = useState<string>("");
  const [kategoriId, setKategoriId] = useState<string>("");
  const [merekId, setMerekId] = useState<string>("");
  const [onlyUnsetCost, setOnlyUnsetCost] = useState<boolean>(false);
  const [q, setQ] = useState<string>("");
  const [page, setPage] = useState<number>(1);

  const [asOfMode, setAsOfMode] = useState<"live" | "historical">("live");
  const [items, setItems] = useState<ValuasiRow[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [summary, setSummary] = useState({
    totalBaris: 0,
    totalSisaStok: "0.00",
    totalValuasiIdr: "0.00",
    jumlahBiayaBelumDiatur: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (asOfDate) sp.set("asOfDate", asOfDate);
      if (gudangId) sp.set("gudangId", gudangId);
      if (kategoriId) sp.set("kategoriId", kategoriId);
      if (merekId) sp.set("merekId", merekId);
      if (onlyUnsetCost) sp.set("onlyUnsetCost", "true");
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [asOfDate, gudangId, kategoriId, merekId, onlyUnsetCost, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/valuasi-stok?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Valuasi Stok.");
        return;
      }
      setAsOfMode(data.asOfMode === "historical" ? "historical" : "live");
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalBaris: 0,
          totalSisaStok: "0.00",
          totalValuasiIdr: "0.00",
          jumlahBiayaBelumDiatur: 0,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Valuasi Stok.");
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const buildExportUrl = (format: "csv" | "xlsx" | "pdf") => {
    const sp = buildParams(false);
    sp.set("format", format);
    return `/api/laporan/valuasi-stok?${sp.toString()}`;
  };

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Valuasi Stok"
        description="Nilai persediaan per Gudang dan Barang berdasarkan Biaya Rata-Rata Satuan (MWA), mendukung Tanggal Acuan historis."
        actions={
          <ReportExportButtons
            canExport={canExport}
            buildExportUrl={buildExportUrl}
            onError={setError}
          />
        }
      />

      <ReportErrorBanner message={error} />

      <ReportKpiGrid
        items={[
          {
            label: "Total Valuasi Stok",
            value: formatUiIdr(summary.totalValuasiIdr),
            tone: "accent",
            hint:
              asOfMode === "historical"
                ? `Snapshot historis per ${asOfDate} WIB`
                : `Data terkini per ${asOfDate} WIB`,
          },
          {
            label: "Total Baris (Gudang × Barang)",
            value: summary.totalBaris.toLocaleString("id-ID"),
          },
          {
            label: "Total Sisa Stok",
            value: formatUiNumber(summary.totalSisaStok),
          },
          {
            label: "Biaya Belum Diatur",
            value: summary.jumlahBiayaBelumDiatur.toLocaleString("id-ID"),
            tone: summary.jumlahBiayaBelumDiatur > 0 ? "warning" : "positive",
            hint: "Sisa Stok > 0 dengan Biaya Rata-Rata Rp 0",
          },
        ]}
      />

      <ReportFilterBar>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <label className="flex flex-col gap-1 text-xs text-[#98989D]">
              <span>Tanggal Acuan (WIB)</span>
              <input
                type="date"
                aria-label="Tanggal Acuan"
                max={todayWib}
                value={asOfDate}
                onChange={(e) => {
                  setAsOfDate(e.target.value || todayWib);
                  setPage(1);
                }}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-[#98989D]">
              <span>Gudang</span>
              <select
                aria-label="Filter Gudang"
                value={gudangId}
                onChange={(e) => {
                  setGudangId(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
              >
                <option value="">Semua Gudang</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.kodeGudang} — {w.namaGudang}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-[#98989D]">
              <span>Kategori</span>
              <select
                aria-label="Filter Kategori"
                value={kategoriId}
                onChange={(e) => {
                  setKategoriId(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
              >
                <option value="">Semua Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-[#98989D]">
              <span>Merek</span>
              <select
                aria-label="Filter Merek"
                value={merekId}
                onChange={(e) => {
                  setMerekId(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
              >
                <option value="">Semua Merek</option>
                {brands.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-[#98989D] lg:col-span-2">
              <span>Cari Barang</span>
              <input
                type="search"
                aria-label="Cari SKU atau Nama Barang"
                placeholder="Cari Kode SKU atau Nama Barang..."
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white placeholder-[#6E6E73]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#E5E5EA]">
              <input
                type="checkbox"
                checked={onlyUnsetCost}
                onChange={(e) => {
                  setOnlyUnsetCost(e.target.checked);
                  setPage(1);
                }}
                className="h-3.5 w-3.5 rounded border-[#3A3A3C] bg-[#121212] accent-[#00E5FF]"
              />
              <span>Hanya tampilkan Biaya Belum Diatur (Sisa Stok &gt; 0, Biaya Rp 0)</span>
            </label>
            {asOfDate !== todayWib ? (
              <button
                type="button"
                onClick={() => {
                  setAsOfDate(todayWib);
                  setPage(1);
                }}
                className="text-xs font-medium text-[#00E5FF] hover:underline"
              >
                Kembali ke Hari Ini ({todayWib})
              </button>
            ) : null}
          </div>
        </div>
      </ReportFilterBar>

      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-xs">
            <thead className="bg-[#181818] text-[#98989D]">
              <tr>
                <th className="px-4 py-3 font-medium">Gudang</th>
                <th className="px-4 py-3 font-medium">Kode SKU</th>
                <th className="px-4 py-3 font-medium">Nama Barang</th>
                <th className="px-4 py-3 font-medium">Kategori / Merek</th>
                <th className="px-4 py-3 text-right font-medium">Sisa Stok</th>
                <th className="px-4 py-3 text-right font-medium">
                  Biaya Rata-Rata Satuan (IDR)
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  Valuasi Stok (IDR)
                </th>
                <th className="px-4 py-3 font-medium">Status Biaya</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E] text-[#E5E5EA]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#98989D]">
                    Memuat Laporan Valuasi Stok...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#98989D]">
                    Tidak ada data valuasi yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={`${row.gudangId}-${row.barangId}`}
                    className="hover:bg-[#252525]/60"
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-[#E5E5EA]">
                      {row.gudangLabel}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#00E5FF]">
                      {row.kodeSku}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      {row.namaBarang}
                    </td>
                    <td className="px-4 py-3 text-[#98989D]">
                      {row.kategoriName ?? "—"}
                      {row.merekName ? ` · ${row.merekName}` : ""}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatUiNumber(row.sisaStok)} {row.satuanName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatUnitCostIdr(row.biayaRataRata)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-white">
                      {formatUiIdr(row.nilaiPersediaan)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {row.isCostUnset ? (
                        <span className="inline-flex rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                          Biaya Belum Diatur
                        </span>
                      ) : row.statusBiaya === "Stok Kosong" ? (
                        <span className="inline-flex rounded-full border border-zinc-500/40 bg-zinc-500/15 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
                          Stok Kosong
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#32D74B]">
                          Terhitung
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <ReportPaginationBar
          page={page}
          totalPages={totalPages}
          total={total}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
