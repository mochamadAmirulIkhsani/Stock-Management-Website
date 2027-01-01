"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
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

interface ZoneBreakdown {
  id: number;
  kodeZona: string;
  namaZona: string;
  lokasiTerisi: number;
  totalLokasi: number;
  totalKuantitasUnit: string;
  utilisasiKapasitasPct: number | null;
}

interface LocationBreakdown {
  id: number;
  kodeLokasi: string;
  namaLokasi: string;
  namaZona: string | null;
  jumlahBarangBerstok: number;
  totalKuantitasUnit: string;
  isOccupied: boolean;
}

interface GudangRow {
  gudangId: number;
  kodeDanNamaGudang: string;
  isDefault: boolean;
  isArchived: boolean;
  jumlahBarangBerstok: number;
  totalKuantitasUnit: string;
  lokasiTerisi: number;
  totalLokasi: number;
  utilisasiKapasitasPct: number | null;
  transferKeluarDalamPerjalanan: number;
  transferMasukDalamPerjalanan: number;
  totalValuasiStok?: string;
  zones: ZoneBreakdown[];
  locations: LocationBreakdown[];
}

export function GudangReportClient({
  warehouses,
  canExport,
  includeValuation,
}: {
  warehouses: WarehouseOption[];
  canExport: boolean;
  includeValuation: boolean;
}) {
  const [gudangId, setGudangId] = useState("");
  const [arsip, setArsip] = useState("aktif");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [items, setItems] = useState<GudangRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<{
    totalGudang: number;
    totalBarangBerstok: number;
    totalKuantitasUnit: string;
    totalTransferDalamPerjalanan: number;
    totalValuasiStok?: string;
  }>({
    totalGudang: 0,
    totalBarangBerstok: 0,
    totalKuantitasUnit: "0.00",
    totalTransferDalamPerjalanan: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(
    (includePage = true) => {
      const sp = new URLSearchParams();
      if (gudangId) sp.set("gudangId", gudangId);
      sp.set("arsip", arsip);
      if (q.trim()) sp.set("q", q.trim());
      if (includePage) sp.set("page", String(page));
      return sp;
    },
    [gudangId, arsip, q, page]
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/laporan/gudang?${buildParams(true).toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Laporan Gudang.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setSummary(
        data.summary ?? {
          totalGudang: 0,
          totalBarangBerstok: 0,
          totalKuantitasUnit: "0.00",
          totalTransferDalamPerjalanan: 0,
        }
      );
    } catch {
      setError("Gagal terhubung ke server untuk memuat Laporan Gudang.");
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
    return `/api/laporan/gudang?${sp.toString()}`;
  };

  const kpis: ReportKpiItem[] = [
    {
      label: "Total Gudang",
      value: summary.totalGudang.toLocaleString("id-ID"),
      tone: "accent",
    },
    {
      label: "Total Barang Berstok",
      value: summary.totalBarangBerstok.toLocaleString("id-ID"),
      tone: "default",
    },
    {
      label: "Total Kuantitas Unit",
      value: formatUiNumber(summary.totalKuantitasUnit),
      tone: "positive",
    },
    includeValuation && summary.totalValuasiStok !== undefined
      ? {
          label: "Total Valuasi Stok (IDR)",
          value: formatUiIdr(summary.totalValuasiStok),
          tone: "default",
        }
      : {
          label: "Transfer Dalam Perjalanan",
          value: summary.totalTransferDalamPerjalanan.toLocaleString("id-ID"),
          tone: "warning",
        },
  ];

  const colCount = includeValuation ? 8 : 7;

  return (
    <div className="space-y-6">
      <ReportPageHeader
        title="Laporan Gudang"
        description="Ringkasan stok, utilisasi kapasitas, Transfer Stok dalam perjalanan, serta rincian Zona Gudang dan Lokasi Gudang."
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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

          <select
            aria-label="Filter Arsip Gudang"
            value={arsip}
            onChange={(e) => {
              setArsip(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white"
          >
            <option value="aktif">Gudang Aktif</option>
            <option value="diarsipkan">Gudang Diarsipkan</option>
            <option value="semua">Semua Gudang</option>
          </select>

          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari kode atau nama Gudang..."
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white placeholder:text-[#6E6E73]"
          />
        </div>
      </ReportFilterBar>

      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-[#98989D]">
              <tr>
                <th className="px-4 py-3 font-medium">Kode &amp; Nama Gudang</th>
                <th className="px-4 py-3 text-right font-medium">
                  Jumlah Barang Berstok
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  Total Kuantitas Unit
                </th>
                <th className="px-4 py-3 text-center font-medium">
                  Lokasi Terisi / Total Lokasi
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  Utilisasi Kapasitas (%)
                </th>
                <th className="px-4 py-3 text-center font-medium">
                  Transfer Dalam Perjalanan (Keluar/Masuk)
                </th>
                {includeValuation ? (
                  <th className="px-4 py-3 text-right font-medium">
                    Total Valuasi Stok (IDR)
                  </th>
                ) : null}
                <th className="px-4 py-3 text-right font-medium">Rincian</th>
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
                    Tidak ada Gudang yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => {
                  const isExpanded = expandedId === row.gudangId;
                  return (
                    <Fragment key={row.gudangId}>
                      <tr className="hover:bg-[#252525]/60">
                        <td className="px-4 py-3 font-medium text-white">
                          {row.kodeDanNamaGudang}
                        </td>
                        <td className="px-4 py-3 text-right text-[#E5E5EA]">
                          {row.jumlahBarangBerstok.toLocaleString("id-ID")}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-white">
                          {formatUiNumber(row.totalKuantitasUnit)}
                        </td>
                        <td className="px-4 py-3 text-center text-[#E5E5EA]">
                          {row.lokasiTerisi} / {row.totalLokasi}
                        </td>
                        <td className="px-4 py-3 text-right text-[#00E5FF]">
                          {row.utilisasiKapasitasPct !== null
                            ? `${row.utilisasiKapasitasPct.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-center text-[#E5E5EA]">
                          {row.transferKeluarDalamPerjalanan} Keluar /{" "}
                          {row.transferMasukDalamPerjalanan} Masuk
                        </td>
                        {includeValuation ? (
                          <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-white">
                            {formatUiIdr(row.totalValuasiStok)}
                          </td>
                        ) : null}
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId(isExpanded ? null : row.gudangId)
                            }
                            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1 text-[11px] text-[#00E5FF] hover:border-[#00E5FF]/50"
                          >
                            {isExpanded ? "Tutup" : "Zona & Lokasi"}
                          </button>
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr className="bg-[#161616]">
                          <td colSpan={colCount} className="p-4">
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                              <div className="space-y-2">
                                <h3 className="text-xs font-semibold text-white">
                                  Zona Gudang ({row.zones.length})
                                </h3>
                                {row.zones.length === 0 ? (
                                  <p className="text-xs text-[#6E6E73]">
                                    Belum ada Zona Gudang terdaftar.
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {row.zones.map((z) => (
                                      <div
                                        key={z.id}
                                        className="flex items-center justify-between rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-xs"
                                      >
                                        <div>
                                          <p className="font-medium text-white">
                                            {z.kodeZona} — {z.namaZona}
                                          </p>
                                          <p className="text-[11px] text-[#98989D]">
                                            Lokasi terisi: {z.lokasiTerisi} /{" "}
                                            {z.totalLokasi}
                                          </p>
                                        </div>
                                        <div className="text-right">
                                          <p className="font-medium text-white">
                                            {formatUiNumber(z.totalKuantitasUnit)}{" "}
                                            unit
                                          </p>
                                          <p className="text-[11px] text-[#00E5FF]">
                                            {z.utilisasiKapasitasPct !== null
                                              ? `${z.utilisasiKapasitasPct.toFixed(1)}%`
                                              : "—"}
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="space-y-2">
                                <h3 className="text-xs font-semibold text-white">
                                  Lokasi Gudang ({row.locations.length})
                                </h3>
                                {row.locations.length === 0 ? (
                                  <p className="text-xs text-[#6E6E73]">
                                    Belum ada Lokasi Gudang terdaftar.
                                  </p>
                                ) : (
                                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                                    {row.locations.map((loc) => (
                                      <div
                                        key={loc.id}
                                        className="flex items-center justify-between rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-xs"
                                      >
                                        <div>
                                          <p className="font-medium text-white">
                                            {loc.kodeLokasi} — {loc.namaLokasi}
                                          </p>
                                          <p className="text-[11px] text-[#98989D]">
                                            {loc.namaZona ?? "Tanpa Zona Gudang"}
                                          </p>
                                        </div>
                                        <div className="text-right">
                                          <p className="font-medium text-white">
                                            {formatUiNumber(loc.totalKuantitasUnit)}{" "}
                                            unit
                                          </p>
                                          <p
                                            className={`text-[11px] ${
                                              loc.isOccupied
                                                ? "text-[#32D74B]"
                                                : "text-[#6E6E73]"
                                            }`}
                                          >
                                            {loc.isOccupied
                                              ? `${loc.jumlahBarangBerstok} Barang`
                                              : "Kosong"}
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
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
