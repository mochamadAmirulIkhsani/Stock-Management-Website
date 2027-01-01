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
import { formatRatePercent } from "@/lib/kinerja-pemasok-constants";
import {
  PO_STATUSES,
  PO_STATUS_BADGE_CLASSES,
  PO_STATUS_LABELS,
  type PoStatus,
} from "@/lib/pesanan-pembelian-constants";

interface SupplierOption {
  id: number;
  kodePemasok: string;
  namaPemasok: string;
}

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface PembelianRow {
  id: number;
  documentNumber: string;
  poDate: string;
  pemasokLabel: string;
  gudangLabel: string;
  status: PoStatus;
  statusLabel: string;
  subtotalNet: string;
  ppnAmount: string;
  grandTotal: string;
  inbCount: number;
  returnValueIdr: string;
  netPurchasingTotalIdr: string;
  fulfillmentRate: number | null;
}

function formatDateId(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(iso));
}

export function PembelianReportClient({
  suppliers,
  warehouses,
  defaultStartDate,
  defaultEndDate,
  canExport,
}: {
  suppliers: SupplierOption[];
  warehouses: WarehouseOption[];
  defaultStartDate: string;
  defaultEndDate: string;
  canExport: boolean;
}) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [pemasokId, setPemasokId] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<PembelianRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState({
    totalPo: 0,
    totalInbTerkait: 0,
    totalNilaiBersihIdr: "0.00",
    totalPpnIdr: "0.00",
    totalReturIdr: "0.00",
    totalPembelianBersihIdr: "0.00",
    fulfillmentRate: null as number | null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      if (pemasokId) sp.set("pemasokId", pemasokId);
      if (gudangId) sp.set("gudangId", gudangId);
      if (status) sp.set("status", status);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [startDate, endDate, pemasokId, gudangId, status, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/pembelian?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Pembelian.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalPo: 0,
          totalInbTerkait: 0,
          totalNilaiBersihIdr: "0.00",
          totalPpnIdr: "0.00",
          totalReturIdr: "0.00",
          totalPembelianBersihIdr: "0.00",
          fulfillmentRate: null,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Pembelian.");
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
    return `/api/laporan/pembelian?${sp.toString()}`;
  };

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Pembelian"
        description="Agregasi Pesanan Pembelian (PO), penerimaan Barang Masuk terkait, dan Retur Pembelian pada rentang tanggal WIB."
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
            label: "Total Pembelian Bersih",
            value: formatUiIdr(summary.totalPembelianBersihIdr),
            tone: "accent",
            hint: `Nilai bersih ${formatUiIdr(summary.totalNilaiBersihIdr)} + PPN ${formatUiIdr(summary.totalPpnIdr)}`,
          },
          {
            label: "Total PPN",
            value: formatUiIdr(summary.totalPpnIdr),
          },
          {
            label: "Total Retur Pembelian",
            value: formatUiIdr(summary.totalReturIdr),
            tone: Number(summary.totalReturIdr) > 0 ? "warning" : "default",
          },
          {
            label: "Tingkat Pemenuhan PO",
            value: formatRatePercent(summary.fulfillmentRate),
            tone: "positive",
            hint: `${summary.totalPo.toLocaleString("id-ID")} PO · ${summary.totalInbTerkait.toLocaleString("id-ID")} Barang Masuk`,
          },
        ]}
      />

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
            <span>Pemasok</span>
            <select
              aria-label="Filter Pemasok"
              value={pemasokId}
              onChange={(e) => {
                setPemasokId(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Pemasok</option>
              {suppliers.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.kodePemasok} — {s.namaPemasok}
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
            <span>Status PO</span>
            <select
              aria-label="Filter Status PO"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Status</option>
              {PO_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {PO_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-[#98989D]">
            <span>Cari Dokumen</span>
            <input
              type="search"
              aria-label="Cari Nomor PO atau Pemasok"
              placeholder="Nomor PO / Pemasok..."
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
                <th className="px-4 py-3 font-medium">Nomor PO</th>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Pemasok</th>
                <th className="px-4 py-3 font-medium">Gudang</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Nilai Bersih</th>
                <th className="px-4 py-3 text-right font-medium">PPN</th>
                <th className="px-4 py-3 text-right font-medium">Retur</th>
                <th className="px-4 py-3 text-right font-medium">Total Bersih</th>
                <th className="px-4 py-3 text-right font-medium">Pemenuhan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E] text-[#E5E5EA]">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#98989D]">
                    Memuat Laporan Pembelian...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#98989D]">
                    Tidak ada Pesanan Pembelian pada periode ini.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#00E5FF]">
                      {row.documentNumber}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {formatDateId(row.poDate)}
                    </td>
                    <td className="px-4 py-3">{row.pemasokLabel}</td>
                    <td className="px-4 py-3">{row.gudangLabel}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${PO_STATUS_BADGE_CLASSES[row.status]}`}
                      >
                        {row.statusLabel}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatUiIdr(row.subtotalNet)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatUiIdr(row.ppnAmount)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-amber-300">
                      {formatUiIdr(row.returnValueIdr)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-white">
                      {formatUiIdr(row.netPurchasingTotalIdr)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatRatePercent(row.fulfillmentRate)}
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
