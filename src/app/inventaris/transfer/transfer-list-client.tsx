"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  TRANSFER_MODE_LABELS,
  TRANSFER_STATUSES,
  TRANSFER_STATUS_BADGE_CLASSES,
  TRANSFER_STATUS_LABELS,
  type TransferMode,
  type TransferStatus,
  type TransferStokSummaryView,
} from "@/lib/transfer-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isArchived: boolean;
}

interface TransferListResponse {
  items: TransferStokSummaryView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  defaultTransferMode: TransferMode;
}

interface TransferListClientProps {
  initialData: TransferListResponse;
  warehouses: WarehouseOption[];
  canCreate: boolean;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function TransferListClient({
  initialData,
  warehouses,
  canCreate,
}: TransferListClientProps) {
  const [data, setData] = useState<TransferListResponse>(initialData);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>("ALL");
  const [sourceGudangId, setSourceGudangId] = useState<string>("");
  const [destGudangId, setDestGudangId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchList = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (q.trim()) params.set("q", q.trim());
        if (status && status !== "ALL") params.set("status", status);
        if (sourceGudangId) params.set("sourceGudangId", sourceGudangId);
        if (destGudangId) params.set("destGudangId", destGudangId);
        params.set("page", String(nextPage));
        params.set("pageSize", "20");

        const res = await fetch(`/api/transfer-stok?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error ?? "Gagal memuat daftar Transfer Stok.");
        }
        setData(json as TransferListResponse);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Gagal memuat daftar Transfer Stok."
        );
      } finally {
        setLoading(false);
      }
    },
    [q, status, sourceGudangId, destGudangId]
  );

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    void fetchList(1);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Transfer Stok</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Perpindahan Barang antar Gudang dengan mode Dua Tahap atau Terima
            Langsung.
          </p>
        </div>

        {canCreate && (
          <Link
            href="/inventaris/transfer/buat"
            className="inline-flex items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#00E5FF]/90"
          >
            + Buat Transfer Stok
          </Link>
        )}
      </div>

      {/* Filter bar */}
      <form
        onSubmit={handleFilterSubmit}
        className="grid gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari Nomor Dokumen atau catatan..."
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
        />

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="ALL">Semua Status</option>
          {TRANSFER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TRANSFER_STATUS_LABELS[s]}
            </option>
          ))}
        </select>

        <select
          value={sourceGudangId}
          onChange={(e) => setSourceGudangId(e.target.value)}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Gudang Asal</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.kodeGudang} — {w.namaGudang}
            </option>
          ))}
        </select>

        <select
          value={destGudangId}
          onChange={(e) => setDestGudangId(e.target.value)}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Gudang Tujuan</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.kodeGudang} — {w.namaGudang}
            </option>
          ))}
        </select>

        <button
          type="submit"
          disabled={loading}
          className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-4 py-2 text-sm font-medium text-[#00E5FF] transition hover:bg-[#00E5FF]/20 disabled:opacity-50"
        >
          {loading ? "Memuat..." : "Terapkan Filter"}
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Rute Gudang</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3 text-right">Baris / Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Dibuat</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {data.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-[#98989D]"
                  >
                    Belum ada dokumen Transfer Stok yang sesuai filter.
                  </td>
                </tr>
              ) : (
                data.items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition hover:bg-[#252525]/70"
                  >
                    <td className="px-4 py-3 font-mono font-medium text-white">
                      <Link
                        href={`/inventaris/transfer/${item.id}`}
                        className="text-[#00E5FF] hover:underline"
                      >
                        {item.documentNumber}
                      </Link>
                      {item.notes && (
                        <p className="mt-0.5 max-w-xs truncate font-sans text-xs text-[#98989D]">
                          {item.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-white">
                      <div className="flex items-center gap-1.5 text-xs sm:text-sm">
                        <span>{item.sourceGudangNama}</span>
                        <span className="text-[#98989D]">→</span>
                        <span>{item.destGudangNama}</span>
                      </div>
                      <div className="text-xs text-[#98989D]">
                        {item.sourceGudangKode} → {item.destGudangKode}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {TRANSFER_MODE_LABELS[item.mode]}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-white">
                      <div>{item.itemCount} Barang</div>
                      <div className="text-xs text-[#98989D]">
                        Total {item.totalQuantity}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          TRANSFER_STATUS_BADGE_CLASSES[
                            item.status as TransferStatus
                          ]
                        }`}
                      >
                        {TRANSFER_STATUS_LABELS[item.status as TransferStatus]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      <div className="text-white">{item.createdByName}</div>
                      <div>{formatDateTime(item.createdAt)}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/inventaris/transfer/${item.id}`}
                        className="inline-flex rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-xs font-medium text-white transition hover:border-[#00E5FF] hover:text-[#00E5FF]"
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
            Menampilkan {data.items.length} dari {data.total} dokumen (Halaman{" "}
            {data.page} / {data.totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || data.page <= 1}
              onClick={() => void fetchList(data.page - 1)}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-white transition hover:border-[#00E5FF] disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={loading || data.page >= data.totalPages}
              onClick={() => void fetchList(data.page + 1)}
              className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-white transition hover:border-[#00E5FF] disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
