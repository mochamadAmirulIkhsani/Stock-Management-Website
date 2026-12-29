"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  BARANG_KELUAR_REASON_LABELS,
  BARANG_KELUAR_REASONS,
  BARANG_KELUAR_STATUS_BADGE_CLASSES,
  BARANG_KELUAR_STATUS_LABELS,
  BARANG_KELUAR_STATUSES,
  type BarangKeluarListItem,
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

interface BarangKeluarListClientProps {
  warehouses: WarehouseOption[];
  customers: CustomerOption[];
  canCreate: boolean;
}

function formatDateTimeId(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function BarangKeluarListClient({
  warehouses,
  customers,
  canCreate,
}: BarangKeluarListClientProps) {
  const [items, setItems] = useState<BarangKeluarListItem[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [pelangganId, setPelangganId] = useState("");
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
      });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (gudangId) params.set("gudangId", gudangId);
      if (pelangganId) params.set("pelangganId", pelangganId);
      if (reason) params.set("reason", reason);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/barang-keluar?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar Barang Keluar.");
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
  }, [page, q, status, gudangId, pelangganId, reason, from, to]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  function resetFilters() {
    setQ("");
    setStatus("");
    setGudangId("");
    setPelangganId("");
    setReason("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Semua Barang Keluar</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola dokumen pengeluaran Barang multi-baris, status posting, dan pembatalan VOID.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/barang-keluar/riwayat"
            className="inline-flex items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm font-medium text-white transition-colors hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
          >
            Riwayat Pengeluaran
          </Link>
          {canCreate && (
            <Link
              href="/barang-keluar/catat"
              className="inline-flex items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF]"
            >
              + Catat Barang Keluar
            </Link>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="bk-search"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Pencarian
            </label>
            <input
              id="bk-search"
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Nomor Dokumen, referensi, Pelanggan..."
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="bk-status"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Status
            </label>
            <select
              id="bk-status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Semua Status</option>
              {BARANG_KELUAR_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {BARANG_KELUAR_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="bk-reason"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Alasan Pengeluaran
            </label>
            <select
              id="bk-reason"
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

          <div>
            <label
              htmlFor="bk-gudang"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Gudang Asal
            </label>
            <select
              id="bk-gudang"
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
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="bk-pelanggan"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Pelanggan
            </label>
            <select
              id="bk-pelanggan"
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
              htmlFor="bk-from"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Dari Tanggal
            </label>
            <input
              id="bk-from"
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
              htmlFor="bk-to"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Sampai Tanggal
            </label>
            <input
              id="bk-to"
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
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm font-medium text-[#98989D] transition-colors hover:text-white"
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
            <thead className="bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3 font-semibold">Nomor Dokumen</th>
                <th className="px-4 py-3 font-semibold">Tanggal</th>
                <th className="px-4 py-3 font-semibold">Gudang Asal</th>
                <th className="px-4 py-3 font-semibold">Alasan</th>
                <th className="px-4 py-3 font-semibold">Pelanggan</th>
                <th className="px-4 py-3 text-right font-semibold">Baris / Jumlah</th>
                <th className="px-4 py-3 text-right font-semibold">Total Nilai Jual</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#98989D]">
                    Memuat dokumen Barang Keluar...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#98989D]">
                    Belum ada dokumen Barang Keluar yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[#252525]/60"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-[#00E5FF]">
                      <Link
                        href={`/barang-keluar/${item.id}`}
                        className="hover:underline"
                      >
                        {item.documentNumber}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[#98989D]">
                      {formatDateTimeId(item.issuedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-white">
                      <span className="font-mono text-xs text-[#98989D]">
                        {item.gudangKode}
                      </span>{" "}
                      {item.gudangNama}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-white">
                      {BARANG_KELUAR_REASON_LABELS[item.reason]}
                    </td>
                    <td className="px-4 py-3 text-white">
                      {item.pelangganNama ? (
                        <div>
                          <div className="font-medium">{item.pelangganNama}</div>
                          <div className="font-mono text-xs text-[#98989D]">
                            {item.pelangganKode}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#98989D]">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                      {item.lineCount} baris ({item.totalQuantity})
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                      {item.totalNilaiJual !== null
                        ? formatIdrCurrency(item.totalNilaiJual)
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${BARANG_KELUAR_STATUS_BADGE_CLASSES[item.status]}`}
                      >
                        {BARANG_KELUAR_STATUS_LABELS[item.status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Link
                        href={`/barang-keluar/${item.id}`}
                        className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
                      >
                        Detail
                      </Link>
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
            Menampilkan halaman {page} dari {totalPages} (total {total} dokumen)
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
