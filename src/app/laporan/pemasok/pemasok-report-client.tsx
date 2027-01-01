"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatUiIdr,
  ReportErrorBanner,
  ReportExportButtons,
  ReportFilterBar,
  ReportKpiGrid,
  ReportPageHeader,
  ReportPaginationBar,
} from "@/components/reports/report-shell";
import {
  formatRatePercent,
  type KinerjaPemasokRow,
} from "@/lib/kinerja-pemasok-constants";

export function PemasokReportClient({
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

  const [items, setItems] = useState<KinerjaPemasokRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState({
    totalPemasok: 0,
    totalPoAktifSelesai: 0,
    totalNilaiPembelianIdr: "0.00",
    rataRataOnTimePersen: null as number | null,
    rataRataFulfillmentPersen: null as number | null,
    rataRataReturPersen: null as number | null,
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
        `/api/laporan/pemasok?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Pemasok.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalPemasok: 0,
          totalPoAktifSelesai: 0,
          totalNilaiPembelianIdr: "0.00",
          rataRataOnTimePersen: null,
          rataRataFulfillmentPersen: null,
          rataRataReturPersen: null,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Pemasok.");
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
    return `/api/laporan/pemasok?${sp.toString()}`;
  };

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Pemasok"
        description="Evaluasi kinerja lintas Pemasok berdasarkan ketepatan waktu, pemenuhan PO, tingkat retur, dan nilai pembelian."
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
            label: "Total Pembelian PO",
            value: formatUiIdr(summary.totalNilaiPembelianIdr),
            tone: "accent",
            hint: `${summary.totalPemasok.toLocaleString("id-ID")} Pemasok · ${summary.totalPoAktifSelesai.toLocaleString("id-ID")} PO`,
          },
          {
            label: "Ketepatan Waktu Pengiriman",
            value: formatRatePercent(summary.rataRataOnTimePersen),
            tone: "positive",
          },
          {
            label: "Tingkat Pemenuhan PO",
            value: formatRatePercent(summary.rataRataFulfillmentPersen),
          },
          {
            label: "Tingkat Retur",
            value: formatRatePercent(summary.rataRataReturPersen),
            tone:
              summary.rataRataReturPersen !== null &&
              summary.rataRataReturPersen > 5
                ? "warning"
                : "default",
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
            <span>Cari Pemasok</span>
            <input
              type="search"
              aria-label="Cari Kode atau Nama Pemasok"
              placeholder="Cari Kode atau Nama Pemasok..."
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
                <th className="px-4 py-3 font-medium">Kode Pemasok</th>
                <th className="px-4 py-3 font-medium">Nama Pemasok</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">PO Aktif/Selesai</th>
                <th className="px-4 py-3 text-right font-medium">Total Pembelian</th>
                <th className="px-4 py-3 text-right font-medium">Ketepatan Waktu</th>
                <th className="px-4 py-3 text-right font-medium">Pemenuhan</th>
                <th className="px-4 py-3 text-right font-medium">Tingkat Retur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E] text-[#E5E5EA]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#98989D]">
                    Memuat Laporan Pemasok...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#98989D]">
                    Tidak ada data Pemasok yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.pemasokId} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#00E5FF]">
                      {row.kodePemasok}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      {row.namaPemasok}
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
                      {row.activeCompletedPoCount.toLocaleString("id-ID")}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-white">
                      {formatUiIdr(row.totalPoValueIdr)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatRatePercent(row.onTimeDeliveryRate)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatRatePercent(row.fulfillmentRate)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatRatePercent(row.returnRate)}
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
