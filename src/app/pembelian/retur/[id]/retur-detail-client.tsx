"use client";

import Link from "next/link";
import { useState } from "react";
import {
  RETUR_PEMBELIAN_SOURCE_TYPE_LABEL,
  RETUR_PEMBELIAN_STATUS_META,
  type ReturPembelianDetail,
} from "@/lib/retur-pembelian-constants";

interface ReturDetailClientProps {
  initialDetail: ReturPembelianDetail;
  canManageDraft: boolean;
  canVoid: boolean;
}

function formatIdr(value: string | null): string {
  if (value === null) return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "Rp 0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 2,
  }).format(num);
}

export function ReturDetailClient({
  initialDetail,
  canManageDraft,
  canVoid,
}: ReturDetailClientProps) {
  const [detail, setDetail] = useState<ReturPembelianDetail>(initialDetail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidNote, setVoidNote] = useState("");

  const meta = RETUR_PEMBELIAN_STATUS_META[detail.status];

  async function handlePost() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/retur-pembelian/${detail.id}/post`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal memposting Retur Pembelian.");
        return;
      }
      setDetail(json.item);
      setSuccess("Retur Pembelian berhasil diposting ke Mutasi Stok.");
    } catch {
      setError("Terjadi kesalahan jaringan saat memposting.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/retur-pembelian/${detail.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: cancelNote.trim() || null }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal membatalkan draft Retur Pembelian.");
        return;
      }
      setDetail(json.item);
      setShowCancelModal(false);
      setCancelNote("");
      setSuccess("Draft Retur Pembelian telah dibatalkan.");
    } catch {
      setError("Terjadi kesalahan jaringan saat membatalkan.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid() {
    if (!voidNote.trim()) {
      setError("Alasan VOID wajib diisi.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/retur-pembelian/${detail.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: voidNote.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal melakukan VOID Retur Pembelian.");
        return;
      }
      setDetail(json.item);
      setShowVoidModal(false);
      setVoidNote("");
      setSuccess(
        "Retur Pembelian berhasil di-VOID. Sisa Stok dan kuota retur telah dipulihkan."
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat melakukan VOID.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold text-white">
              {detail.documentNumber}
            </h1>
            <span
              className={`inline-flex rounded-full border px-3 py-0.5 text-xs font-medium ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-[#98989D]">
            {RETUR_PEMBELIAN_SOURCE_TYPE_LABEL[detail.sourceType]} · Dibuat oleh{" "}
            <span className="text-white">{detail.createdByUsername}</span> pada{" "}
            {new Date(detail.createdAt).toLocaleString("id-ID")}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/pembelian/retur"
            className="rounded-lg border border-[#2C2C2E] px-3.5 py-2 text-sm text-[#98989D] hover:text-white"
          >
            Kembali
          </Link>
          {detail.status === "DRAFT" && canManageDraft && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePost()}
                className="rounded-lg bg-[#32D74B] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#46E15E] disabled:opacity-50"
              >
                {busy ? "Memproses..." : "Posting Retur"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCancelModal(true)}
                className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20 disabled:opacity-50"
              >
                Batalkan Draft
              </button>
            </>
          )}
          {detail.status === "TERPOSTING" && canVoid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowVoidModal(true)}
              className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20 disabled:opacity-50"
            >
              VOID Dokumen
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]">
          {success}
        </div>
      )}

      {/* Metadata card */}
      <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="text-xs text-[#98989D]">Gudang Asal</div>
          <div className="mt-1 text-sm font-medium text-white">
            [{detail.gudangKode}] {detail.gudangNama}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#98989D]">Pemasok Tujuan</div>
          <div className="mt-1 text-sm font-medium text-white">
            [{detail.pemasokKode}] {detail.pemasokNama}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#98989D]">Tanggal Retur</div>
          <div className="mt-1 font-mono text-sm text-white">
            {new Date(detail.returnedAt).toLocaleDateString("id-ID")}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#98989D]">Alasan Retur</div>
          <div className="mt-1 text-sm font-medium text-white">
            {detail.reason}
          </div>
        </div>
        {detail.barangMasukId && detail.barangMasukNumber && (
          <div>
            <div className="text-xs text-[#98989D]">Ref. Barang Masuk</div>
            <Link
              href={`/barang-masuk/${detail.barangMasukId}`}
              className="mt-1 inline-block font-mono text-sm text-[#00E5FF] hover:underline"
            >
              {detail.barangMasukNumber}
            </Link>
          </div>
        )}
        {detail.pesananPembelianId && detail.pesananPembelianNumber && (
          <div>
            <div className="text-xs text-[#98989D]">
              Ref. Pesanan Pembelian
            </div>
            <Link
              href={`/pembelian/pesanan/${detail.pesananPembelianId}`}
              className="mt-1 inline-block font-mono text-sm text-[#00E5FF] hover:underline"
            >
              {detail.pesananPembelianNumber}
            </Link>
          </div>
        )}
        <div>
          <div className="text-xs text-[#98989D]">Total Jumlah / Nilai MWA</div>
          <div className="mt-1 font-mono text-sm font-semibold text-white">
            {Number(detail.totalQuantity)} ·{" "}
            {detail.status === "TERPOSTING" || detail.status === "DI_VOID"
              ? formatIdr(detail.totalValue)
              : "Dihitung saat posting"}
          </div>
        </div>
        {detail.notes && (
          <div className="sm:col-span-2 lg:col-span-4">
            <div className="text-xs text-[#98989D]">Catatan</div>
            <div className="mt-1 text-sm text-white">{detail.notes}</div>
          </div>
        )}
        {detail.voidedAt && (
          <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/5 p-3 text-xs text-[#FF453A]">
            Di-VOID oleh <strong>{detail.voidedByUsername}</strong> pada{" "}
            {new Date(detail.voidedAt).toLocaleString("id-ID")} — Alasan:{" "}
            {detail.voidNote}
          </div>
        )}
        {detail.cancelledAt && (
          <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-[#98989D]/30 bg-[#121212] p-3 text-xs text-[#98989D]">
            Dibatalkan oleh <strong>{detail.cancelledByUsername}</strong> pada{" "}
            {new Date(detail.cancelledAt).toLocaleString("id-ID")}
            {detail.cancelNote ? ` — Catatan: ${detail.cancelNote}` : ""}
          </div>
        )}
      </div>

      {/* Items table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="border-b border-[#2C2C2E] px-5 py-3.5">
          <h2 className="text-base font-semibold text-white">
            Baris Barang Retur ({detail.items.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#121212] text-xs font-medium text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3">Lokasi</th>
                <th className="px-4 py-3 text-right">Jumlah Retur</th>
                <th className="px-4 py-3 text-right">Biaya Satuan (MWA)</th>
                <th className="px-4 py-3 text-right">Total Nilai</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {detail.items.map((item) => (
                <tr key={item.id} className="hover:bg-[#252525]">
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">
                      {item.namaBarang}
                    </div>
                    <div className="font-mono text-xs text-[#98989D]">
                      {item.kodeSku} · {item.satuanName}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-[#98989D]">
                    {item.lokasiKode
                      ? `[${item.lokasiKode}] ${item.lokasiNama}`
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-sm text-white">
                    {Number(item.quantity)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-[#98989D]">
                    {formatIdr(item.unitCostSnapshot)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-white">
                    {formatIdr(item.totalCostSnapshot)}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#98989D]">
                    {item.notes ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mutasi Stok Ledger */}
      {detail.mutasi.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
          <div className="border-b border-[#2C2C2E] px-5 py-3.5">
            <h2 className="text-base font-semibold text-white">
              Entri Mutasi Stok ({detail.mutasi.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-xs">
              <thead className="bg-[#121212] text-[#98989D]">
                <tr>
                  <th className="px-4 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5">Barang</th>
                  <th className="px-4 py-2.5">Jenis</th>
                  <th className="px-4 py-2.5 text-right">Perubahan</th>
                  <th className="px-4 py-2.5 text-right">Sisa Stok</th>
                  <th className="px-4 py-2.5 text-right">Biaya Satuan</th>
                  <th className="px-4 py-2.5 text-right">Delta Nilai</th>
                  <th className="px-4 py-2.5 text-right">Valuasi Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E] font-mono">
                {detail.mutasi.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-[#98989D]">
                      {new Date(m.createdAt).toLocaleString("id-ID")}
                    </td>
                    <td className="px-4 py-2.5 font-sans text-white">
                      [{m.kodeSku}] {m.namaBarang}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-white">
                      {m.type}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-2.5 text-right ${
                        Number(m.quantityDelta) < 0
                          ? "text-[#FF453A]"
                          : "text-[#32D74B]"
                      }`}
                    >
                      {Number(m.quantityDelta) > 0
                        ? `+${m.quantityDelta}`
                        : m.quantityDelta}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-white">
                      {m.resultingBalance}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-[#98989D]">
                      {formatIdr(m.unitCost)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-[#98989D]">
                      {formatIdr(m.totalCostDelta)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-white">
                      {formatIdr(m.resultingTotalValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cancel Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 space-y-4">
            <h3 className="text-lg font-semibold text-white">
              Batalkan Draft Retur?
            </h3>
            <textarea
              rows={3}
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
              placeholder="Catatan pembatalan (opsional)"
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D]"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancel()}
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Ya, Batalkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VOID Modal */}
      {showVoidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 space-y-4">
            <h3 className="text-lg font-semibold text-white">
              VOID Retur Pembelian?
            </h3>
            <p className="text-xs text-[#98989D]">
              VOID akan membalikkan seluruh entri mutasi RETUR_PEMBELIAN secara
              atomik, memulihkan Sisa Stok & Valuasi Stok MWA, serta mengurangi
              jumlah diretur pada Pesanan Pembelian tertaut.
            </p>
            <textarea
              rows={3}
              value={voidNote}
              onChange={(e) => setVoidNote(e.target.value)}
              placeholder="Masukkan alasan VOID (wajib)"
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVoidModal(false)}
                className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D]"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={busy || !voidNote.trim()}
                onClick={() => void handleVoid()}
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Konfirmasi VOID
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
