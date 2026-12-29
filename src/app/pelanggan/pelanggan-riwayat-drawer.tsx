"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  BARANG_KELUAR_REASON_LABELS,
  type PelangganRiwayatResponse,
} from "@/lib/barang-keluar-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface PelangganRiwayatDrawerProps {
  pelangganId: number;
  pelangganKode: string;
  pelangganNama: string;
  onClose: () => void;
}

function formatDateTimeId(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function PelangganRiwayatDrawer({
  pelangganId,
  pelangganKode,
  pelangganNama,
  onClose,
}: PelangganRiwayatDrawerProps) {
  const [data, setData] = useState<PelangganRiwayatResponse | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRiwayat = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/pelanggan/${pelangganId}/riwayat?page=${page}&pageSize=10`,
        { cache: "no-store" }
      );
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Gagal memuat Riwayat Pelanggan.");
        return;
      }
      setData(body);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [pelangganId, page]);

  useEffect(() => {
    void loadRiwayat();
  }, [loadRiwayat]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[#2C2C2E] bg-[#121212] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#2C2C2E] bg-[#1E1E1E] px-6 py-4">
          <div>
            <div className="font-mono text-xs text-[#00E5FF]">
              {pelangganKode}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-white">
              Riwayat Pelanggan — {pelangganNama}
            </h2>
            <p className="mt-0.5 text-xs text-[#98989D]">
              Hanya menampilkan dokumen Barang Keluar berstatus Terposting (mengecualikan Draft, Dibatalkan, dan Di-VOID).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-xs font-medium text-[#98989D] hover:text-white"
          >
            Tutup
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
              {error}
            </div>
          )}

          {/* Summary Cards */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
              <div className="text-xs text-[#98989D]">Jumlah Pengiriman</div>
              <div className="mt-1 font-mono text-xl font-bold text-white">
                {data ? data.summary.totalPengiriman : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
              <div className="text-xs text-[#98989D]">Total Kuantitas</div>
              <div className="mt-1 font-mono text-xl font-bold text-white">
                {data ? data.summary.totalKuantitas : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
              <div className="text-xs text-[#98989D]">Total Nilai Jual</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#00E5FF]">
                {data ? formatIdrCurrency(data.summary.totalNilaiJual) : "—"}
              </div>
            </div>
          </div>

          {/* Documents List */}
          <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
                <thead className="bg-[#252525] text-xs uppercase text-[#98989D]">
                  <tr>
                    <th className="px-4 py-3">Nomor Dokumen</th>
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">Gudang</th>
                    <th className="px-4 py-3 text-right">Kuantitas</th>
                    <th className="px-4 py-3 text-right">Nilai Jual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2C2C2E]">
                  {loading ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-8 text-center text-[#98989D]"
                      >
                        Memuat riwayat pengiriman...
                      </td>
                    </tr>
                  ) : !data || data.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-8 text-center text-[#98989D]"
                      >
                        Belum ada dokumen Barang Keluar Terposting untuk Pelanggan ini.
                      </td>
                    </tr>
                  ) : (
                    data.items.map((doc) => (
                      <tr key={doc.id} className="hover:bg-[#252525]/50">
                        <td className="whitespace-nowrap px-4 py-3">
                          <Link
                            href={`/barang-keluar/${doc.id}`}
                            className="font-mono text-xs font-medium text-[#00E5FF] hover:underline"
                          >
                            {doc.documentNumber}
                          </Link>
                          <div className="text-xs text-[#98989D]">
                            {BARANG_KELUAR_REASON_LABELS[doc.reason]}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-[#98989D]">
                          {formatDateTimeId(doc.issuedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-white">
                          {doc.gudangNama}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-white">
                          {doc.totalQuantity} ({doc.lineCount} baris)
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-white">
                          {doc.totalNilaiJual !== null
                            ? formatIdrCurrency(doc.totalNilaiJual)
                            : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {data && data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D]">
                <span>
                  Halaman {data.page} / {data.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-[#2C2C2E] px-2.5 py-1 text-white disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={page >= data.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(data.totalPages, p + 1))
                    }
                    className="rounded border border-[#2C2C2E] px-2.5 py-1 text-white disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
