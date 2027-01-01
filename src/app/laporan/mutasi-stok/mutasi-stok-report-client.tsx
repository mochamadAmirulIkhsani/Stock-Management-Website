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

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
}

interface UserOption {
  id: number;
  username: string;
}

interface MutasiRow {
  id: number;
  waktuWib: string;
  nomorDokumenDisplay: string;
  isLegacyV1: boolean;
  gudangLabel: string;
  kodeSku: string;
  namaBarang: string;
  type: string;
  quantityDelta: string;
  resultingBalance: string;
  satuanName: string;
  note: string | null;
  dibuatOlehUsername: string;
  unitCost?: string | null;
  totalCostDelta?: string | null;
}

const MUTASI_TYPE_OPTIONS = [
  { value: "", label: "Semua Tipe" },
  { value: "MASUK", label: "MASUK" },
  { value: "KELUAR", label: "KELUAR" },
  { value: "OPNAME", label: "OPNAME" },
  { value: "PENYESUAIAN", label: "PENYESUAIAN" },
  { value: "TRANSFER_KELUAR", label: "TRANSFER_KELUAR" },
  { value: "TRANSFER_MASUK", label: "TRANSFER_MASUK" },
  { value: "REVALUASI", label: "REVALUASI" },
  { value: "RETUR_PEMBELIAN", label: "RETUR_PEMBELIAN" },
  { value: "VOID", label: "VOID" },
  { value: "LEGACY_V1", label: "Legacy v1" },
];

export function MutasiStokReportClient({
  warehouses,
  barangOptions,
  usersList,
  defaultStartDate,
  defaultEndDate,
  canExport,
  includeValuation,
}: {
  warehouses: WarehouseOption[];
  barangOptions: BarangOption[];
  usersList: UserOption[];
  defaultStartDate: string;
  defaultEndDate: string;
  canExport: boolean;
  includeValuation: boolean;
}) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [gudangId, setGudangId] = useState("");
  const [barangId, setBarangId] = useState("");
  const [type, setType] = useState("");
  const [dibuatOleh, setDibuatOleh] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<MutasiRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<{
    totalMutasi: number;
    totalMasuk: string;
    totalKeluar: string;
    totalPerubahanNilai?: string;
  }>({
    totalMutasi: 0,
    totalMasuk: "0.00",
    totalKeluar: "0.00",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      if (gudangId) sp.set("gudangId", gudangId);
      if (barangId) sp.set("barangId", barangId);
      if (type) sp.set("type", type);
      if (dibuatOleh) sp.set("dibuatOleh", dibuatOleh);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [startDate, endDate, gudangId, barangId, type, dibuatOleh, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/mutasi-stok?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Mutasi Stok.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalMutasi: 0,
          totalMasuk: "0.00",
          totalKeluar: "0.00",
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Mutasi Stok.");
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
    return `/api/laporan/mutasi-stok?${sp.toString()}`;
  };

  const kpis: ReportKpiItem[] = [
    {
      label: "Total Entri Mutasi Stok",
      value: summary.totalMutasi.toLocaleString("id-ID"),
      tone: "accent",
    },
    {
      label: "Total Kuantitas Masuk",
      value: `+${formatUiNumber(summary.totalMasuk)}`,
      tone: "positive",
    },
    {
      label: "Total Kuantitas Keluar",
      value: `-${formatUiNumber(summary.totalKeluar)}`,
      tone: "danger",
    },
  ];
  if (includeValuation && summary.totalPerubahanNilai !== undefined) {
    kpis.push({
      label: "Total Perubahan Nilai (IDR)",
      value: formatUiIdr(summary.totalPerubahanNilai),
      tone: "default",
    });
  }

  const colCount = includeValuation ? 13 : 11;

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Mutasi Stok"
        description="Riwayat seluruh 9 tipe Mutasi Stok serta entri Legacy v1 dalam zona waktu WIB."
        actions={
          <ReportExportButtons
            canExport={canExport}
            buildExportUrl={buildExportUrl}
            onError={setError}
          />
        }
      />

      <ReportErrorBanner message={error} />
      <ReportKpiGrid items={kpis} />

      <ReportFilterBar>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Tanggal Mulai (WIB)</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Tanggal Akhir (WIB)</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Gudang</span>
            <select
              value={gudangId}
              onChange={(e) => {
                setGudangId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={String(w.id)}>
                  {w.kodeGudang} — {w.namaGudang}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Tipe Mutasi Stok</span>
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              {MUTASI_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Barang</span>
            <select
              value={barangId}
              onChange={(e) => {
                setBarangId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Barang</option>
              {barangOptions.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.kodeSku} — {b.namaBarang}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Dibuat Oleh</span>
            <select
              value={dibuatOleh}
              onChange={(e) => {
                setDibuatOleh(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Pengguna</option>
              {usersList.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.username}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#98989D] sm:col-span-2">
            <span>Pencarian</span>
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari Nomor Dokumen, Kode SKU, Nama Barang, atau catatan..."
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white placeholder:text-[#6E6E73]"
            />
          </label>
        </div>
      </ReportFilterBar>

      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-xs">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-[#98989D]">
              <tr>
                <th className="px-3 py-3 font-medium">Waktu (WIB)</th>
                <th className="px-3 py-3 font-medium">Nomor Dokumen</th>
                <th className="px-3 py-3 font-medium">Gudang</th>
                <th className="px-3 py-3 font-medium">Kode SKU</th>
                <th className="px-3 py-3 font-medium">Nama Barang</th>
                <th className="px-3 py-3 font-medium">Tipe</th>
                <th className="px-3 py-3 text-right font-medium">Perubahan</th>
                <th className="px-3 py-3 text-right font-medium">Sisa Stok</th>
                <th className="px-3 py-3 font-medium">Satuan</th>
                {includeValuation ? (
                  <>
                    <th className="px-3 py-3 text-right font-medium">
                      Biaya Satuan
                    </th>
                    <th className="px-3 py-3 text-right font-medium">
                      Perubahan Nilai
                    </th>
                  </>
                ) : null}
                <th className="px-3 py-3 font-medium">Catatan</th>
                <th className="px-3 py-3 font-medium">Dibuat Oleh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={colCount}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat data laporan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={colCount}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada Mutasi Stok pada rentang filter ini.
                  </td>
                </tr>
              ) : (
                items.map((row) => {
                  const deltaNum = Number(row.quantityDelta);
                  return (
                    <tr key={row.id} className="hover:bg-[#252525]/60">
                      <td className="whitespace-nowrap px-3 py-3 text-[#E5E5EA]">
                        {row.waktuWib}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[#00E5FF]">
                        {row.nomorDokumenDisplay}
                      </td>
                      <td className="px-3 py-3 text-[#E5E5EA]">
                        {row.gudangLabel}
                      </td>
                      <td className="px-3 py-3 font-mono text-white">
                        {row.kodeSku}
                      </td>
                      <td className="px-3 py-3 font-medium text-white">
                        {row.namaBarang}
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded border border-[#2C2C2E] bg-[#121212] px-2 py-0.5 text-[11px] text-[#E5E5EA]">
                          {row.type}
                        </span>
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-medium ${
                          deltaNum > 0
                            ? "text-[#32D74B]"
                            : deltaNum < 0
                              ? "text-[#FF453A]"
                              : "text-[#98989D]"
                        }`}
                      >
                        {deltaNum > 0 ? `+${formatUiNumber(row.quantityDelta)}` : formatUiNumber(row.quantityDelta)}
                      </td>
                      <td className="px-3 py-3 text-right text-white">
                        {formatUiNumber(row.resultingBalance)}
                      </td>
                      <td className="px-3 py-3 text-[#E5E5EA]">
                        {row.satuanName}
                      </td>
                      {includeValuation ? (
                        <>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-[#E5E5EA]">
                            {formatUiIdr(row.unitCost, 4)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-white">
                            {formatUiIdr(row.totalCostDelta)}
                          </td>
                        </>
                      ) : null}
                      <td className="max-w-[200px] truncate px-3 py-3 text-[#98989D]">
                        {row.note ?? "—"}
                      </td>
                      <td className="px-3 py-3 text-[#E5E5EA]">
                        {row.dibuatOlehUsername}
                      </td>
                    </tr>
                  );
                })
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
