"use client";

import { useState } from "react";
import type {
  DashboardSecondaryChart,
  DashboardStockTrend,
  DashboardTrendDays,
} from "@/lib/dashboard-types";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} jt`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} rb`;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function StockTrendChart({
  trend,
  onChangeDays,
  loading,
}: {
  trend: DashboardStockTrend;
  onChangeDays: (days: DashboardTrendDays) => void;
  loading?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const points = trend.points;
  const maxVal = Math.max(
    1,
    ...points.map((p) =>
      Math.max(Number(p.masukTotal) || 0, Number(p.keluarTotal) || 0)
    )
  );
  const hasAnyMovement = points.some(
    (p) => Number(p.masukTotal) > 0 || Number(p.keluarTotal) > 0
  );

  const viewW = 640;
  const viewH = 220;
  const padL = 44;
  const padR = 12;
  const padT = 16;
  const padB = 30;
  const chartW = viewW - padL - padR;
  const chartH = viewH - padT - padB;
  const slotW = points.length > 0 ? chartW / points.length : chartW;
  const barGap = trend.days === 7 ? 4 : 1.5;
  const barW = Math.max(
    2,
    Math.min(trend.days === 7 ? 20 : 7, (slotW - barGap * 3) / 2)
  );

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const hovered = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  return (
    <div
      data-testid="chart-stock-trend"
      className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Tren Pergerakan Stok
          </h2>
          <p className="mt-0.5 text-xs text-[#98989D]">
            Perbandingan total Masuk dan Keluar harian (WIB)
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-3 text-xs text-[#98989D]">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#32D74B]" />
              Masuk
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#FF453A]" />
              Keluar
            </span>
          </div>

          <div
            role="group"
            aria-label="Rentang hari tren pergerakan stok"
            className="inline-flex rounded-lg border border-[#2C2C2E] bg-[#121212] p-0.5 text-xs"
          >
            {([7, 30] as const).map((days) => {
              const active = trend.days === days;
              return (
                <button
                  key={days}
                  type="button"
                  disabled={loading}
                  onClick={() => onChangeDays(days)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    active
                      ? "bg-[#00E5FF] text-[#121212]"
                      : "text-[#98989D] hover:text-white"
                  }`}
                >
                  {days} Hari
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Hover summary strip */}
      <div className="mt-3 flex min-h-[28px] items-center justify-between rounded-lg bg-[#121212] px-3 py-1.5 text-xs">
        {hovered ? (
          <>
            <span className="font-mono text-[#E5E5EA]">
              {hovered.label} ({hovered.date})
            </span>
            <div className="flex items-center gap-4 font-mono tabular-nums">
              <span className="text-[#32D74B]">
                Masuk: {hovered.masukTotal} ({hovered.masukCount}x)
              </span>
              <span className="text-[#FF453A]">
                Keluar: {hovered.keluarTotal} ({hovered.keluarCount}x)
              </span>
            </div>
          </>
        ) : (
          <span className="text-[#98989D]">
            {hasAnyMovement
              ? "Arahkan kursor ke batang grafik untuk melihat rincian harian"
              : `Belum ada mutasi Masuk atau Keluar dalam ${trend.days} hari terakhir`}
          </span>
        )}
      </div>

      <div className="mt-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          className="h-56 w-full min-w-[320px]"
          role="img"
          aria-label={`Grafik tren pergerakan stok ${trend.days} hari`}
        >
          {/* Horizontal gridlines & Y-axis labels */}
          {yTicks.map((ratio) => {
            const y = padT + chartH * (1 - ratio);
            const val = maxVal * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  y1={y}
                  x2={viewW - padR}
                  y2={y}
                  stroke="#2C2C2E"
                  strokeDasharray={ratio === 0 ? undefined : "3 3"}
                  strokeWidth={1}
                />
                <text
                  x={padL - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#98989D"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {formatCompactNumber(val)}
                </text>
              </g>
            );
          })}

          {/* Grouped bars */}
          {points.map((pt, idx) => {
            const xCenter = padL + idx * slotW + slotW / 2;
            const masukNum = Number(pt.masukTotal) || 0;
            const keluarNum = Number(pt.keluarTotal) || 0;
            const masukH = masukNum > 0 ? Math.max(2, (masukNum / maxVal) * chartH) : 0;
            const keluarH = keluarNum > 0 ? Math.max(2, (keluarNum / maxVal) * chartH) : 0;

            const showLabel =
              trend.days === 7 ||
              idx === 0 ||
              idx === points.length - 1 ||
              idx % 5 === 0;

            return (
              <g
                key={pt.date}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={padL + idx * slotW}
                  y={padT}
                  width={slotW}
                  height={chartH}
                  fill={hoveredIdx === idx ? "#252525" : "transparent"}
                  opacity={hoveredIdx === idx ? 0.6 : 0}
                />
                {masukH > 0 && (
                  <rect
                    x={xCenter - barW - barGap / 2}
                    y={padT + chartH - masukH}
                    width={barW}
                    height={masukH}
                    rx={2}
                    fill="#32D74B"
                    opacity={hoveredIdx === null || hoveredIdx === idx ? 0.95 : 0.45}
                  />
                )}
                {keluarH > 0 && (
                  <rect
                    x={xCenter + barGap / 2}
                    y={padT + chartH - keluarH}
                    width={barW}
                    height={keluarH}
                    rx={2}
                    fill="#FF453A"
                    opacity={hoveredIdx === null || hoveredIdx === idx ? 0.95 : 0.45}
                  />
                )}
                {showLabel && (
                  <text
                    x={xCenter}
                    y={viewH - 8}
                    textAnchor="middle"
                    fill={hoveredIdx === idx ? "#FFFFFF" : "#98989D"}
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

const CAPACITY_STATUS_FILL: Record<string, string> = {
  RED: "#FF453A",
  AMBER: "#FF9F0A",
  NORMAL: "#00E5FF",
  UNCONFIGURED: "#98989D",
};

export function SecondaryDashboardChart({
  chart,
  selectedGudangId,
}: {
  chart: DashboardSecondaryChart;
  selectedGudangId: number | null;
}) {
  const [valuationTab, setValuationTab] = useState<"gudang" | "kategori">(
    "gudang"
  );

  if (chart.kind === "VALUASI_DISTRIBUSI") {
    const activeTab = selectedGudangId !== null ? "kategori" : valuationTab;
    const rows =
      activeTab === "gudang"
        ? chart.byGudang.map((g) => ({
            key: `g-${g.gudangId}`,
            label: g.namaGudang,
            sublabel: g.kodeGudang,
            value: Number(g.totalValue) || 0,
            formattedValue: formatIdrCurrency(g.totalValue),
            pct: g.percentage,
          }))
        : chart.byKategori.map((k, idx) => ({
            key: `k-${k.kategoriId ?? "none"}-${idx}`,
            label: k.label,
            sublabel: "",
            value: Number(k.totalValue) || 0,
            formattedValue: formatIdrCurrency(k.totalValue),
            pct: k.percentage,
          }));

    const maxVal = Math.max(1, ...rows.map((r) => r.value));

    return (
      <div
        data-testid="chart-secondary"
        data-chart-kind="VALUASI_DISTRIBUSI"
        className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Distribusi Valuasi Stok
            </h2>
            <p className="mt-0.5 text-xs text-[#98989D]">
              {activeTab === "gudang"
                ? "Proporsi nilai persediaan per Gudang (IDR)"
                : "Proporsi nilai persediaan per Kategori (IDR)"}
            </p>
          </div>

          {selectedGudangId === null && (
            <div
              role="group"
              aria-label="Dimensi distribusi valuasi stok"
              className="inline-flex rounded-lg border border-[#2C2C2E] bg-[#121212] p-0.5 text-xs"
            >
              <button
                type="button"
                onClick={() => setValuationTab("gudang")}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  activeTab === "gudang"
                    ? "bg-[#00E5FF] text-[#121212]"
                    : "text-[#98989D] hover:text-white"
                }`}
              >
                Gudang
              </button>
              <button
                type="button"
                onClick={() => setValuationTab("kategori")}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  activeTab === "kategori"
                    ? "bg-[#00E5FF] text-[#121212]"
                    : "text-[#98989D] hover:text-white"
                }`}
              >
                Kategori
              </button>
            </div>
          )}
        </div>

        {rows.length === 0 || rows.every((r) => r.value <= 0) ? (
          <div className="mt-8 rounded-xl bg-[#121212] p-6 text-center text-sm text-[#98989D]">
            Belum ada data Valuasi Stok bernilai positif untuk ditampilkan
          </div>
        ) : (
          <div className="mt-4 space-y-3.5">
            {rows.map((row) => {
              const barPct = Math.max(
                row.value > 0 ? 3 : 0,
                Math.min(100, (row.value / maxVal) * 100)
              );
              return (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-white">
                      {row.label}
                      {row.sublabel && (
                        <span className="ml-1.5 font-mono text-[#98989D]">
                          ({row.sublabel})
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-[#00E5FF]">
                      {row.formattedValue}{" "}
                      <span className="text-[#98989D]">({row.pct}%)</span>
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    className="h-2 w-full rounded-full"
                    role="img"
                    aria-label={`${row.label}: ${row.formattedValue} (${row.pct}%)`}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={100}
                      height={6}
                      rx={3}
                      fill="#252525"
                    />
                    <rect
                      x={0}
                      y={0}
                      width={barPct}
                      height={6}
                      rx={3}
                      fill="#00E5FF"
                    />
                  </svg>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // UTILISASI_KAPASITAS
  const warehouses = chart.warehouses;

  return (
    <div
      data-testid="chart-secondary"
      data-chart-kind="UTILISASI_KAPASITAS"
      className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5"
    >
      <div>
        <h2 className="text-base font-semibold text-white">
          Utilisasi Kapasitas per Gudang
        </h2>
        <p className="mt-0.5 text-xs text-[#98989D]">
          Persentase pemakaian kapasitas unit atau Lokasi Gudang
        </p>
      </div>

      {warehouses.length === 0 ? (
        <div className="mt-8 rounded-xl bg-[#121212] p-6 text-center text-sm text-[#98989D]">
          Belum ada Gudang aktif
        </div>
      ) : (
        <div className="mt-4 space-y-3.5">
          {warehouses.map((w) => {
            const fill = CAPACITY_STATUS_FILL[w.status] ?? "#00E5FF";
            const clampedPct =
              w.effectivePct !== null
                ? Math.max(w.effectivePct > 0 ? 2 : 0, Math.min(100, w.effectivePct))
                : 0;
            const detailLabel =
              w.basis === "UNIT" && w.maxUnits !== null
                ? `${w.totalUnits} / ${w.maxUnits} unit`
                : w.basis === "LOKASI" && w.totalLocations !== null
                  ? `${w.occupiedLocations} / ${w.totalLocations} Lokasi Gudang`
                  : "Kapasitas belum diatur";

            return (
              <div key={w.gudangId} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-white">
                    {w.namaGudang}{" "}
                    <span className="font-mono text-[#98989D]">
                      ({w.kodeGudang})
                    </span>
                  </span>
                  <span
                    className="shrink-0 font-mono font-semibold tabular-nums"
                    style={{ color: fill }}
                  >
                    {w.effectivePct !== null ? `${w.effectivePct}%` : "—"}
                  </span>
                </div>
                <svg
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  className="h-2 w-full rounded-full"
                  role="img"
                  aria-label={`${w.namaGudang}: ${
                    w.effectivePct !== null ? `${w.effectivePct}%` : "Belum diatur"
                  }`}
                >
                  <rect
                    x={0}
                    y={0}
                    width={100}
                    height={6}
                    rx={3}
                    fill="#252525"
                  />
                  {clampedPct > 0 && (
                    <rect
                      x={0}
                      y={0}
                      width={clampedPct}
                      height={6}
                      rx={3}
                      fill={fill}
                    />
                  )}
                </svg>
                <div className="text-[11px] text-[#98989D]">{detailLabel}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
