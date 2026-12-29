"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BARANG_MASUK_STATUS_META,
  type BarangMasukStatus,
} from "@/lib/barang-masuk-constants";
import {
  PO_STATUS_BADGE_CLASSES,
  PO_STATUS_LABELS,
  type PesananPembelianDetailView,
} from "@/lib/pesanan-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";
import { PoFormClient } from "../buat/po-form-client";

interface Props {
  initialDetail: PesananPembelianDetailView;
  warehouses: Array<{ id: number; kodeGudang: string; namaGudang: string }>;
  suppliers: Array<{
    id: number;
    kodePemasok: string;
    namaPemasok: string;
    paymentTermsDays: number | null;
  }>;
  barangOptions: Array<{
    id: number;
    kodeSku: string;
    namaBarang: string;
    satuanName: string;
    hargaBeliDefault: string | null;
  }>;
  defaultPpnPercent: string;
  defaultPaymentTermsDays: number;
  canEdit: boolean;
  canSubmit: boolean;
  canCancel: boolean;
  canCreateBarangMasuk?: boolean;
}

export function PoDetailClient({
  initialDetail,
  warehouses,
  suppliers,
  barangOptions,
  defaultPpnPercent,
  defaultPaymentTermsDays,
  canEdit,
  canSubmit,
  canCancel,
  canCreateBarangMasuk = false,
}: Props) {
  const router = useRouter();
  const [detail, setDetail] = useState(initialDetail);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (
    action: "submit" | "withdraw" | "cancel" | "short-close",
    note?: string
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/pesanan-pembelian/${detail.id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(note !== undefined ? { note } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Aksi gagal dijalankan.");
      setDetail(data.item);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Terjadi kesalahan.");
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="text-sm text-[#98989D] hover:text-[#F5F5F7]"
        >
          ← Batal Ubah
        </button>
        <PoFormClient
          warehouses={warehouses}
          suppliers={suppliers}
          barangOptions={barangOptions}
          defaultPpnPercent={defaultPpnPercent}
          defaultPaymentTermsDays={defaultPaymentTermsDays}
          initial={detail}
          onSaved={async () => {
            const res = await fetch(`/api/pesanan-pembelian/${detail.id}`);
            if (res.ok) {
              const data = await res.json();
              setDetail(data.item);
            }
            setEditing(false);
            router.refresh();
          }}
        />
      </div>
    );
  }

  const editableStatus =
    detail.status === "DRAFT" || detail.status === "DITOLAK";
  const cancellableStatus =
    !detail.hasPostedBarangMasuk &&
    (detail.status === "DRAFT" ||
      detail.status === "MENUNGGU_PERSETUJUAN" ||
      detail.status === "DITOLAK" ||
      detail.status === "DITERBITKAN");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-mono text-2xl font-bold text-[#F5F5F7]">
              {detail.documentNumber}
            </h1>
            <span
              className={`inline-flex rounded-full border px-3 py-0.5 text-xs font-medium ${PO_STATUS_BADGE_CLASSES[detail.status]}`}
            >
              {PO_STATUS_LABELS[detail.status]}
              {detail.isShortClosed ? " (Short-Close)" : ""}
            </span>
          </div>
          <p className="mt-1 text-sm text-[#98989D]">
            Pemasok: {detail.pemasokNama} ({detail.pemasokKode}) · Gudang:{" "}
            {detail.gudangKode} — {detail.gudangNama}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canCreateBarangMasuk &&
            !detail.isShortClosed &&
            (detail.status === "DITERBITKAN" ||
              detail.status === "DITERIMA_SEBAGIAN") && (
              <Link
                href={`/barang-masuk/catat?poId=${detail.id}`}
                className="rounded-lg bg-[#32D74B] px-3.5 py-2 text-sm font-semibold text-[#0B0B0D] hover:bg-[#32D74B]/90"
              >
                + Catat Penerimaan (INB)
              </Link>
            )}
          <a
            href={`/api/pesanan-pembelian/${detail.id}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-[#2E2E2E] bg-[#252525] px-3.5 py-2 text-sm text-[#F5F5F7] hover:bg-[#303030]"
          >
            Cetak / Unduh PDF
          </a>
          {canEdit && editableStatus && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
              className="rounded-lg border border-[#2E2E2E] bg-[#252525] px-3.5 py-2 text-sm text-[#F5F5F7] hover:bg-[#303030]"
            >
              {detail.status === "DITOLAK" ? "Revisi PO" : "Ubah"}
            </button>
          )}
          {canSubmit && editableStatus && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction("submit")}
              className="rounded-lg bg-[#00E5FF] px-3.5 py-2 text-sm font-semibold text-[#0B0B0D] hover:bg-[#00E5FF]/90"
            >
              {detail.status === "DITOLAK" ? "Ajukan Ulang" : "Ajukan / Terbitkan"}
            </button>
          )}
          {canSubmit && detail.status === "MENUNGGU_PERSETUJUAN" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction("withdraw")}
              className="rounded-lg border border-[#FFB300]/40 bg-[#FFB300]/15 px-3.5 py-2 text-sm text-[#FFB300]"
            >
              Tarik Kembali
            </button>
          )}
          {(canEdit || canCancel) && detail.status === "DITERIMA_SEBAGIAN" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const note = window.prompt(
                  "Catatan wajib untuk Tutup PO (Short-Close):"
                );
                if (note && note.trim()) void runAction("short-close", note);
              }}
              className="rounded-lg border border-[#FFB300]/40 bg-[#FFB300]/15 px-3.5 py-2 text-sm text-[#FFB300]"
            >
              Tutup PO (Short-Close)
            </button>
          )}
          {canCancel && cancellableStatus && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const reason = window.prompt("Alasan pembatalan PO (opsional):");
                if (reason !== null) void runAction("cancel", reason);
              }}
              className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3.5 py-2 text-sm text-[#FF453A]"
            >
              Batalkan PO
            </button>
          )}
        </div>
      </div>

      {detail.rejectedReason && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 p-4 text-sm text-[#FF453A]">
          <strong>Alasan Penolakan:</strong> {detail.rejectedReason}
        </div>
      )}

      {detail.isShortClosed && detail.shortCloseNote && (
        <div className="rounded-xl border border-[#FFB300]/40 bg-[#FFB300]/10 p-4 text-sm text-[#FFB300]">
          <strong>Catatan Tutup PO (Short-Close):</strong>{" "}
          {detail.shortCloseNote}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      <div className="grid gap-4 rounded-xl border border-[#2E2E2E] bg-[#181818] p-4 text-sm sm:grid-cols-4">
        <div>
          <span className="text-[#98989D]">Tanggal PO</span>
          <p className="font-medium text-[#F5F5F7]">
            {new Date(detail.poDate).toLocaleDateString("id-ID")}
          </p>
        </div>
        <div>
          <span className="text-[#98989D]">Estimasi Kedatangan</span>
          <p className="font-medium text-[#F5F5F7]">
            {new Date(detail.expectedDate).toLocaleDateString("id-ID")}
          </p>
        </div>
        <div>
          <span className="text-[#98989D]">Termin Pembayaran</span>
          <p className="font-medium text-[#F5F5F7]">
            {detail.paymentTermsDays} hari
          </p>
        </div>
        <div>
          <span className="text-[#98989D]">Grand Total</span>
          <p className="font-mono font-semibold text-[#00E5FF]">
            {formatIdrCurrency(detail.grandTotal)}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#2E2E2E] bg-[#181818]">
        <table className="min-w-full divide-y divide-[#2E2E2E] text-sm">
          <thead className="bg-[#121212] text-left text-xs uppercase text-[#98989D]">
            <tr>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Barang</th>
              <th className="px-4 py-3 text-right">Dipesan</th>
              <th className="px-4 py-3 text-right">Diterima</th>
              <th className="px-4 py-3 text-right">Sisa</th>
              <th className="px-4 py-3 text-right">Harga Satuan</th>
              <th className="px-4 py-3 text-right">Diskon</th>
              <th className="px-4 py-3 text-right">Harga Netto</th>
              <th className="px-4 py-3 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252525]">
            {detail.items.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3 font-mono text-[#98989D]">
                  {item.kodeSku}
                </td>
                <td className="px-4 py-3 text-[#F5F5F7]">
                  <div>{item.namaBarang}</div>
                  {item.prSources.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-1.5 text-xs text-[#00E5FF]">
                      {item.prSources.map((src) => (
                        <Link
                          key={`${src.prItemId}`}
                          href={`/pembelian/permintaan/${src.prId}`}
                          className="hover:underline"
                        >
                          {src.prDocumentNumber} ({src.quantityConverted})
                        </Link>
                      ))}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#F5F5F7]">
                  {item.quantityOrdered} {item.satuanName}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#32D74B]">
                  {item.quantityReceived}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#FFB300]">
                  {item.quantityRemaining}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#98989D]">
                  {formatIdrCurrency(item.unitPrice)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#98989D]">
                  {item.discountType === "PERCENT"
                    ? `${item.discountValue}%`
                    : item.discountType === "NOMINAL"
                      ? formatIdrCurrency(item.discountValue)
                      : "—"}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#F5F5F7]">
                  {formatIdrCurrency(item.netUnitPrice)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-[#F5F5F7]">
                  {formatIdrCurrency(item.lineSubtotalNet)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ml-auto max-w-sm rounded-xl border border-[#2E2E2E] bg-[#181818] p-4 text-sm space-y-1.5">
        <div className="flex justify-between text-[#98989D]">
          <span>Subtotal Netto</span>
          <span className="font-mono text-[#F5F5F7]">
            {formatIdrCurrency(detail.subtotalNet)}
          </span>
        </div>
        <div className="flex justify-between text-[#98989D]">
          <span>PPN ({detail.ppnPercent}%)</span>
          <span className="font-mono text-[#F5F5F7]">
            {formatIdrCurrency(detail.ppnAmount)}
          </span>
        </div>
        <div className="flex justify-between border-t border-[#2E2E2E] pt-2 text-base font-semibold text-[#00E5FF]">
          <span>Grand Total</span>
          <span className="font-mono">
            {formatIdrCurrency(detail.grandTotal)}
          </span>
        </div>
      </div>

      {/* Linked Barang Masuk Receipts */}
      <div className="overflow-hidden rounded-xl border border-[#2E2E2E] bg-[#181818]">
        <div className="flex items-center justify-between border-b border-[#2E2E2E] px-4 py-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#98989D]">
            Riwayat Penerimaan / Barang Masuk ({detail.linkedReceipts.length})
          </h2>
          {canCreateBarangMasuk &&
            !detail.isShortClosed &&
            (detail.status === "DITERBITKAN" ||
              detail.status === "DITERIMA_SEBAGIAN") && (
              <Link
                href={`/barang-masuk/catat?poId=${detail.id}`}
                className="text-xs font-medium text-[#00E5FF] hover:underline"
              >
                + Terima Barang Lagi
              </Link>
            )}
        </div>
        {detail.linkedReceipts.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-[#98989D]">
            Belum ada dokumen Barang Masuk yang tertaut ke PO ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#2E2E2E] text-sm">
              <thead className="bg-[#121212] text-left text-xs uppercase text-[#98989D]">
                <tr>
                  <th className="px-4 py-2.5">Nomor INB</th>
                  <th className="px-4 py-2.5">Tanggal Terima</th>
                  <th className="px-4 py-2.5 text-right">Total Jumlah</th>
                  <th className="px-4 py-2.5 text-right">Total Nilai</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252525]">
                {detail.linkedReceipts.map((r) => {
                  const st =
                    BARANG_MASUK_STATUS_META[r.status as BarangMasukStatus];
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-mono text-[#00E5FF]">
                        <Link
                          href={`/barang-masuk/${r.id}`}
                          className="hover:underline"
                        >
                          {r.documentNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-[#F5F5F7]">
                        {new Date(r.receivedAt).toLocaleString("id-ID", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#F5F5F7]">
                        {r.totalQuantity}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#F5F5F7]">
                        {formatIdrCurrency(r.totalValue)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${st?.badgeClass ?? "border-[#2E2E2E] text-[#98989D]"}`}
                        >
                          {st?.label ?? r.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
