"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  BARANG_MASUK_SOURCE_TYPE_LABEL,
  BARANG_MASUK_STATUS_META,
  BARANG_MASUK_STATUSES,
  type BarangMasukListItem,
} from "@/lib/barang-masuk-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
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
  canCreate: boolean;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function BarangMasukListClient({
  warehouses,
  suppliers,
  canCreate,
}: Props) {
  const [items, setItems] = useState<BarangMasukListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [pemasokId, setPemasokId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "20");
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (gudangId) params.set("gudangId", gudangId);
      if (pemasokId) params.set("pemasokId", pemasokId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/barang-masuk?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar Barang Masuk.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Terjadi kesalahan jaringan saat memuat daftar Barang Masuk.");
    } finally {
      setLoading(false);
    }
  }, [page, q, status, gudangId, pemasokId, from, to]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const handleResetFilters = () => {
    setQ("");
    setStatus("");
    setGudangId("");
    setPemasokId("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Semua Barang Masuk
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola dokumen penerimaan barang multi-baris, status draf, posting
            stok, dan pembatalan VOID.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/barang-masuk/riwayat"
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2 text-sm font-medium text-[#E5E5EA] transition hover:border-[#00E5FF]/50 hover:text-white"
          >
            Riwayat Penerimaan
          </Link>
          {canCreate && (
            <Link
              href="/barang-masuk/catat"
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#33ECFF]"
            >
              + Catat Barang Masuk
            </Link>
          )}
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
            placeholder="Cari Nomor Dokumen / Ref / Pemasok..."
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none lg:col-span-2"
          />

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Status</option>
            {BARANG_MASUK_STATUSES.map((st) => (
              <option key={st} value={st}>
                {BARANG_MASUK_STATUS_META[st].label}
              </option>
            ))}
          </select>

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

          <button
            type="button"
            onClick={handleResetFilters}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm text-[#E5E5EA] transition hover:bg-[#2C2C2E]"
          >
            Reset Filter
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
            Total: <strong className="text-white">{total}</strong> dokumen
          </span>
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
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Tanggal Terima</th>
                <th className="px-4 py-3">Gudang</th>
                <th className="px-4 py-3">Pemasok</th>
                <th className="px-4 py-3">Sumber</th>
                <th className="px-4 py-3 text-right">Baris</th>
                <th className="px-4 py-3 text-right">Total Nilai</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat dokumen Barang Masuk...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Belum ada dokumen Barang Masuk yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((doc) => {
                  const meta = BARANG_MASUK_STATUS_META[doc.status];
                  return (
                    <tr
                      key={doc.id}
                      className="transition hover:bg-[#252525]/60"
                    >
                      <td className="px-4 py-3 font-mono font-medium text-[#00E5FF]">
                        <Link
                          href={`/barang-masuk/${doc.id}`}
                          className="hover:underline"
                        >
                          {doc.documentNumber}
                        </Link>
                        {doc.externalRef && (
                          <div className="text-xs font-sans text-[#98989D]">
                            Ref: {doc.externalRef}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#E5E5EA]">
                        {formatDate(doc.receivedAt)}
                      </td>
                      <td className="px-4 py-3 text-white">
                        <div>{doc.gudangNama}</div>
                        <div className="text-xs text-[#98989D]">
                          {doc.gudangKode}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#E5E5EA]">
                        {doc.pemasokNama ?? (
                          <span className="text-[#636366]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#98989D]">
                        <div>
                          {BARANG_MASUK_SOURCE_TYPE_LABEL[doc.sourceType]}
                        </div>
                        {doc.pesananPembelianId &&
                          doc.pesananPembelianNumber && (
                            <Link
                              href={`/pembelian/pesanan/${doc.pesananPembelianId}`}
                              className="mt-0.5 inline-block font-mono text-[#00E5FF] hover:underline"
                            >
                              {doc.pesananPembelianNumber}
                            </Link>
                          )}
                      </td>
                      <td className="px-4 py-3 text-right text-[#E5E5EA]">
                        {doc.lineCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-white">
                        {formatIdrCurrency(doc.totalValue)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/barang-masuk/${doc.id}`}
                          className="rounded-md border border-[#2C2C2E] bg-[#252525] px-2.5 py-1 text-xs font-medium text-[#E5E5EA] hover:border-[#00E5FF]/50 hover:text-white"
                        >
                          Detail
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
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
