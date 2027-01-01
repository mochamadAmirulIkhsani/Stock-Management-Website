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

interface PelangganRow {
  pelangganId: number;
  kodePelanggan: string;
  namaPelanggan: string;
  isArchived: boolean;
  jumlahDokumenOut: number;
  totalKuantitasKeluar: string;
  estimasiNilaiPenjualanIdr: string;
  tanggalPengirimanTerakhir: string | null;
}

function formatDateId(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso));
}

export function PelangganReportClient({
  defaultStartDate,
  defaultEndDate,
  canExport,
}: {
  defaultStartDate: string;
  defaultEndDate: string;
  canExport: boolean;
}) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [arsip, setArsip] = useState<"aktif" | "diarsipkan" | "semua">("aktif");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<PelangganRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState({
    totalPelanggan: 0,
    pelangganAktifTransaksi: 0,
    totalDokumenOut: 0,
    totalKuantitasKeluar: "0.00",
    totalEstimasiPenjualanIdr: "0.00",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      sp.set("arsip", arsip);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [startDate, endDate, arsip, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/pelanggan?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Pelanggan.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalPelanggan: 0,
          pelangganAktifTransaksi: 0,
          totalDokumenOut: 0,
          totalKuantitasKeluar: "0.00",
          totalEstimasiPenjualanIdr: "0.00",
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Pelanggan.");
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
    return `/api/laporan/pelanggan?${sp.toString()}`;
  };

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Pelanggan"
        description="Agregasi pengiriman Barang Keluar terposting, kuantitas keluar, estimasi nilai penjualan, dan tanggal pengiriman terakhir per Pelanggan."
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
            label: "Total Estimasi Penjualan",
            value: formatUiIdr(summary.totalEstimasiPenjualanIdr),
            tone: "accent",
          },
          {
            label: "Total Pengiriman (OUT)",
            value: summary.totalDokumenOut.toLocaleString("id-ID"),
            tone: "positive",
            hint: `${summary.pelangganAktifTransaksi.toLocaleString("id-ID")} dari ${summary.totalPelanggan.toLocaleString("id-ID")} Pelanggan aktif pengiriman`,
          },
          {
            label: "Total Kuantitas Keluar",
            value: formatUiNumber(summary.totalKuantitasKeluar),
          },
          {
            label: "Total Pelanggan",
            value: summary.totalPelanggan.toLocaleString("id-ID"),
          },
        ]}
      />

      <ReportFilterBar>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-xs text-[#98989D]">
            <span>Tanggal Mulai (WIB)</span>
            <input
              type="date"
              aria-label="Tanggal Mulai"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-[#98989D]">
            <span>Tanggal Akhir (WIB)</span>
            <input
              type="date"
              aria-label="Tanggal Akhir"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-[#98989D]">
            <span>Status Arsip</span>
            <select
              aria-label="Filter Status Arsip"
              value={arsip}
              onChange={(e) => {
                setArsip(e.target.value as "aktif" | "diarsipkan" | "semua");
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="aktif">Aktif</option>
              <option value="diarsipkan">Diarsipkan</option>
              <option value="semua">Semua</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-[#98989D] lg:col-span-2">
            <span>Cari Pelanggan</span>
            <input
              type="search"
              aria-label="Cari Kode atau Nama Pelanggan"
              placeholder="Cari Kode atau Nama Pelanggan..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white placeholder-[#6E6E73]"
            />
          </label>
        </div>
      </ReportFilterBar>

      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-xs">
            <thead className="bg-[#181818] text-[#98989D]">
              <tr>
                <th className="px-4 py-3 font-medium">Kode Pelanggan</th>
                <th className="px-4 py-3 font-medium">Nama Pelanggan</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">
                  Jumlah Pengiriman (OUT)
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  Total Kuantitas Keluar
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  Estimasi Penjualan
                </th>
                <th className="px-4 py-3 font-medium">Pengiriman Terakhir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E] text-[#E5E5EA]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#98989D]">
                    Memuat Laporan Pelanggan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#98989D]">
                    Tidak ada data Pelanggan yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.pelangganId} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#00E5FF]">
                      {row.kodePelanggan}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      {row.namaPelanggan}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {row.isArchived ? (
                        <span className="inline-flex rounded-full border border-zinc-500/40 bg-zinc-500/15 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
                          Diarsipkan
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#32D74B]">
                          Aktif
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {row.jumlahDokumenOut.toLocaleString("id-ID")}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatUiNumber(row.totalKuantitasKeluar)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-white">
                      {formatUiIdr(row.estimasiNilaiPenjualanIdr)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[#98989D]">
                      {formatDateId(row.tanggalPengirimanTerakhir)}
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
