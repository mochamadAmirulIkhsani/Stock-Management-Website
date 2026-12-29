"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  PR_STATUS_BADGE_CLASSES,
  PR_STATUS_LABELS,
  PR_STATUSES,
  type PermintaanPembelianListItem,
  type PrStatus,
} from "@/lib/permintaan-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface Props {
  warehouses: Array<{ id: number; kodeGudang: string; namaGudang: string }>;
  canCreate: boolean;
  canCreatePo: boolean;
}

export function PrListClient({ warehouses, canCreate, canCreatePo }: Props) {
  const router = useRouter();
  const [items, setItems] = useState<PermintaanPembelianListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [gudangId, setGudangId] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (status) sp.set("status", status);
      if (gudangId) sp.set("gudangId", gudangId);
      sp.set("page", String(page));
      const res = await fetch(`/api/permintaan-pembelian?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat data PR.");
      setItems(data.items ?? []);
      setTotalPages(data.totalPages ?? 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data PR.");
    } finally {
      setLoading(false);
    }
  }, [q, status, gudangId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#F5F5F7]">
            Permintaan Pembelian (PR)
          </h1>
          <p className="text-sm text-[#98989D]">
            Kelola permintaan pengadaan barang dan konversi ke Pesanan Pembelian.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreatePo && selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() =>
                router.push(
                  `/pembelian/pesanan/buat?prIds=${selectedIds.join(",")}`
                )
              }
              className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/15 px-3.5 py-2 text-sm font-medium text-[#00E5FF] hover:bg-[#00E5FF]/25"
            >
              Konversi {selectedIds.length} PR ke PO
            </button>
          )}
          {canCreate && (
            <Link
              href="/pembelian/permintaan/buat"
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0B0B0D] hover:bg-[#00E5FF]/90"
            >
              + Buat PR
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-3 rounded-xl border border-[#2E2E2E] bg-[#181818] p-4 sm:grid-cols-3">
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Cari nomor PR, gudang, catatan..."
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
          {PR_STATUSES.map((st) => (
            <option key={st} value={st}>
              {PR_STATUS_LABELS[st]}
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
              {canCreatePo && <th className="px-3 py-3 w-10">Pilih</th>}
              <th className="px-4 py-3">Nomor PR</th>
              <th className="px-4 py-3">Gudang Tujuan</th>
              <th className="px-4 py-3">Dibutuhkan</th>
              <th className="px-4 py-3 text-right">Baris</th>
              <th className="px-4 py-3 text-right">Estimasi</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252525]">
            {loading ? (
              <tr>
                <td
                  colSpan={canCreatePo ? 7 : 6}
                  className="px-4 py-8 text-center text-[#98989D]"
                >
                  Memuat data...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={canCreatePo ? 7 : 6}
                  className="px-4 py-8 text-center text-[#98989D]"
                >
                  Belum ada Permintaan Pembelian.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const convertible =
                  item.status === "DISETUJUI" ||
                  item.status === "DIKONVERSI_SEBAGIAN";
                return (
                  <tr
                    key={item.id}
                    className="hover:bg-[#222222] transition-colors"
                  >
                    {canCreatePo && (
                      <td className="px-3 py-3">
                        {convertible && (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() => toggleSelect(item.id)}
                            aria-label={`Pilih ${item.documentNumber}`}
                          />
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 font-mono font-medium text-[#00E5FF]">
                      <Link
                        href={`/pembelian/permintaan/${item.id}`}
                        className="hover:underline"
                      >
                        {item.documentNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[#F5F5F7]">
                      {item.gudangKode} — {item.gudangNama}
                    </td>
                    <td className="px-4 py-3 text-[#98989D]">
                      {item.neededByDate
                        ? new Date(item.neededByDate).toLocaleDateString("id-ID")
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right text-[#F5F5F7]">
                      {item.itemCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#F5F5F7]">
                      {formatIdrCurrency(item.totalEstimatedIdr)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${PR_STATUS_BADGE_CLASSES[item.status as PrStatus]}`}
                      >
                        {PR_STATUS_LABELS[item.status as PrStatus]}
                      </span>
                    </td>
                  </tr>
                );
              })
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
