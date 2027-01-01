"use client";

import Link from "next/link";
import { useState } from "react";
import {
  SecondaryDashboardChart,
  StockTrendChart,
} from "@/components/dashboard-charts";
import type {
  DashboardData,
  DashboardTrendDays,
} from "@/lib/dashboard-types";
import {
  APPROVAL_DOC_TYPE_LABELS,
  getApprovalDocumentHref,
} from "@/lib/persetujuan-constants";
import { PO_STATUS_LABELS } from "@/lib/pesanan-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

const MUTASI_DOT_COLOR: Record<string, string> = {
  MASUK: "bg-[#32D74B]",
  KELUAR: "bg-[#FF453A]",
  OPNAME: "bg-[#00E5FF]",
  PENYESUAIAN: "bg-[#FF9F0A]",
  TRANSFER_MASUK: "bg-[#32D74B]",
  TRANSFER_KELUAR: "bg-[#FF9F0A]",
  REVALUASI: "bg-[#00E5FF]",
  RETUR_PEMBELIAN: "bg-[#FF453A]",
  VOID: "bg-[#98989D]",
};

interface BerandaClientProps {
  initialData: DashboardData;
  businessName: string;
  logoPath: string | null;
  addressContact: string | null;
}

export function BerandaClient({
  initialData,
  businessName,
  logoPath,
  addressContact,
}: BerandaClientProps) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function refreshDashboard(
    nextGudangId: number | null,
    nextTrendDays: DashboardTrendDays
  ) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (nextGudangId !== null) {
        params.set("gudangId", String(nextGudangId));
      }
      params.set("trendDays", String(nextTrendDays));

      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? "Gagal memuat data Beranda.");
      }
      const nextData = (await res.json()) as DashboardData;
      setData(nextData);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat data Beranda."
      );
    } finally {
      setLoading(false);
    }
  }

  const {
    metrics,
    adaptiveKpi,
    lowStockItems,
    latestMutasi,
    pendingApprovals,
    inTransitTransfers,
    upcomingPurchaseOrders,
  } = data;

  const selectedWarehouse =
    data.selectedGudangId !== null
      ? data.warehouses.find((w) => w.id === data.selectedGudangId) ?? null
      : null;

  const hasOperationalHighlights =
    pendingApprovals !== null ||
    inTransitTransfers !== null ||
    upcomingPurchaseOrders !== null;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 md:px-8 md:py-8">
      {/* Store Identity, Global Gudang Filter & Quick Actions */}
      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            {logoPath && (
              <img
                src={logoPath}
                alt={businessName}
                className="h-12 w-12 shrink-0 rounded-lg border border-[#2C2C2E] bg-[#121212] object-contain p-1"
              />
            )}
            <div>
              <h1 className="text-2xl font-semibold text-white">
                {businessName}
              </h1>
              {addressContact && (
                <p className="mt-1 whitespace-pre-line text-sm text-[#98989D]">
                  {addressContact}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex items-center gap-2">
              <label
                htmlFor="beranda-gudang-select"
                className="text-xs font-medium text-[#98989D]"
              >
                Gudang:
              </label>
              <select
                id="beranda-gudang-select"
                data-testid="beranda-gudang-select"
                aria-label="Filter Gudang Beranda"
                disabled={loading}
                value={data.selectedGudangId ?? "all"}
                onChange={(e) => {
                  const val = e.target.value;
                  const nextId = val === "all" ? null : Number(val);
                  void refreshDashboard(nextId, data.trendDays);
                }}
                className="min-h-[44px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              >
                <option value="all">Semua Gudang</option>
                {data.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.namaGudang} ({w.kodeGudang})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
              <Link
                href="/inventaris/mutasi?type=MASUK"
                className="flex min-h-[44px] items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2.5 text-sm font-semibold text-[#121212] transition-colors duration-150 hover:bg-[#33ECFF]"
              >
                + Barang Masuk
              </Link>
              <Link
                href="/inventaris/mutasi?type=KELUAR"
                className="flex min-h-[44px] items-center justify-center rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-2.5 text-sm font-medium text-[#FF453A] transition-colors duration-150 hover:bg-[#4d2424]"
              >
                - Barang Keluar
              </Link>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-2.5 text-sm text-[#FF453A]"
          >
            {errorMsg}
          </div>
        )}

        {data.selectedGudangId === null &&
          metrics.totalActiveBarang === 0 &&
          latestMutasi.length === 0 && (
            <div className="mt-4 rounded-lg border-l-4 border-[#32D74B] bg-[#121212] px-4 py-3 text-sm text-[#32D74B]">
              Pengaturan awal selesai, sistem siap digunakan
            </div>
          )}
      </section>

      {/* 4 Core KPI Cards (12-col grid: 4 x 3 cols) */}
      <section
        aria-label="Ringkasan metrik stok"
        className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-12 ${
          loading ? "opacity-70" : "opacity-100"
        }`}
      >
        {/* KPI 1: Total Barang Aktif */}
        <div
          data-testid="metric-total-barang"
          className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
        >
          <div className="text-sm text-[#98989D]">Total Barang Aktif</div>
          <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-[#00E5FF]">
            {metrics.totalActiveBarang}
          </div>
          <div className="mt-2 text-xs text-[#98989D]">
            {selectedWarehouse
              ? `Tercatat di ${selectedWarehouse.namaGudang}`
              : "Barang aktif di seluruh Gudang"}
          </div>
        </div>

        {/* KPI 2: Stok Menipis & Habis */}
        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3">
          <div className="text-sm text-[#98989D]">Stok Menipis &amp; Habis</div>
          <div className="mt-2.5 grid grid-cols-2 gap-3">
            <div data-testid="metric-stok-menipis">
              <div className="flex items-center gap-1.5 text-xs text-[#98989D]">
                <span
                  className="h-2 w-2 rounded-full bg-[#FF9F0A]"
                  aria-hidden="true"
                />
                <span>Menipis</span>
              </div>
              <div className="mt-1 font-mono text-2xl font-bold leading-none tabular-nums text-[#FF9F0A]">
                {metrics.lowStockCount}
              </div>
            </div>
            <div data-testid="metric-stok-habis">
              <div className="flex items-center gap-1.5 text-xs text-[#98989D]">
                <span
                  className="h-2 w-2 rounded-full bg-[#FF453A]"
                  aria-hidden="true"
                />
                <span>Habis</span>
              </div>
              <div className="mt-1 font-mono text-2xl font-bold leading-none tabular-nums text-[#FF453A]">
                {metrics.outOfStockCount}
              </div>
            </div>
          </div>
          <div className="mt-2 text-xs text-[#98989D]">
            {selectedWarehouse
              ? "Batas minimum per Gudang"
              : "Batas minimum global"}
          </div>
        </div>

        {/* KPI 3: Mutasi Hari Ini */}
        <div
          data-testid="metric-mutasi-hari-ini"
          className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
        >
          <div className="text-sm text-[#98989D]">Mutasi Hari Ini (WIB)</div>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[#32D74B]">
                <span
                  className="h-2 w-2 rounded-full bg-[#32D74B]"
                  aria-hidden="true"
                />
                <span>Masuk</span>
              </span>
              <span className="font-mono font-bold tabular-nums text-white">
                {metrics.todayMasukCount}x ({metrics.todayMasukTotal})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[#FF453A]">
                <span
                  className="h-2 w-2 rounded-full bg-[#FF453A]"
                  aria-hidden="true"
                />
                <span>Keluar</span>
              </span>
              <span className="font-mono font-bold tabular-nums text-white">
                {metrics.todayKeluarCount}x ({metrics.todayKeluarTotal})
              </span>
            </div>
          </div>
        </div>

        {/* KPI 4: Adaptive RBAC KPI Card */}
        <div
          data-testid="metric-adaptive-kpi"
          data-kpi-kind={adaptiveKpi.kind}
          className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
        >
          {adaptiveKpi.kind === "VALUASI" && (
            <>
              <div className="text-sm text-[#98989D]">
                Total Valuasi Stok (IDR)
              </div>
              <div className="mt-2 truncate font-mono text-2xl font-bold leading-tight tabular-nums text-[#00E5FF]">
                {formatIdrCurrency(adaptiveKpi.totalValuasiStok)}
              </div>
              <div className="mt-2 text-xs text-[#98989D]">
                {adaptiveKpi.unvaluedItemCount > 0
                  ? `${adaptiveKpi.unvaluedItemCount} baris Biaya Belum Diatur`
                  : "Berdasarkan Biaya Rata-Rata Satuan"}
              </div>
            </>
          )}

          {adaptiveKpi.kind === "TRANSFER_DALAM_PERJALANAN" && (
            <>
              <div className="text-sm text-[#98989D]">
                Transfer Dalam Perjalanan
              </div>
              <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-[#FF9F0A]">
                {adaptiveKpi.inTransitCount}
              </div>
              <div className="mt-2 text-xs text-[#98989D]">
                <Link
                  href="/inventaris/transfer"
                  className="text-[#00E5FF] hover:underline"
                >
                  Lihat Transfer Stok &rarr;
                </Link>
              </div>
            </>
          )}

          {adaptiveKpi.kind === "PESANAN_PEMBELIAN_AKTIF" && (
            <>
              <div className="text-sm text-[#98989D]">
                Pesanan Pembelian Aktif
              </div>
              <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-[#00E5FF]">
                {adaptiveKpi.activePoCount}
              </div>
              <div className="mt-2 text-xs text-[#98989D]">
                {adaptiveKpi.overduePoCount > 0 ? (
                  <span className="text-[#FF453A]">
                    {adaptiveKpi.overduePoCount} melewati estimasi tiba
                  </span>
                ) : (
                  "Diterbitkan & diterima sebagian"
                )}
              </div>
            </>
          )}

          {adaptiveKpi.kind === "RINGKASAN_GUDANG" && (
            <>
              <div className="text-sm text-[#98989D]">Gudang Aktif</div>
              <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-[#00E5FF]">
                {adaptiveKpi.activeGudangCount}
              </div>
              <div className="mt-2 text-xs text-[#98989D]">
                Fasilitas penyimpanan aktif
              </div>
            </>
          )}
        </div>
      </section>

      {/* 2 Lightweight Dark-Theme SVG Charts */}
      <section
        aria-label="Grafik operasional inventaris"
        className="grid grid-cols-1 gap-6 lg:grid-cols-12"
      >
        <div className="lg:col-span-7">
          <StockTrendChart
            trend={data.stockTrend}
            loading={loading}
            onChangeDays={(days) =>
              void refreshDashboard(data.selectedGudangId, days)
            }
          />
        </div>
        <div className="lg:col-span-5">
          <SecondaryDashboardChart
            chart={data.secondaryChart}
            selectedGudangId={data.selectedGudangId}
          />
        </div>
      </section>

      {/* Permission-Filtered Operational Highlight Cards */}
      {hasOperationalHighlights && (
        <section
          aria-label="Sorotan operasional"
          className="grid grid-cols-1 gap-6 lg:grid-cols-3"
        >
          {pendingApprovals !== null && (
            <div
              data-testid="highlight-pending-approvals"
              className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]"
            >
              <div className="flex items-center justify-between border-b border-[#2C2C2E] p-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Menunggu Persetujuan
                  </h2>
                  <p className="mt-0.5 text-xs text-[#98989D]">
                    {pendingApprovals.totalCount} dokumen ({pendingApprovals.inventoryCount} inventaris,{" "}
                    {pendingApprovals.purchasingCount} pembelian)
                  </p>
                </div>
                <Link
                  href="/persetujuan"
                  className="text-xs font-medium text-[#00E5FF] hover:underline"
                >
                  Lihat Semua
                </Link>
              </div>
              {pendingApprovals.items.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#98989D]">
                  Tidak ada permintaan Persetujuan yang menunggu
                </div>
              ) : (
                <ul className="divide-y divide-[#2C2C2E]">
                  {pendingApprovals.items.map((item) => (
                    <li key={item.id} className="px-4 py-3 hover:bg-[#252525]">
                      <Link
                        href={getApprovalDocumentHref(
                          item.documentType,
                          item.documentId
                        )}
                        className="block"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[#00E5FF]">
                            {item.documentNumber}
                          </span>
                          <span className="text-[11px] text-[#98989D]">
                            {APPROVAL_DOC_TYPE_LABELS[item.documentType]}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-[#98989D]">
                          Diajukan oleh {item.submittedByUsername}
                          {item.gudangNama ? ` · ${item.gudangNama}` : ""}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {inTransitTransfers !== null && (
            <div
              data-testid="highlight-in-transit-transfers"
              className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]"
            >
              <div className="flex items-center justify-between border-b border-[#2C2C2E] p-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Transfer Dalam Perjalanan
                  </h2>
                  <p className="mt-0.5 text-xs text-[#98989D]">
                    {inTransitTransfers.totalCount} dokumen menunggu penerimaan
                  </p>
                </div>
                <Link
                  href="/inventaris/transfer"
                  className="text-xs font-medium text-[#00E5FF] hover:underline"
                >
                  Lihat Semua
                </Link>
              </div>
              {inTransitTransfers.items.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#98989D]">
                  Tidak ada Transfer Stok dalam perjalanan
                </div>
              ) : (
                <ul className="divide-y divide-[#2C2C2E]">
                  {inTransitTransfers.items.map((trf) => (
                    <li key={trf.id} className="px-4 py-3 hover:bg-[#252525]">
                      <Link
                        href={`/inventaris/transfer/${trf.id}`}
                        className="block"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[#FF9F0A]">
                            {trf.documentNumber}
                          </span>
                          <span className="text-[11px] text-[#98989D]">
                            {trf.itemCount} Barang
                          </span>
                        </div>
                        <div className="mt-1 truncate text-xs text-[#98989D]">
                          {trf.sourceGudangNama} &rarr; {trf.destGudangNama}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {upcomingPurchaseOrders !== null && (
            <div
              data-testid="highlight-upcoming-po"
              className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]"
            >
              <div className="flex items-center justify-between border-b border-[#2C2C2E] p-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Pesanan Pembelian Mendekati Estimasi
                  </h2>
                  <p className="mt-0.5 text-xs text-[#98989D]">
                    {upcomingPurchaseOrders.totalCount} aktif
                    {upcomingPurchaseOrders.overdueCount > 0
                      ? ` · ${upcomingPurchaseOrders.overdueCount} terlambat`
                      : ""}
                  </p>
                </div>
                <Link
                  href="/pembelian/pesanan"
                  className="text-xs font-medium text-[#00E5FF] hover:underline"
                >
                  Lihat Semua
                </Link>
              </div>
              {upcomingPurchaseOrders.items.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#98989D]">
                  Tidak ada Pesanan Pembelian aktif
                </div>
              ) : (
                <ul className="divide-y divide-[#2C2C2E]">
                  {upcomingPurchaseOrders.items.map((po) => (
                    <li key={po.id} className="px-4 py-3 hover:bg-[#252525]">
                      <Link
                        href={`/pembelian/pesanan/${po.id}`}
                        className="block"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[#00E5FF]">
                            {po.documentNumber}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              po.isOverdue ? "text-[#FF453A]" : "text-[#98989D]"
                            }`}
                          >
                            {po.isOverdue ? "Terlambat · " : ""}
                            {new Date(po.expectedDate).toLocaleDateString(
                              "id-ID"
                            )}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-xs text-[#98989D]">
                          {po.pemasokNama} · {PO_STATUS_LABELS[po.status]}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {/* 12-Col Layout: 8 cols Latest Mutasi + 4 cols Low Stock Alert Panel */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 10 Latest Mutasi Stok (8 cols) */}
        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#2C2C2E] p-5">
            <h2 className="text-base font-semibold text-white">
              10 Mutasi Stok Terbaru
            </h2>
            <Link
              href="/inventaris/mutasi"
              className="text-xs font-medium text-[#00E5FF] transition-colors duration-150 hover:underline"
            >
              Lihat Semua
            </Link>
          </div>

          {latestMutasi.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#98989D]">
              Belum ada Mutasi Stok yang tercatat
            </div>
          ) : (
            <ul className="divide-y divide-[#2C2C2E]">
              {latestMutasi.map((row) => (
                <li
                  key={row.id}
                  className="px-5 py-3.5 transition-colors duration-150 hover:bg-[#252525]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          MUTASI_DOT_COLOR[row.type] ?? "bg-[#98989D]"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-mono text-xs text-[#98989D]">
                        {row.type}
                      </span>
                      <span className="truncate text-sm font-medium text-white">
                        {row.namaBarang}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                        Number(row.quantityDelta) > 0
                          ? "text-[#32D74B]"
                          : Number(row.quantityDelta) < 0
                            ? "text-[#FF453A]"
                            : "text-[#00E5FF]"
                      }`}
                    >
                      {Number(row.quantityDelta) > 0
                        ? `+${row.quantityDelta}`
                        : row.quantityDelta}{" "}
                      {row.satuanName}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-[18px] text-xs text-[#98989D]">
                    <span className="font-mono tabular-nums">
                      {row.kodeSku} · {row.gudangKode} · Sisa{" "}
                      {row.resultingBalance} {row.satuanName} ·{" "}
                      {row.dibuatOlehUsername}
                      {row.documentNumber ? ` · ${row.documentNumber}` : ""}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(row.createdAt).toLocaleString("id-ID")}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Alert Panel: Low / Out-of-Stock Barang (4 cols) */}
        <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] lg:col-span-4">
          <div className="flex items-center justify-between border-b border-[#2C2C2E] p-5">
            <h2 className="text-base font-semibold text-white">
              Barang Stok Menipis &amp; Habis
            </h2>
            <Link
              href="/barang"
              className="text-xs font-medium text-[#00E5FF] transition-colors duration-150 hover:underline"
            >
              Lihat Semua
            </Link>
          </div>

          {lowStockItems.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#98989D]">
              Semua Sisa Stok Barang dalam kondisi aman
            </div>
          ) : (
            <div className="space-y-3 p-5">
              {lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border-l-4 p-3 ${
                    item.status === "HABIS"
                      ? "border-[#FF453A] bg-[#3A1C1C]"
                      : "border-[#FF9F0A] bg-[#252525]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-sm font-medium ${
                          item.status === "HABIS"
                            ? "text-[#FF453A]"
                            : "text-white"
                        }`}
                      >
                        {item.namaBarang}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#98989D]">
                      <span className="font-mono">{item.kodeSku}</span>
                      <span>·</span>
                      <span className="font-mono font-bold tabular-nums text-white">
                        {item.sisaStok} {item.satuanName}
                      </span>
                      <span>(Min {item.stokMinimum})</span>
                    </div>
                  </div>
                  <Link
                    href={`/inventaris/mutasi?type=MASUK&barangId=${item.id}`}
                    className="shrink-0 rounded-lg bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#121212] transition-colors duration-150 hover:bg-[#33ECFF]"
                  >
                    + Masuk
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
