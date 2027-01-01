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
  STOK_OPNAME_STATUSES,
  STOK_OPNAME_STATUS_LABELS,
} from "@/lib/stok-opname-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface OpnameSummaryRow {
  id: number;
  documentNumber: string;
  tanggal: string;
  gudangLabel: string;
  status: string;
  statusLabel: string;
  jumlahBarangDihitung: number;
  jumlahBarangBerselisih: number;
  totalSelisih: string;
  dampakNilaiIdr?: string;
  pembuatDanFinalisator: string;
}

interface OpnameLineRow {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  lokasiLabel: string | null;
  systemStokSnapshot: string;
  countedStok: string | null;
  variance: string | null;
  unitCost?: string | null;
  dampakNilaiIdr?: string | null;
  notes: string | null;
}

interface OpnameDetailPayload {
  session: {
    id: number;
    documentNumber: string;
    tanggal: string;
    gudangLabel: string;
    statusLabel: string;
    pembuatDanFinalisator: string;
    notes: string | null;
  };
  items: OpnameLineRow[];
}

export function StokOpnameReportClient({
  warehouses,
  defaultStartDate,
  defaultEndDate,
  canExport,
  includeValuation,
}: {
  warehouses: WarehouseOption[];
  defaultStartDate: string;
  defaultEndDate: string;
  canExport: boolean;
  includeValuation: boolean;
}) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [gudangId, setGudangId] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<OpnameSummaryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<{
    totalSesi: number;
    totalSesiSelesai: number;
    totalBarangBerselisih: number;
    totalDampakNilai?: string;
  }>({
    totalSesi: 0,
    totalSesiSelesai: 0,
    totalBarangBerselisih: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] =
    useState<OpnameDetailPayload | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      if (gudangId) sp.set("gudangId", gudangId);
      if (status) sp.set("status", status);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [startDate, endDate, gudangId, status, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/stok-opname?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Stok Opname.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalSesi: 0,
          totalSesiSelesai: 0,
          totalBarangBerselisih: 0,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Stok Opname.");
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const openDetail = async (id: number) => {
    setDetailLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/laporan/stok-opname/${id}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat rincian sesi Stok Opname.");
        return;
      }
      setSelectedDetail(data);
    } catch {
      setError("Gagal memuat rincian sesi Stok Opname.");
    } finally {
      setDetailLoading(false);
    }
  };

  const buildExportUrl = (format: "csv" | "xlsx" | "pdf") => {
    const sp = buildParams(false);
    sp.set("format", format);
    return `/api/laporan/stok-opname?${sp.toString()}`;
  };

  const kpis: ReportKpiItem[] = [
    {
      label: "Total Sesi Stok Opname",
      value: summary.totalSesi.toLocaleString("id-ID"),
      tone: "accent",
    },
    {
      label: "Sesi Selesai",
      value: summary.totalSesiSelesai.toLocaleString("id-ID"),
      tone: "positive",
    },
    {
      label: "Total Barang Berselisih",
      value: summary.totalBarangBerselisih.toLocaleString("id-ID"),
      tone: "warning",
    },
  ];
  if (includeValuation && summary.totalDampakNilai !== undefined) {
    kpis.push({
      label: "Total Dampak Nilai (IDR)",
      value: formatUiIdr(summary.totalDampakNilai),
      tone: "default",
    });
  }

  const colCount = includeValuation ? 10 : 9;

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Stok Opname"
        description="Ringkasan sesi hitung fisik Stok Opname (bawaan 90 hari terakhir WIB) beserta rincian selisih per Barang."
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
            <span>Status</span>
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="">Semua Status</option>
              {STOK_OPNAME_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {STOK_OPNAME_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#98989D]">
            <span>Pencarian</span>
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari Nomor Dokumen / catatan..."
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white placeholder:text-[#6E6E73]"
            />
          </label>
        </div>
      </ReportFilterBar>

      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-[#98989D]">
              <tr>
                <th className="px-3 py-3 font-medium">Nomor Dokumen</th>
                <th className="px-3 py-3 font-medium">Tanggal</th>
                <th className="px-3 py-3 font-medium">Gudang</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 text-right font-medium">
                  Jumlah Barang Dihitung
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  Jumlah Barang Berselisih
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  Total Selisih +/-
                </th>
                {includeValuation ? (
                  <th className="px-3 py-3 text-right font-medium">
                    Dampak Nilai IDR
                  </th>
                ) : null}
                <th className="px-3 py-3 font-medium">Pembuat &amp; Finalisator</th>
                <th className="px-3 py-3 text-right font-medium">Rincian</th>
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
                    Tidak ada sesi Stok Opname pada rentang filter ini.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[#00E5FF]">
                      {row.documentNumber}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#E5E5EA]">
                      {row.tanggal}
                    </td>
                    <td className="px-3 py-3 text-[#E5E5EA]">
                      {row.gudangLabel}
                    </td>
                    <td className="px-3 py-3">
                      <span className="rounded-full border border-[#2C2C2E] bg-[#121212] px-2.5 py-0.5 text-[11px] text-[#E5E5EA]">
                        {row.statusLabel}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right text-[#E5E5EA]">
                      {row.jumlahBarangDihitung.toLocaleString("id-ID")}
                    </td>
                    <td className="px-3 py-3 text-right text-amber-300">
                      {row.jumlahBarangBerselisih.toLocaleString("id-ID")}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-white">
                      {formatUiNumber(row.totalSelisih)}
                    </td>
                    {includeValuation ? (
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-white">
                        {formatUiIdr(row.dampakNilaiIdr)}
                      </td>
                    ) : null}
                    <td className="px-3 py-3 text-[#E5E5EA]">
                      {row.pembuatDanFinalisator}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openDetail(row.id)}
                        disabled={detailLoading}
                        className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1 text-[11px] text-[#00E5FF] hover:border-[#00E5FF]/50 disabled:opacity-50"
                      >
                        Lihat Baris
                      </button>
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

      {selectedDetail ? (
        <div className="space-y-4 rounded-xl border border-[#00E5FF]/30 bg-[#1E1E1E] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">
                Rincian Sesi {selectedDetail.session.documentNumber}
              </h2>
              <p className="mt-0.5 text-xs text-[#98989D]">
                {selectedDetail.session.gudangLabel} •{" "}
                {selectedDetail.session.tanggal} •{" "}
                {selectedDetail.session.statusLabel} •{" "}
                {selectedDetail.session.pembuatDanFinalisator}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ReportExportButtons
                canExport={canExport}
                size="sm"
                buildExportUrl={(fmt) =>
                  `/api/laporan/stok-opname/${selectedDetail.session.id}?format=${fmt}`
                }
                onError={setError}
              />
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-xs text-[#98989D] hover:text-white"
              >
                Tutup
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#2C2C2E]">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-[#2C2C2E] bg-[#252525] text-[#98989D]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Kode SKU</th>
                  <th className="px-3 py-2.5 font-medium">Nama Barang</th>
                  <th className="px-3 py-2.5 font-medium">Satuan</th>
                  <th className="px-3 py-2.5 font-medium">Lokasi Gudang</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Stok Sistem
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    Stok Fisik
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">Selisih</th>
                  {includeValuation ? (
                    <>
                      <th className="px-3 py-2.5 text-right font-medium">
                        Biaya Satuan
                      </th>
                      <th className="px-3 py-2.5 text-right font-medium">
                        Dampak Nilai IDR
                      </th>
                    </>
                  ) : null}
                  <th className="px-3 py-2.5 font-medium">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E]">
                {selectedDetail.items.map((line) => {
                  const varNum = Number(line.variance ?? "0");
                  return (
                    <tr key={line.id}>
                      <td className="px-3 py-2.5 font-mono text-[#00E5FF]">
                        {line.kodeSku}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-white">
                        {line.namaBarang}
                      </td>
                      <td className="px-3 py-2.5 text-[#E5E5EA]">
                        {line.satuanName}
                      </td>
                      <td className="px-3 py-2.5 text-[#E5E5EA]">
                        {line.lokasiLabel ?? "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#E5E5EA]">
                        {formatUiNumber(line.systemStokSnapshot)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-white">
                        {formatUiNumber(line.countedStok)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-medium ${
                          varNum > 0
                            ? "text-[#32D74B]"
                            : varNum < 0
                              ? "text-[#FF453A]"
                              : "text-[#98989D]"
                        }`}
                      >
                        {formatUiNumber(line.variance)}
                      </td>
                      {includeValuation ? (
                        <>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-[#E5E5EA]">
                            {formatUiIdr(line.unitCost, 4)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-white">
                            {formatUiIdr(line.dampakNilaiIdr)}
                          </td>
                        </>
                      ) : null}
                      <td className="px-3 py-2.5 text-[#98989D]">
                        {line.notes ?? "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
