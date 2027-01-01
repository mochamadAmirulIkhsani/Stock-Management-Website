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
  type ReportKpiItem,
} from "@/components/reports/report-shell";
import {
  BARANG_KELUAR_REASONS,
  BARANG_KELUAR_REASON_LABELS,
  type BarangKeluarReason,
} from "@/lib/barang-keluar-constants";
import { formatRatePercent } from "@/lib/kinerja-pemasok-constants";

interface CustomerOption {
  id: number;
  kodePelanggan: string;
  namaPelanggan: string;
}

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface PenjualanRow {
  id: number;
  documentNumber: string;
  issuedAt: string;
  reason: BarangKeluarReason;
  reasonLabel: string;
  pelangganLabel: string;
  gudangLabel: string;
  totalQuantity: string;
  missingPriceLineCount: number;
  hasMissingPrice: boolean;
  statusHarga: string;
  estimasiPendapatanIdr: string;
  estimasiBiayaValuasiIdr?: string;
  estimasiLabaKotorIdr?: string;
  marginLabaKotorPersen?: number | null;
}

function formatDateId(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso));
}

export function PenjualanReportClient({
  customers,
  warehouses,
  defaultStartDate,
  defaultEndDate,
  canExport,
  includeValuation,
}: {
  customers: CustomerOption[];
  warehouses: WarehouseOption[];
  defaultStartDate: string;
  defaultEndDate: string;
  canExport: boolean;
  includeValuation: boolean;
}) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [reason, setReason] = useState("PENJUALAN");
  const [pelangganId, setPelangganId] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<PenjualanRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<{
    totalDokumen: number;
    totalKuantitas: string;
    totalEstimasiPendapatanIdr: string;
    dokumenDenganHargaKosong: number;
    barisTanpaHarga: number;
    totalEstimasiBiayaValuasiIdr?: string;
    totalEstimasiLabaKotorIdr?: string;
    marginLabaKotorPersen?: number | null;
  }>({
    totalDokumen: 0,
    totalKuantitas: "0.00",
    totalEstimasiPendapatanIdr: "0.00",
    dokumenDenganHargaKosong: 0,
    barisTanpaHarga: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      sp.set("reason", reason);
      if (pelangganId) sp.set("pelangganId", pelangganId);
      if (gudangId) sp.set("gudangId", gudangId);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [startDate, endDate, reason, pelangganId, gudangId, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/penjualan?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Penjualan.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalDokumen: 0,
          totalKuantitas: "0.00",
          totalEstimasiPendapatanIdr: "0.00",
          dokumenDenganHargaKosong: 0,
          barisTanpaHarga: 0,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Penjualan.");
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
    return `/api/laporan/penjualan?${sp.toString()}`;
  };

  const kpiItems: ReportKpiItem[] = [
    {
      label: "Estimasi Pendapatan",
      value: formatUiIdr(summary.totalEstimasiPendapatanIdr),
      tone: "accent",
      hint: `${summary.totalDokumen.toLocaleString("id-ID")} dokumen · ${formatUiNumber(summary.totalKuantitas)} unit`,
    },
    ...(includeValuation
      ? [
          {
            label: "Estimasi Biaya Valuasi",
            value: formatUiIdr(summary.totalEstimasiBiayaValuasiIdr ?? "0.00"),
          },
          {
            label: "Estimasi Laba Kotor",
            value: formatUiIdr(summary.totalEstimasiLabaKotorIdr ?? "0.00"),
            tone:
              Number(summary.totalEstimasiLabaKotorIdr ?? 0) >= 0
                ? ("positive" as const)
                : ("danger" as const),
            hint: `Margin ${formatRatePercent(summary.marginLabaKotorPersen ?? null)}`,
          },
        ]
      : [
          {
            label: "Total Dokumen Terposting",
            value: summary.totalDokumen.toLocaleString("id-ID"),
          },
          {
            label: "Total Kuantitas Keluar",
            value: formatUiNumber(summary.totalKuantitas),
          },
        ]),
    {
      label: "Dokumen Tanpa Harga Lengkap",
      value: summary.dokumenDenganHargaKosong.toLocaleString("id-ID"),
      tone: summary.dokumenDenganHargaKosong > 0 ? "warning" : "positive",
      hint:
        summary.barisTanpaHarga > 0
          ? `${summary.barisTanpaHarga.toLocaleString("id-ID")} baris belum memiliki harga jual`
          : "Semua baris memiliki harga jual",
    },
  ];

  const colSpan = includeValuation ? 10 : 7;

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Penjualan"
        description="Ringkasan dokumen Barang Keluar terposting, estimasi pendapatan, dan margin laba kotor berbasis Biaya Rata-Rata Satuan."
        actions={
          <ReportExportButtons
            canExport={canExport}
            buildExportUrl={buildExportUrl}
            onError={setError}
          />
        }
      />

      <ReportErrorBanner message={error} />

      {summary.dokumenDenganHargaKosong > 0 ? (
        <div
          role="status"
          className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          Perhatian: Terdapat{" "}
          <strong>{summary.dokumenDenganHargaKosong}</strong> dokumen (
          <strong>{summary.barisTanpaHarga}</strong> baris) tanpa harga jual
          satuan. Estimasi pendapatan dan margin laba kotor dapat bernilai lebih
          rendah dari nilai aktual.
        </div>
      ) : null}

      <ReportKpiGrid items={kpiItems} />

      <ReportFilterBar>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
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
            <span>Alasan Pengeluaran</span>
            <select
              aria-label="Filter Alasan Pengeluaran"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="SEMUA">Semua Alasan</option>
              {BARANG_KELUAR_REASONS.map((r) => (
                <option key={r} value={r}>
                  {BARANG_KELUAR_REASON_LABELS[r]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-[#98989D]">
            <span>Pelanggan</span>
            <select
              aria-label="Filter Pelanggan"
              value={pelangganId}
              onChange={(e) => {
                setPelangganId(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Pelanggan</option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.kodePelanggan} — {c.namaPelanggan}
                </option>
              ))}
            </select>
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
            <span>Cari Dokumen</span>
            <input
              type="search"
              aria-label="Cari Nomor Dokumen atau Pelanggan"
              placeholder="Nomor OUT / Pelanggan..."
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
                <th className="px-4 py-3 font-medium">Nomor Dokumen</th>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Pelanggan</th>
                <th className="px-4 py-3 font-medium">Gudang</th>
                <th className="px-4 py-3 text-right font-medium">Kuantitas</th>
                <th className="px-4 py-3 text-right font-medium">
                  Estimasi Pendapatan
                </th>
                <th className="px-4 py-3 font-medium">Harga Jual</th>
                {includeValuation ? (
                  <>
                    <th className="px-4 py-3 text-right font-medium">
                      Biaya Valuasi
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Laba Kotor
                    </th>
                    <th className="px-4 py-3 text-right font-medium">Margin</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E] text-[#E5E5EA]">
              {loading ? (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-8 text-center text-[#98989D]">
                    Memuat Laporan Penjualan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-8 text-center text-[#98989D]">
                    Tidak ada dokumen Barang Keluar terposting pada periode ini.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#00E5FF]">
                      {row.documentNumber}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {formatDateId(row.issuedAt)}
                    </td>
                    <td className="px-4 py-3">{row.pelangganLabel}</td>
                    <td className="px-4 py-3">{row.gudangLabel}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatUiNumber(row.totalQuantity)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-white">
                      {formatUiIdr(row.estimasiPendapatanIdr)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {row.hasMissingPrice ? (
                        <span className="inline-flex rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                          {row.statusHarga}
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#32D74B]">
                          Lengkap
                        </span>
                      )}
                    </td>
                    {includeValuation ? (
                      <>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                          {formatUiIdr(row.estimasiBiayaValuasiIdr)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-white">
                          {formatUiIdr(row.estimasiLabaKotorIdr)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                          {formatRatePercent(row.marginLabaKotorPersen ?? null)}
                        </td>
                      </>
                    ) : null}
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
