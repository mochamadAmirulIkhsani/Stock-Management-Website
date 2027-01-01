"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatUiNumber,
  ReportErrorBanner,
  ReportExportButtons,
  ReportFilterBar,
  ReportKpiGrid,
  ReportPageHeader,
  ReportPaginationBar,
} from "@/components/reports/report-shell";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface LookupOption {
  id: number;
  name: string;
}

interface SisaStokRow {
  barangId: number;
  gudangId: number | null;
  kodeSku: string;
  namaBarang: string;
  kategoriName: string | null;
  merekName: string | null;
  satuanName: string;
  gudangLabel: string | null;
  sisaStok: string;
  stokMinimum: string;
  status: "Aman" | "Menipis" | "Habis" | "Diarsipkan";
}

function statusBadgeClass(status: SisaStokRow["status"]): string {
  if (status === "Habis") {
    return "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]";
  }
  if (status === "Menipis") {
    return "border-amber-400/40 bg-amber-500/15 text-amber-300";
  }
  if (status === "Diarsipkan") {
    return "border-zinc-500/40 bg-zinc-500/15 text-zinc-400";
  }
  return "border-[#32D74B]/40 bg-[#32D74B]/15 text-[#32D74B]";
}

export function SisaStokReportClient({
  warehouses,
  categories,
  brands,
  canExport,
}: {
  warehouses: WarehouseOption[];
  categories: LookupOption[];
  brands: LookupOption[];
  canExport: boolean;
}) {
  const [mode, setMode] = useState<"per_gudang" | "global">("per_gudang");
  const [gudangId, setGudangId] = useState<string>("");
  const [kategoriId, setKategoriId] = useState<string>("");
  const [merekId, setMerekId] = useState<string>("");
  const [status, setStatus] = useState<string>("semua");
  const [arsip, setArsip] = useState<string>("aktif");
  const [q, setQ] = useState<string>("");
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<SisaStokRow[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [summary, setSummary] = useState({
    totalBaris: 0,
    totalKuantitas: "0.00",
    jumlahMenipis: 0,
    jumlahHabis: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      sp.set("mode", mode);
      if (mode === "per_gudang" && gudangId) sp.set("gudangId", gudangId);
      if (kategoriId) sp.set("kategoriId", kategoriId);
      if (merekId) sp.set("merekId", merekId);
      if (status !== "semua") sp.set("status", status);
      sp.set("arsip", arsip);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [mode, gudangId, kategoriId, merekId, status, arsip, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/sisa-stok?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Sisa Stok.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalBaris: 0,
          totalKuantitas: "0.00",
          jumlahMenipis: 0,
          jumlahHabis: 0,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Sisa Stok.");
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
    return `/api/laporan/sisa-stok?${sp.toString()}`;
  };

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Sisa Stok"
        description="Pantau ketersediaan Barang per Gudang atau Ringkasan Global lengkap dengan status stok minimum."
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
            label: mode === "per_gudang" ? "Total Baris (Gudang × Barang)" : "Total Barang",
            value: summary.totalBaris.toLocaleString("id-ID"),
            tone: "accent",
          },
          {
            label: "Total Sisa Stok",
            value: formatUiNumber(summary.totalKuantitas),
            tone: "default",
          },
          {
            label: "Status Menipis",
            value: summary.jumlahMenipis.toLocaleString("id-ID"),
            tone: "warning",
          },
          {
            label: "Status Habis",
            value: summary.jumlahHabis.toLocaleString("id-ID"),
            tone: "danger",
          },
        ]}
      />

      <ReportFilterBar>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMode("per_gudang");
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                mode === "per_gudang"
                  ? "bg-[#00E5FF] text-[#121212]"
                  : "border border-[#2C2C2E] bg-[#121212] text-[#E5E5EA] hover:border-[#3A3A3C]"
              }`}
            >
              Per Gudang
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("global");
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                mode === "global"
                  ? "bg-[#00E5FF] text-[#121212]"
                  : "border border-[#2C2C2E] bg-[#121212] text-[#E5E5EA] hover:border-[#3A3A3C]"
              }`}
            >
              Ringkasan Global
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {mode === "per_gudang" ? (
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
            ) : null}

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

            <select
              aria-label="Filter Status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="semua">Semua Status</option>
              <option value="aman">Aman</option>
              <option value="menipis">Menipis</option>
              <option value="habis">Habis</option>
              <option value="diarsipkan">Diarsipkan</option>
            </select>

            <select
              aria-label="Filter Arsip"
              value={arsip}
              onChange={(e) => {
                setArsip(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="aktif">Barang Aktif</option>
              <option value="diarsipkan">Hanya Diarsipkan</option>
              <option value="semua">Aktif &amp; Diarsipkan</option>
            </select>

            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari Kode SKU / Nama Barang..."
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white placeholder:text-[#6E6E73]"
            />
          </div>
        </div>
      </ReportFilterBar>

      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-[#98989D]">
              <tr>
                <th className="px-4 py-3 font-medium">Kode SKU</th>
                <th className="px-4 py-3 font-medium">Nama Barang</th>
                <th className="px-4 py-3 font-medium">Kategori</th>
                <th className="px-4 py-3 font-medium">Merek</th>
                <th className="px-4 py-3 font-medium">Satuan</th>
                {mode === "per_gudang" ? (
                  <th className="px-4 py-3 font-medium">Gudang</th>
                ) : null}
                <th className="px-4 py-3 text-right font-medium">Sisa Stok</th>
                <th className="px-4 py-3 text-right font-medium">Stok Minimum</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={mode === "per_gudang" ? 9 : 8}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat data laporan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={mode === "per_gudang" ? 9 : 8}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada data yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={`${row.gudangId ?? "g"}-${row.barangId}`}
                    className="hover:bg-[#252525]/60"
                  >
                    <td className="px-4 py-3 font-mono text-[#00E5FF]">
                      {row.kodeSku}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      {row.namaBarang}
                    </td>
                    <td className="px-4 py-3 text-[#E5E5EA]">
                      {row.kategoriName ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-[#E5E5EA]">
                      {row.merekName ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-[#E5E5EA]">
                      {row.satuanName}
                    </td>
                    {mode === "per_gudang" ? (
                      <td className="px-4 py-3 text-[#E5E5EA]">
                        {row.gudangLabel ?? "—"}
                      </td>
                    ) : null}
                    <td className="px-4 py-3 text-right font-medium text-white">
                      {formatUiNumber(row.sisaStok)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#98989D]">
                      {formatUiNumber(row.stokMinimum)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(row.status)}`}
                      >
                        {row.status}
                      </span>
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
