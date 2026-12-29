"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  RETUR_PEMBELIAN_SOURCE_TYPE_LABEL,
  RETUR_PEMBELIAN_SOURCE_TYPES,
  RETUR_PEMBELIAN_STATUS_META,
  RETUR_PEMBELIAN_STATUSES,
  type ReturPembelianListItem,
} from "@/lib/retur-pembelian-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface SupplierOption {
  id: number;
  kodePemasok: string;
  namaPemasok: string;
}

interface ReturListClientProps {
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
  canCreate: boolean;
}

function formatIdr(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return "Rp 0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 2,
  }).format(num);
}

export function ReturListClient({
  warehouses,
  suppliers,
  canCreate,
}: ReturListClientProps) {
  const [items, setItems] = useState<ReturPembelianListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sourceType, setSourceType] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [pemasokId, setPemasokId] = useState("");

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (sourceType) params.set("sourceType", sourceType);
      if (gudangId) params.set("gudangId", gudangId);
      if (pemasokId) params.set("pemasokId", pemasokId);

      const res = await fetch(`/api/retur-pembelian?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat daftar Retur Pembelian.");
        return;
      }
      setItems(json.items ?? []);
      setTotal(json.total ?? 0);
    } catch {
      setError("Terjadi kesalahan jaringan saat memuat Retur Pembelian.");
    } finally {
      setLoading(false);
    }
  }, [page, q, status, sourceType, gudangId, pemasokId]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Retur Pembelian
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola pengembalian barang dari Gudang ke Pemasok berdasarkan Barang
            Masuk, Pesanan Pembelian, atau retur langsung.
          </p>
        </div>
        {canCreate && (
          <Link
            href="/pembelian/retur/buat"
            className="inline-flex items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2.5 text-sm font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF]"
          >
            + Buat Retur Pembelian
          </Link>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nomor RET, pemasok, alasan..."
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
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
            {RETUR_PEMBELIAN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {RETUR_PEMBELIAN_STATUS_META[s].label}
              </option>
            ))}
          </select>
          <select
            value={sourceType}
            onChange={(e) => {
              setSourceType(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Sumber</option>
            {RETUR_PEMBELIAN_SOURCE_TYPES.map((st) => (
              <option key={st} value={st}>
                {RETUR_PEMBELIAN_SOURCE_TYPE_LABEL[st]}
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
                [{w.kodeGudang}] {w.namaGudang}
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
                [{s.kodePemasok}] {s.namaPemasok}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#98989D]">
            Memuat dokumen Retur Pembelian...
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#98989D]">
            Belum ada dokumen Retur Pembelian.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
              <thead className="bg-[#121212] text-xs font-medium text-[#98989D]">
                <tr>
                  <th className="px-4 py-3">Nomor Dokumen</th>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Pemasok</th>
                  <th className="px-4 py-3">Gudang</th>
                  <th className="px-4 py-3">Referensi / Sumber</th>
                  <th className="px-4 py-3">Alasan</th>
                  <th className="px-4 py-3 text-right">Jumlah / Nilai MWA</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E]">
                {items.map((row) => {
                  const meta = RETUR_PEMBELIAN_STATUS_META[row.status];
                  return (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-[#252525]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                        <Link
                          href={`/pembelian/retur/${row.id}`}
                          className="font-semibold text-[#00E5FF] hover:underline"
                        >
                          {row.documentNumber}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#98989D]">
                        {new Date(row.returnedAt).toLocaleDateString("id-ID")}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">
                          {row.pemasokNama}
                        </div>
                        <div className="font-mono text-xs text-[#98989D]">
                          {row.pemasokKode}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-white">
                        <div>{row.gudangNama}</div>
                        <div className="font-mono text-[#98989D]">
                          {row.gudangKode}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        <div className="text-[#98989D]">
                          {RETUR_PEMBELIAN_SOURCE_TYPE_LABEL[row.sourceType]}
                        </div>
                        {row.barangMasukNumber && (
                          <div className="font-mono text-[#00E5FF]">
                            {row.barangMasukNumber}
                          </div>
                        )}
                        {row.pesananPembelianNumber && (
                          <div className="font-mono text-[#98989D]">
                            {row.pesananPembelianNumber}
                          </div>
                        )}
                      </td>
                      <td className="max-w-[180px] truncate px-4 py-3 text-xs text-white">
                        {row.reason}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <div className="text-white">
                          {Number(row.totalQuantity)} ({row.lineCount} baris)
                        </div>
                        <div className="text-[#98989D]">
                          {row.status === "TERPOSTING" ||
                          row.status === "DI_VOID"
                            ? formatIdr(row.totalValue)
                            : "—"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D]">
            <span>
              Halaman {page} dari {totalPages} ({total} dokumen)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-[#2C2C2E] px-3 py-1.5 text-white disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-[#2C2C2E] px-3 py-1.5 text-white disabled:opacity-40"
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
