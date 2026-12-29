"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  BARANG_KELUAR_REASON_LABELS,
  BARANG_KELUAR_REASONS,
  type RiwayatPengeluaranRow,
} from "@/lib/barang-keluar-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isArchived?: boolean;
}

interface CustomerOption {
  id: number;
  kodePelanggan: string;
  namaPelanggan: string;
}

interface ProductOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  isArchived?: boolean;
}

interface RiwayatPengeluaranClientProps {
  warehouses: WarehouseOption[];
  customers: CustomerOption[];
  products: ProductOption[];
}

function formatDateTimeId(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function RiwayatPengeluaranClient({
  warehouses,
  customers,
  products,
}: RiwayatPengeluaranClientProps) {
  const [items, setItems] = useState<RiwayatPengeluaranRow[]>([]);
  const [q, setQ] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [pelangganId, setPelangganId] = useState("");
  const [barangId, setBarangId] = useState("");
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildQueryParams = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (gudangId) params.set("gudangId", gudangId);
      if (pelangganId) params.set("pelangganId", pelangganId);
      if (barangId) params.set("barangId", barangId);
      if (reason) params.set("reason", reason);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          params.set(k, v);
        }
      }
      return params.toString();
    },
    [q, gudangId, pelangganId, barangId, reason, from, to]
  );

  const loadRiwayat = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildQueryParams({ page: String(page), pageSize: "20" });
      const res = await fetch(`/api/barang-keluar/riwayat?${qs}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Riwayat Pengeluaran.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, page]);

  useEffect(() => {
    void loadRiwayat();
  }, [loadRiwayat]);

  function resetFilters() {
    setQ("");
    setGudangId("");
    setPelangganId("");
    setBarangId("");
    setReason("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Riwayat Pengeluaran</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Catatan baca-saja tingkat baris seluruh Mutasi Stok KELUAR termasuk dokumen Terposting, Di-VOID, dan data Legacy v1.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/barang-keluar/riwayat?${buildQueryParams({ format: "csv" })}`}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-xs font-medium text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
          >
            Ekspor CSV
          </a>
          <a
            href={`/api/barang-keluar/riwayat?${buildQueryParams({ format: "xlsx" })}`}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-xs font-medium text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
          >
            Ekspor XLSX
          </a>
          <a
            href={`/api/barang-keluar/riwayat?${buildQueryParams({ format: "pdf" })}`}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-xs font-medium text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
          >
            Ekspor PDF
          </a>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="riwayat-q"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Pencarian
            </label>
            <input
              id="riwayat-q"
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="No. Dokumen, SKU, Barang, Pelanggan..."
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="riwayat-gudang"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Gudang
            </label>
            <select
              id="riwayat-gudang"
              value={gudangId}
              onChange={(e) => {
                setGudangId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={String(w.id)}>
                  {w.kodeGudang} — {w.namaGudang}
                  {w.isArchived ? " (Arsip)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="riwayat-pelanggan"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Pelanggan
            </label>
            <select
              id="riwayat-pelanggan"
              value={pelangganId}
              onChange={(e) => {
                setPelangganId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Pelanggan</option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.kodePelanggan} — {c.namaPelanggan}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="riwayat-reason"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Alasan Pengeluaran
            </label>
            <select
              id="riwayat-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Alasan</option>
              {BARANG_KELUAR_REASONS.map((r) => (
                <option key={r} value={r}>
                  {BARANG_KELUAR_REASON_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="riwayat-barang"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Barang
            </label>
            <select
              id="riwayat-barang"
              value={barangId}
              onChange={(e) => {
                setBarangId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Barang</option>
              {products.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.kodeSku} — {p.namaBarang}
                  {p.isArchived ? " (Arsip)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="riwayat-from"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Dari Tanggal
            </label>
            <input
              id="riwayat-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="riwayat-to"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Sampai Tanggal
            </label>
            <input
              id="riwayat-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm font-medium text-[#98989D] hover:text-white"
            >
              Reset Filter
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#252525] text-xs uppercase text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Alasan</th>
                <th className="px-4 py-3">Gudang</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3 text-right">Jumlah</th>
                <th className="px-4 py-3 text-right">Subtotal Jual</th>
                <th className="px-4 py-3">Penanda</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#98989D]">
                    Memuat Riwayat Pengeluaran...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#98989D]">
                    Belum ada baris pengeluaran yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr
                    key={row.mutasiId}
                    className={`transition-colors hover:bg-[#252525]/50 ${
                      row.isVoided ? "opacity-65" : ""
                    }`}
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-[#98989D]">
                      {formatDateTimeId(row.issuedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                      {row.documentId && row.documentNumber ? (
                        <Link
                          href={`/barang-keluar/${row.documentId}`}
                          className="text-[#00E5FF] hover:underline"
                        >
                          {row.documentNumber}
                        </Link>
                      ) : row.documentNumber ? (
                        <span className="text-white">{row.documentNumber}</span>
                      ) : (
                        <span className="text-[#98989D]">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-white">
                      {row.reason
                        ? BARANG_KELUAR_REASON_LABELS[row.reason]
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-white">
                      {row.gudangNama}
                    </td>
                    <td className="px-4 py-3 text-white">
                      {row.pelangganNama ?? (
                        <span className="text-[#98989D]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">
                        {row.namaBarang}
                      </div>
                      <div className="font-mono text-xs text-[#98989D]">
                        {row.kodeSku}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                      {row.quantity} {row.satuanName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                      {row.subtotalJual !== null
                        ? formatIdrCurrency(row.subtotalJual)
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.isLegacyV1 && (
                          <span className="inline-flex rounded-full border border-[#FF9F0A]/40 bg-[#FF9F0A]/15 px-2 py-0.5 text-xs font-medium text-[#FF9F0A]">
                            Legacy v1
                          </span>
                        )}
                        {row.isVoided && (
                          <span className="inline-flex rounded-full border border-[#FF453A]/40 bg-[#FF453A]/15 px-2 py-0.5 text-xs font-medium text-[#FF453A]">
                            Di-VOID
                          </span>
                        )}
                        {!row.isLegacyV1 && !row.isVoided && (
                          <span className="inline-flex rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2 py-0.5 text-xs font-medium text-[#32D74B]">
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

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Menampilkan halaman {page} dari {totalPages} (total {total} baris)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-white disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-white disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
