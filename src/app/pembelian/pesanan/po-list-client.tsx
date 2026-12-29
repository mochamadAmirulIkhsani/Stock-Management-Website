"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  PO_STATUS_BADGE_CLASSES,
  PO_STATUS_LABELS,
  PO_STATUSES,
  type PesananPembelianListItem,
  type PoStatus,
} from "@/lib/pesanan-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface Props {
  warehouses: Array<{ id: number; kodeGudang: string; namaGudang: string }>;
  suppliers: Array<{ id: number; kodePemasok: string; namaPemasok: string }>;
  canCreate: boolean;
}

export function PoListClient({ warehouses, suppliers, canCreate }: Props) {
  const [items, setItems] = useState<PesananPembelianListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [pemasokId, setPemasokId] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (status) sp.set("status", status);
      if (pemasokId) sp.set("pemasokId", pemasokId);
      if (gudangId) sp.set("gudangId", gudangId);
      sp.set("page", String(page));
      const res = await fetch(`/api/pesanan-pembelian?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat data PO.");
      setItems(data.items ?? []);
      setTotalPages(data.totalPages ?? 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data PO.");
    } finally {
      setLoading(false);
    }
  }, [q, status, pemasokId, gudangId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#F5F5F7]">
            Pesanan Pembelian (PO)
          </h1>
          <p className="text-sm text-[#98989D]">
            Buat pesanan langsung atau konversi dari Permintaan Pembelian.
          </p>
        </div>
        {canCreate && (
          <Link
            href="/pembelian/pesanan/buat"
            className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0B0B0D] hover:bg-[#00E5FF]/90"
          >
            + Buat PO
          </Link>
        )}
      </div>

      <div className="grid gap-3 rounded-xl border border-[#2E2E2E] bg-[#181818] p-4 sm:grid-cols-4">
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Cari nomor PO, pemasok..."
          className="rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#F5F5F7] placeholder-[#78787D]"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#F5F5F7]"
        >
          <option value="">Semua Status</option>
          {PO_STATUSES.map((st) => (
            <option key={st} value={st}>
              {PO_STATUS_LABELS[st]}
            </option>
          ))}
        </select>
        <select
          value={pemasokId}
          onChange={(e) => {
            setPemasokId(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#F5F5F7]"
        >
          <option value="">Semua Pemasok</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.kodePemasok} — {s.namaPemasok}
            </option>
          ))}
        </select>
        <select
          value={gudangId}
          onChange={(e) => {
            setGudangId(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-sm text-[#F5F5F7]"
        >
          <option value="">Semua Gudang</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.kodeGudang} — {w.namaGudang}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#2E2E2E] bg-[#181818]">
        <table className="min-w-full divide-y divide-[#2E2E2E] text-sm">
          <thead className="bg-[#121212] text-left text-xs uppercase tracking-wide text-[#98989D]">
            <tr>
              <th className="px-4 py-3">Nomor PO</th>
              <th className="px-4 py-3">Pemasok</th>
              <th className="px-4 py-3">Gudang</th>
              <th className="px-4 py-3">Estimasi Tiba</th>
              <th className="px-4 py-3 text-right">Grand Total</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252525]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#98989D]">
                  Memuat data...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#98989D]">
                  Belum ada Pesanan Pembelian.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr
                  key={item.id}
                  className="hover:bg-[#222222] transition-colors"
                >
                  <td className="px-4 py-3 font-mono font-medium text-[#00E5FF]">
                    <Link
                      href={`/pembelian/pesanan/${item.id}`}
                      className="hover:underline"
                    >
                      {item.documentNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-[#F5F5F7]">
                    {item.pemasokNama}
                  </td>
                  <td className="px-4 py-3 text-[#98989D]">
                    {item.gudangKode} — {item.gudangNama}
                  </td>
                  <td className="px-4 py-3 text-[#98989D]">
                    {new Date(item.expectedDate).toLocaleDateString("id-ID")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[#F5F5F7]">
                    {formatIdrCurrency(item.grandTotal)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${PO_STATUS_BADGE_CLASSES[item.status as PoStatus]}`}
                    >
                      {PO_STATUS_LABELS[item.status as PoStatus]}
                      {item.isShortClosed ? " (Short-Close)" : ""}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm text-[#98989D]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-[#2E2E2E] px-3 py-1.5 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span>
            Halaman {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-[#2E2E2E] px-3 py-1.5 disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      )}
    </div>
  );
}
