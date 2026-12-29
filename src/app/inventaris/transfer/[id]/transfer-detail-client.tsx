"use client";

import Link from "next/link";
import { useState } from "react";
import {
  TRANSFER_MODE_LABELS,
  TRANSFER_STATUS_BADGE_CLASSES,
  TRANSFER_STATUS_LABELS,
  type TransferStatus,
  type TransferStokDetailView,
} from "@/lib/transfer-stok-constants";
import {
  TransferFormClient,
  type ActiveBarangOption,
  type ActiveWarehouseOption,
} from "../transfer-form-client";

interface TransferDetailClientProps {
  initialDetail: TransferStokDetailView;
  warehouses: ActiveWarehouseOption[];
  barangOptions: ActiveBarangOption[];
  canCreate: boolean;
  canReceive: boolean;
  canVoid: boolean;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function TransferDetailClient({
  initialDetail,
  warehouses,
  barangOptions,
  canCreate,
  canReceive,
  canVoid,
}: TransferDetailClientProps) {
  const [detail, setDetail] = useState<TransferStokDetailView>(initialDetail);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Modal state for cancel / void with note
  const [modalAction, setModalAction] = useState<"cancel" | "void" | null>(null);
  const [actionNote, setActionNote] = useState("");

  async function runAction(
    endpoint: string,
    payload: Record<string, unknown>,
    successText: string
  ) {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? "Gagal memproses aksi Transfer Stok.");
      }
      setDetail(json.item as TransferStokDetailView);
      setModalAction(null);
      setActionNote("");
      setSuccessMsg(successText);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memproses aksi Transfer Stok."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/inventaris/transfer"
              className="text-xs text-[#98989D] hover:text-white"
            >
              ← Transfer Stok
            </Link>
            <span className="text-[#2C2C2E]">/</span>
            <span className="font-mono text-lg font-semibold text-white">
              {detail.documentNumber}
            </span>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                TRANSFER_STATUS_BADGE_CLASSES[detail.status as TransferStatus]
              }`}
            >
              {TRANSFER_STATUS_LABELS[detail.status as TransferStatus]}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-[#E5E5EA]">
            <div>
              <span className="text-[#98989D]">Rute: </span>
              <span className="font-medium text-white">
                {detail.sourceGudangNama} ({detail.sourceGudangKode}) →{" "}
                {detail.destGudangNama} ({detail.destGudangKode})
              </span>
            </div>
            <div>
              <span className="text-[#98989D]">Mode: </span>
              <span>{TRANSFER_MODE_LABELS[detail.mode]}</span>
            </div>
          </div>

          {detail.notes && (
            <p className="text-sm text-[#98989D]">Catatan: {detail.notes}</p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {(detail.status === "DRAFT" || detail.status === "DITOLAK") &&
            canCreate &&
            !editing && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                  className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-xs font-medium text-white hover:border-[#00E5FF]"
                >
                  {detail.status === "DITOLAK" ? "Revisi Dokumen" : "Ubah Draft"}
                </button>

                {detail.mode === "TERIMA_LANGSUNG" && canReceive ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        `/api/transfer-stok/${detail.id}/dispatch`,
                        { directReceive: true },
                        "Transfer Stok berhasil diproses."
                      )
                    }
                    className="rounded-lg bg-[#32D74B] px-3 py-2 text-xs font-semibold text-[#121212] hover:bg-[#32D74B]/90 disabled:opacity-50"
                  >
                    {detail.status === "DITOLAK"
                      ? "Ajukan Ulang"
                      : "Kirim & Terima Langsung"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        `/api/transfer-stok/${detail.id}/dispatch`,
                        { directReceive: false },
                        "Transfer Stok berhasil diproses."
                      )
                    }
                    className="rounded-lg bg-[#00E5FF] px-3 py-2 text-xs font-semibold text-[#121212] hover:bg-[#00E5FF]/90 disabled:opacity-50"
                  >
                    {detail.status === "DITOLAK"
                      ? "Ajukan Ulang"
                      : "Kirim Transfer"}
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setActionNote("");
                    setModalAction("cancel");
                  }}
                  className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3 py-2 text-xs font-medium text-[#FF453A] hover:bg-[#FF453A]/20"
                >
                  Batalkan
                </button>
              </>
            )}

          {detail.status === "MENUNGGU_PERSETUJUAN" && canCreate && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  `/api/transfer-stok/${detail.id}/withdraw`,
                  {},
                  "Pengajuan Transfer Stok ditarik kembali ke Draft."
                )
              }
              className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              Tarik Kembali
            </button>
          )}

          {detail.status === "DALAM_PERJALANAN" && (
            <>
              {canReceive && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      `/api/transfer-stok/${detail.id}/receive`,
                      {},
                      "Transfer Stok berhasil diterima penuh di Gudang tujuan."
                    )
                  }
                  className="rounded-lg bg-[#32D74B] px-4 py-2 text-xs font-semibold text-[#121212] hover:bg-[#32D74B]/90 disabled:opacity-50"
                >
                  Terima Penuh
                </button>
              )}

              {(canCreate || canVoid) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setActionNote("");
                    setModalAction("cancel");
                  }}
                  className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3 py-2 text-xs font-medium text-[#FF453A] hover:bg-[#FF453A]/20"
                >
                  Batalkan Pengiriman
                </button>
              )}
            </>
          )}

          {detail.status === "DITERIMA" && canVoid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setActionNote("");
                setModalAction("void");
              }}
              className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-2 text-xs font-medium text-[#FF453A] hover:bg-[#FF453A]/20"
            >
              VOID Transfer
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-lg border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]">
          {successMsg}
        </div>
      )}

      {detail.status === "DITOLAK" && detail.rejectedReason && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-rose-200">
          <span className="font-semibold text-[#FF453A]">Ditolak: </span>
          {detail.rejectedReason}
        </div>
      )}

      {detail.status === "MENUNGGU_PERSETUJUAN" && (
        <div className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-4 py-3 text-sm text-[#00E5FF]">
          Transfer Stok sedang menunggu persetujuan. Tarik kembali untuk
          mengubah dokumen.
        </div>
      )}

      {/* Inline Draft Editor */}
      {editing && (detail.status === "DRAFT" || detail.status === "DITOLAK") && (
        <TransferFormClient
          warehouses={warehouses}
          barangOptions={barangOptions}
          defaultMode={detail.mode}
          canReceive={canReceive}
          existingDraft={detail}
          onSavedDraft={(updated) => {
            setDetail(updated);
            setEditing(false);
            setSuccessMsg("Perubahan Draft Transfer Stok berhasil disimpan.");
          }}
          onCancelEdit={() => setEditing(false)}
        />
      )}

      {/* Timeline metadata */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">Dibuat</div>
          <div className="mt-1 text-sm font-medium text-white">
            {detail.createdByName}
          </div>
          <div className="text-xs text-[#98989D]">
            {formatDateTime(detail.createdAt)}
          </div>
        </div>

        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">Dikirim</div>
          <div className="mt-1 text-sm font-medium text-white">
            {detail.dispatchedByName ?? "-"}
          </div>
          <div className="text-xs text-[#98989D]">
            {formatDateTime(detail.dispatchedAt)}
          </div>
        </div>

        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">Diterima</div>
          <div className="mt-1 text-sm font-medium text-white">
            {detail.receivedByName ?? "-"}
          </div>
          <div className="text-xs text-[#98989D]">
            {formatDateTime(detail.receivedAt)}
          </div>
        </div>

        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <div className="text-xs text-[#98989D]">
            {detail.status === "VOID" ? "Di-VOID" : "Pembatalan"}
          </div>
          <div className="mt-1 text-sm font-medium text-white">
            {detail.status === "VOID"
              ? (detail.voidedByName ?? "-")
              : (detail.cancelledByName ?? "-")}
          </div>
          <div className="text-xs text-[#98989D]">
            {detail.status === "VOID"
              ? formatDateTime(detail.voidedAt)
              : formatDateTime(detail.cancelledAt)}
          </div>
          {(detail.voidNote || detail.cancelNote) && (
            <div className="mt-1 text-xs text-[#FF453A]">
              Catatan: {detail.voidNote ?? detail.cancelNote}
            </div>
          )}
        </div>
      </div>

      {/* Items table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="border-b border-[#2C2C2E] px-4 py-3">
          <h2 className="text-sm font-semibold text-white">
            Rincian Barang ({detail.itemCount} baris — Total{" "}
            {detail.totalQuantity})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Kode SKU</th>
                <th className="px-4 py-3">Nama Barang</th>
                <th className="px-4 py-3 text-right">Jumlah</th>
                <th className="px-4 py-3">Satuan</th>
                {detail.status === "DRAFT" && (
                  <th className="px-4 py-3 text-right">
                    Sisa Stok Gudang Asal
                  </th>
                )}
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {detail.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-mono text-xs text-[#00E5FF]">
                    {item.kodeSku}
                  </td>
                  <td className="px-4 py-3 text-white">{item.namaBarang}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums text-white">
                    {item.quantity}
                  </td>
                  <td className="px-4 py-3 text-[#98989D]">
                    {item.satuanName}
                  </td>
                  {detail.status === "DRAFT" && (
                    <td className="px-4 py-3 text-right tabular-nums text-[#98989D]">
                      {item.sourceAvailableStok}
                    </td>
                  )}
                  <td className="px-4 py-3 text-xs text-[#98989D]">
                    {item.notes ?? "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Linked Mutasi Stok Ledger */}
      {detail.mutasiEntries.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
          <div className="border-b border-[#2C2C2E] px-4 py-3">
            <h2 className="text-sm font-semibold text-white">
              Riwayat Mutasi Stok Terkait ({detail.mutasiEntries.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-xs">
              <thead className="bg-[#181818] uppercase tracking-wider text-[#98989D]">
                <tr>
                  <th className="px-4 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Jenis</th>
                  <th className="px-4 py-2.5">Gudang</th>
                  <th className="px-4 py-2.5">Barang</th>
                  <th className="px-4 py-2.5 text-right">Perubahan</th>
                  <th className="px-4 py-2.5 text-right">Sisa Stok</th>
                  <th className="px-4 py-2.5">Catatan</th>
                  <th className="px-4 py-2.5">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E]">
                {detail.mutasiEntries.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 font-mono text-[#98989D]">
                      #{m.id}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-white">
                      {m.type}
                    </td>
                    <td className="px-4 py-2.5 text-[#E5E5EA]">
                      {m.gudangNama}
                    </td>
                    <td className="px-4 py-2.5 text-white">
                      [{m.kodeSku}] {m.namaBarang}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono ${
                        m.quantityDelta.startsWith("-")
                          ? "text-[#FF453A]"
                          : "text-[#32D74B]"
                      }`}
                    >
                      {m.quantityDelta.startsWith("-")
                        ? m.quantityDelta
                        : `+${m.quantityDelta}`}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-white">
                      {m.resultingBalance}
                    </td>
                    <td className="px-4 py-2.5 text-[#98989D]">
                      {m.note ?? "-"}
                    </td>
                    <td className="px-4 py-2.5 text-[#98989D]">
                      {formatDateTime(m.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cancel / VOID confirmation modal */}
      {modalAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
            <h3 className="text-base font-semibold text-white">
              {modalAction === "void"
                ? `VOID Transfer Stok ${detail.documentNumber}`
                : detail.status === "DALAM_PERJALANAN"
                  ? `Batalkan Pengiriman ${detail.documentNumber}`
                  : `Batalkan Draft ${detail.documentNumber}`}
            </h3>
            <p className="text-xs text-[#98989D]">
              {modalAction === "void"
                ? "VOID akan membalikkan TRANSFER_MASUK di Gudang tujuan dan TRANSFER_KELUAR di Gudang asal secara atomik. Akan ditolak jika Sisa Stok di Gudang tujuan tidak mencukupi."
                : detail.status === "DALAM_PERJALANAN"
                  ? "Pembatalan akan memposting entri VOID untuk mengembalikan Sisa Stok ke Gudang asal. Catatan wajib diisi."
                  : "Draft akan ditandai Dibatalkan tanpa membuat entri Mutasi Stok."}
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#98989D]">
                Catatan{" "}
                {modalAction === "void" || detail.status === "DALAM_PERJALANAN"
                  ? "*"
                  : "(Opsional)"}
              </label>
              <textarea
                rows={3}
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                maxLength={500}
                placeholder="Tuliskan alasan pembatalan / VOID..."
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-xs text-[#98989D] hover:text-white"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  ((modalAction === "void" ||
                    detail.status === "DALAM_PERJALANAN") &&
                    !actionNote.trim())
                }
                onClick={() =>
                  void runAction(
                    `/api/transfer-stok/${detail.id}/${modalAction}`,
                    { note: actionNote.trim() || null },
                    modalAction === "void"
                      ? "Transfer Stok berhasil di-VOID secara atomik."
                      : "Transfer Stok berhasil dibatalkan."
                  )
                }
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#FF453A]/90 disabled:opacity-50"
              >
                {busy
                  ? "Memproses..."
                  : modalAction === "void"
                    ? "Konfirmasi VOID"
                    : "Konfirmasi Batal"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
