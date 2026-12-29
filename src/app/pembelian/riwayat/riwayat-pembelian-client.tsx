"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  getRiwayatPembelianStatusBadgeClass,
  RIWAYAT_PEMBELIAN_DOC_TYPE_LABELS,
  RIWAYAT_PEMBELIAN_STATUS_OPTIONS,
  type RiwayatPembelianRow,
} from "@/lib/riwayat-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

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

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
}

interface Props {
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
  items: BarangOption[];
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function RiwayatPembelianClient({
  warehouses,
  suppliers,
  items: barangOptions,
}: Props) {
  const [rows, setRows] = useState<RiwayatPembelianRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [documentType, setDocumentType] = useState("");
  const [status, setStatus] = useState("");
  const [pemasokId, setPemasokId] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [barangId, setBarangId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const buildFilterParams = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (documentType) params.set("documentType", documentType);
      if (status) params.set("status", status);
      if (pemasokId) params.set("pemasokId", pemasokId);
      if (gudangId) params.set("gudangId", gudangId);
      if (barangId) params.set("barangId", barangId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          params.set(k, v);
        }
      }
      return params;
    },
    [q, documentType, status, pemasokId, gudangId, barangId, from, to]
  );

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = buildFilterParams({
        page: String(page),
        pageSize: "25",
      });
      const res = await fetch(`/api/pembelian/riwayat?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat Riwayat Pembelian.");
        return;
      }
      setRows(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Terjadi kesalahan jaringan saat memuat Riwayat Pembelian.");
    } finally {
      setLoading(false);
    }
  }, [buildFilterParams, page]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const exportUrl = (format: "csv" | "xlsx" | "pdf") =>
    `/api/pembelian/riwayat?${buildFilterParams({ format }).toString()}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Riwayat Pembelian
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Riwayat terpadu seluruh dokumen Pesanan Pembelian (PO) dan Retur
            Pembelian (RET) dengan filter lengkap dan ekspor CSV, XLSX, dan PDF.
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
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 space-y-3">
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
            value={documentType}
            onChange={(e) => {
              setDocumentType(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Jenis (PO &amp; RET)</option>
            <option value="PO">Pesanan Pembelian (PO)</option>
            <option value="RET">Retur Pembelian (RET)</option>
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
            {RIWAYAT_PEMBELIAN_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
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
            onClick={() => {
              setQ("");
              setDocumentType("");
              setStatus("");
              setPemasokId("");
              setGudangId("");
              setBarangId("");
              setFrom("");
              setTo("");
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-sm text-[#E5E5EA] hover:bg-[#2C2C2E]"
          >
            Reset
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-center">
          <select
            value={gudangId}
            onChange={(e) => {
              setGudangId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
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
            value={barangId}
            onChange={(e) => {
              setBarangId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Barang</option>
            {barangOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.kodeSku} — {b.namaBarang}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <label className="text-xs text-[#98989D]">Dari:</label>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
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
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <span className="text-right text-xs text-[#98989D]">
            Total: <strong className="text-white">{total}</strong> dokumen
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Unified History Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Pemasok</th>
                <th className="px-4 py-3">Gudang</th>
                <th className="px-4 py-3 text-right">Jumlah</th>
                <th className="px-4 py-3 text-right">Nilai (IDR)</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Memuat Riwayat Pembelian...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada dokumen pembelian yang sesuai filter.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={`${row.documentType}-${row.documentId}`}
                    className="transition hover:bg-[#252525]/60"
                  >
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {formatDateTime(row.documentDate)}
                      <div className="text-[11px] text-[#98989D]">
                        {row.createdByUsername}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          row.documentType === "PO"
                            ? "border-[#0A84FF]/40 bg-[#0A84FF]/15 text-[#409CFF]"
                            : "border-[#FF9F0A]/40 bg-[#FF9F0A]/15 text-[#FF9F0A]"
                        }`}
                      >
                        {row.documentType}
                      </span>
                      <div className="mt-0.5 text-[11px] text-[#98989D]">
                        {RIWAYAT_PEMBELIAN_DOC_TYPE_LABELS[row.documentType]}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={row.detailHref}
                        className="font-mono text-xs font-medium text-[#00E5FF] hover:underline"
                      >
                        {row.documentNumber}
                      </Link>
                      {row.referenceNumber && (
                        <div className="text-[11px] text-[#98989D]">
                          Ref: {row.referenceNumber}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-white">
                      <div>{row.pemasokNama}</div>
                      <div className="font-mono text-[11px] text-[#98989D]">
                        {row.pemasokKode}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {row.gudangNama}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-white">
                      {row.totalQuantity}
                      <div className="text-[11px] text-[#98989D]">
                        {row.itemCount} baris
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-medium text-white">
                      {formatIdrCurrency(row.totalValueIdr)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${getRiwayatPembelianStatusBadgeClass(row.documentType, row.status)}`}
                      >
                        {row.statusLabel}
                      </span>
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
