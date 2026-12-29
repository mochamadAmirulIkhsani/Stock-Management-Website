"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatRatePercent,
  type KinerjaPemasokRow,
} from "@/lib/kinerja-pemasok-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface SupplierOption {
  id: number;
  kodePemasok: string;
  namaPemasok: string;
  isArchived: boolean;
}

interface Props {
  suppliers: SupplierOption[];
}

function rateToneClass(rate: number | null, lowerIsBetter = false): string {
  if (rate === null) return "text-[#98989D]";
  if (lowerIsBetter) {
    if (rate <= 5) return "text-[#32D74B]";
    if (rate <= 15) return "text-[#FF9F0A]";
    return "text-[#FF453A]";
  }
  if (rate >= 90) return "text-[#32D74B]";
  if (rate >= 70) return "text-[#FF9F0A]";
  return "text-[#FF453A]";
}

export function KinerjaPemasokClient({ suppliers }: Props) {
  const [items, setItems] = useState<KinerjaPemasokRow[]>([]);
  const [summary, setSummary] = useState({
    supplierCount: 0,
    totalActiveCompletedPoCount: 0,
    totalPoValueIdr: "0.00",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [pemasokId, setPemasokId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const fetchMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (pemasokId) params.set("pemasokId", pemasokId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/pemasok/kinerja?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Kinerja Pemasok.");
        return;
      }
      setItems(data.items ?? []);
      setSummary(
        data.summary ?? {
          supplierCount: 0,
          totalActiveCompletedPoCount: 0,
          totalPoValueIdr: "0.00",
        }
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat memuat Kinerja Pemasok.");
    } finally {
      setLoading(false);
    }
  }, [q, pemasokId, from, to]);

  useEffect(() => {
    void fetchMetrics();
  }, [fetchMetrics]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Kinerja Pemasok</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Evaluasi ketepatan pengiriman, pemenuhan pesanan, tingkat retur, dan
          ringkasan volume pembelian per Pemasok (tidak termasuk dokumen Draft,
          Menunggu Persetujuan, Ditolak, Dibatalkan, dan Di-VOID).
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">Jumlah Pemasok</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-white">
            {summary.supplierCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">
            Total PO Aktif &amp; Selesai
          </div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#00E5FF]">
            {summary.totalActiveCompletedPoCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">Total Nilai PO (IDR)</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#32D74B]">
            {formatIdrCurrency(summary.totalPoValueIdr)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari kode / nama Pemasok..."
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
          />

          <select
            value={pemasokId}
            onChange={(e) => setPemasokId(e.target.value)}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Pemasok</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.kodePemasok} — {s.namaPemasok}
                {s.isArchived ? " (Arsip)" : ""}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <label className="text-xs text-[#98989D]">Dari:</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-[#98989D]">Sampai:</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setQ("");
              setPemasokId("");
              setFrom("");
              setTo("");
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm text-[#E5E5EA] hover:bg-[#2C2C2E]"
          >
            Reset
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Metrics Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Pemasok</th>
                <th className="px-4 py-3 text-right">On-Time Delivery</th>
                <th className="px-4 py-3 text-right">Fulfillment Rate</th>
                <th className="px-4 py-3 text-right">Return Rate</th>
                <th className="px-4 py-3 text-right">Jumlah PO</th>
                <th className="px-4 py-3 text-right">Total Nilai PO (IDR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat data Kinerja Pemasok...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada Pemasok yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={row.pemasokId}
                    className="transition hover:bg-[#252525]/60"
                  >
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#00E5FF]">
                        {row.kodePemasok}
                      </div>
                      <div className="font-medium text-white">
                        {row.namaPemasok}
                        {row.isArchived && (
                          <span className="ml-2 rounded-full border border-[#98989D]/40 bg-[#252525] px-2 py-0.5 text-[10px] text-[#98989D]">
                            Arsip
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div
                        className={`font-mono font-semibold ${rateToneClass(row.onTimeDeliveryRate)}`}
                      >
                        {formatRatePercent(row.onTimeDeliveryRate)}
                      </div>
                      <div className="text-[11px] text-[#98989D]">
                        {row.deliveredPoCount > 0
                          ? `${row.onTimePoCount}/${row.deliveredPoCount} PO`
                          : "-"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div
                        className={`font-mono font-semibold ${rateToneClass(row.fulfillmentRate)}`}
                      >
                        {formatRatePercent(row.fulfillmentRate)}
                      </div>
                      <div className="text-[11px] text-[#98989D]">
                        {row.fulfillmentRate !== null
                          ? `${row.totalReceivedQtyPo} / ${row.totalOrderedQty}`
                          : "-"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div
                        className={`font-mono font-semibold ${rateToneClass(row.returnRate, true)}`}
                      >
                        {formatRatePercent(row.returnRate)}
                      </div>
                      <div className="text-[11px] text-[#98989D]">
                        {row.returnRate !== null
                          ? `${row.totalReturnedQty} / ${row.totalReceivedQtyInb}`
                          : "-"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white">
                      {row.activeCompletedPoCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-white">
                      {formatIdrCurrency(row.totalPoValueIdr)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
