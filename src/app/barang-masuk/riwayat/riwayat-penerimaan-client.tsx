"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { RiwayatPenerimaanRow } from "@/lib/barang-masuk-constants";
import {
  formatIdrCurrency,
  formatUnitCostIdr,
} from "@/lib/valuasi-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isArchived?: boolean;
}

interface SupplierOption {
  id: number;
  kodePemasok: string;
  namaPemasok: string;
}

interface Props {
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function RiwayatPenerimaanClient({ warehouses, suppliers }: Props) {
  const [items, setItems] = useState<RiwayatPenerimaanRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [pemasokId, setPemasokId] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const buildFilterParams = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (gudangId) params.set("gudangId", gudangId);
      if (pemasokId) params.set("pemasokId", pemasokId);
      if (status) params.set("status", status);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          params.set(k, v);
        }
      }
      return params;
    },
    [q, gudangId, pemasokId, status, from, to]
  );

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = buildFilterParams({
        page: String(page),
        pageSize: "25",
      });
      const res = await fetch(`/api/barang-masuk/riwayat?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Riwayat Penerimaan.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Terjadi kesalahan jaringan saat memuat Riwayat Penerimaan.");
    } finally {
      setLoading(false);
    }
  }, [buildFilterParams, page]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const exportUrl = (format: "csv" | "xlsx" | "pdf") =>
    `/api/barang-masuk/riwayat?${buildFilterParams({ format }).toString()}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Riwayat Penerimaan
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Tampilan baca tingkat baris seluruh Mutasi Stok MASUK terposting,
            termasuk penanda Di-VOID dan baris Legacy v1.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportUrl("csv")}
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-xs font-medium text-[#E5E5EA] hover:border-[#00E5FF]/50 hover:text-white"
          >
            Ekspor CSV
          </a>
          <a
            href={exportUrl("xlsx")}
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-xs font-medium text-[#E5E5EA] hover:border-[#00E5FF]/50 hover:text-white"
          >
            Ekspor XLSX
          </a>
          <a
            href={exportUrl("pdf")}
            className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-2 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
          >
            Ekspor PDF
          </a>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari Nomor Dokumen / SKU / Barang / Pemasok..."
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none lg:col-span-2"
          />

          <select
            value={gudangId}
            onChange={(e) => {
              setGudangId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Gudang</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.kodeGudang} — {w.namaGudang}
                {w.isArchived ? " (Arsip)" : ""}
              </option>
            ))}
          </select>

          <select
            value={pemasokId}
            onChange={(e) => {
              setPemasokId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Pemasok</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.kodePemasok} — {s.namaPemasok}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Status</option>
            <option value="TERPOSTING">Terposting</option>
            <option value="DI_VOID">Di-VOID</option>
            <option value="LEGACY">Legacy v1</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setQ("");
              setGudangId("");
              setPemasokId("");
              setStatus("");
              setFrom("");
              setTo("");
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm text-[#E5E5EA] hover:bg-[#2C2C2E]"
          >
            Reset
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs text-[#98989D]">Dari:</label>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-[#98989D]">Sampai:</label>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <span className="ml-auto text-xs text-[#98989D]">
            Total: <strong className="text-white">{total}</strong> baris
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Read-Only Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Gudang</th>
                <th className="px-4 py-3">Pemasok</th>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3 text-right">Jumlah</th>
                <th className="px-4 py-3 text-right">Harga Beli</th>
                <th className="px-4 py-3 text-right">Subtotal</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat Riwayat Penerimaan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada baris penerimaan yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={row.mutasiId}
                    className="transition hover:bg-[#252525]/60"
                  >
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {formatDateTime(row.receivedAt ?? row.createdAt)}
                      <div className="text-[11px] text-[#98989D]">
                        {row.createdByUsername}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {row.isLegacyV1 ? (
                        <span className="inline-flex rounded-full border border-[#FF9F0A]/40 bg-[#FF9F0A]/10 px-2.5 py-0.5 text-xs font-medium text-[#FF9F0A]">
                          Legacy v1
                        </span>
                      ) : row.documentId ? (
                        <Link
                          href={`/barang-masuk/${row.documentId}`}
                          className="font-mono text-xs font-medium text-[#00E5FF] hover:underline"
                        >
                          {row.documentNumber}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs text-[#E5E5EA]">
                          {row.documentNumber}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-white">
                      <div>{row.gudangNama}</div>
                      {row.lokasiKode && (
                        <div className="text-[#98989D]">{row.lokasiKode}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {row.pemasokNama ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#00E5FF]">
                        {row.kodeSku}
                      </div>
                      <div className="text-xs font-medium text-white">
                        {row.namaBarang}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white">
                      {row.quantity}{" "}
                      <span className="text-xs text-[#98989D]">
                        {row.satuanName}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-[#E5E5EA]">
                      {formatUnitCostIdr(row.unitCost)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-white">
                      {formatIdrCurrency(row.totalCostDelta)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {row.isVoided ? (
                          <span className="inline-flex rounded-full border border-[#FF453A]/40 bg-[#FF453A]/10 px-2.5 py-0.5 text-xs font-medium text-[#FF453A]">
                            Di-VOID
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full border border-[#32D74B]/40 bg-[#32D74B]/10 px-2.5 py-0.5 text-xs font-medium text-[#32D74B]">
                            Terposting
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#2C2C2E] px-4 py-3 text-sm text-[#98989D]">
            <span>
              Halaman {page} dari {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1 text-xs text-white disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1 text-xs text-white disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
