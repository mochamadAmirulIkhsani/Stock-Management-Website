"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BARANG_KELUAR_REASON_LABELS,
  BARANG_KELUAR_STATUS_BADGE_CLASSES,
  BARANG_KELUAR_STATUS_LABELS,
  type BarangKeluarDetail,
} from "@/lib/barang-keluar-constants";
import {
  formatIdrCurrency,
  formatUnitCostIdr,
} from "@/lib/valuasi-stok-constants";
import {
  BarangKeluarFormClient,
  type FormBarangOption,
  type FormCustomerOption,
  type FormLokasiOption,
  type FormStokRow,
  type FormWarehouseOption,
} from "../barang-keluar-form-client";

interface BarangKeluarDetailClientProps {
  initialDoc: BarangKeluarDetail;
  canEdit: boolean;
  canPost: boolean;
  canCancel: boolean;
  canVoid: boolean;
  warehouses: FormWarehouseOption[];
  customers: FormCustomerOption[];
  barangOptions: FormBarangOption[];
  lokasiOptions: FormLokasiOption[];
  stokRows: FormStokRow[];
}

function formatDateTimeId(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function BarangKeluarDetailClient({
  initialDoc,
  canEdit,
  canPost,
  canCancel,
  canVoid,
  warehouses,
  customers,
  barangOptions,
  lokasiOptions,
  stokRows,
}: BarangKeluarDetailClientProps) {
  const router = useRouter();
  const [doc, setDoc] = useState<BarangKeluarDetail>(initialDoc);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cancel modal
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState("");

  // VOID modal
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidNote, setVoidNote] = useState("");

  async function handlePost() {
    if (
      !window.confirm(
        `Posting dokumen ${doc.documentNumber}? Sisa Stok di ${doc.gudangNama} akan dipotong secara atomik.`
      )
    ) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-keluar/${doc.id}/post`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memposting dokumen Barang Keluar.");
        return;
      }
      setDoc(data.item);
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-keluar/${doc.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: cancelNote.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal membatalkan draf Barang Keluar.");
        return;
      }
      setDoc(data.item);
      setCancelOpen(false);
      setCancelNote("");
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoidSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!voidNote.trim()) {
      setError("Alasan VOID wajib diisi.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-keluar/${doc.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: voidNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal melakukan VOID dokumen Barang Keluar.");
        return;
      }
      setDoc(data.item);
      setVoidOpen(false);
      setVoidNote("");
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    if (
      !window.confirm(
        `Tarik kembali pengajuan persetujuan ${doc.documentNumber} ke Draft?`
      )
    ) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-keluar/${doc.id}/withdraw`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menarik kembali pengajuan.");
        return;
      }
      setDoc(data.item);
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setBusy(false);
    }
  }

  if (editing && (doc.status === "DRAFT" || doc.status === "DITOLAK")) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">
              Ubah Draft {doc.documentNumber}
            </h1>
            <p className="mt-1 text-sm text-[#98989D]">
              Perbarui informasi header atau daftar baris Barang sebelum posting.
            </p>
          </div>
        </div>

        <BarangKeluarFormClient
          mode="edit"
          initialDoc={doc}
          warehouses={warehouses}
          customers={customers}
          barangOptions={barangOptions}
          lokasiOptions={lokasiOptions}
          stokRows={stokRows}
          onSaved={(updated) => {
            setDoc(updated);
            setEditing(false);
            router.refresh();
          }}
          onCancelEdit={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-bold text-white">
              {doc.documentNumber}
            </h1>
            <span
              className={`inline-flex rounded-full border px-3 py-0.5 text-xs font-semibold ${BARANG_KELUAR_STATUS_BADGE_CLASSES[doc.status]}`}
            >
              {BARANG_KELUAR_STATUS_LABELS[doc.status]}
            </span>
          </div>
          <p className="mt-1 text-sm text-[#98989D]">
            {BARANG_KELUAR_REASON_LABELS[doc.reason]} · Gudang Asal:{" "}
            <span className="text-white">
              {doc.gudangKode} — {doc.gudangNama}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/barang-keluar"
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3.5 py-2 text-sm font-medium text-[#98989D] hover:text-white"
          >
            Kembali
          </Link>

          {(doc.status === "DRAFT" || doc.status === "DITOLAK") && canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
              className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3.5 py-2 text-sm font-medium text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
            >
              {doc.status === "DITOLAK" ? "Revisi Dokumen" : "Ubah Draft"}
            </button>
          )}

          {(doc.status === "DRAFT" || doc.status === "DITOLAK") && canPost && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePost()}
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {busy
                ? "Memproses..."
                : doc.status === "DITOLAK"
                  ? "Ajukan Ulang"
                  : "Posting Dokumen"}
            </button>
          )}

          {(doc.status === "DRAFT" || doc.status === "DITOLAK") &&
            canCancel && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setCancelOpen(true)}
                className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3.5 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20"
              >
                Batalkan
              </button>
            )}

          {doc.status === "MENUNGGU_PERSETUJUAN" && (canPost || canEdit) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleWithdraw()}
              className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3.5 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              Tarik Kembali
            </button>
          )}

          {doc.status === "TERPOSTING" && canVoid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setVoidOpen(true)}
              className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/15 px-4 py-2 text-sm font-semibold text-[#FF453A] hover:bg-[#FF453A]/25"
            >
              VOID Dokumen
            </button>
          )}
        </div>
      </div>

      {doc.status === "DITOLAK" && doc.rejectedReason && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-rose-200">
          <span className="font-semibold text-[#FF453A]">Ditolak: </span>
          {doc.rejectedReason}
        </div>
      )}

      {doc.status === "MENUNGGU_PERSETUJUAN" && (
        <div className="rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-4 py-3 text-sm text-[#00E5FF]">
          Dokumen Barang Keluar sedang menunggu persetujuan. Tarik kembali untuk
          mengubah dokumen.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Metadata Cards */}
      <div className="grid gap-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="text-xs text-[#98989D]">Tanggal Pengeluaran</div>
          <div className="mt-1 text-sm font-medium text-white">
            {formatDateTimeId(doc.issuedAt)}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#98989D]">Pelanggan</div>
          <div className="mt-1 text-sm font-medium text-white">
            {doc.pelangganNama
              ? `${doc.pelangganKode} — ${doc.pelangganNama}`
              : "—"}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#98989D]">Referensi Eksternal</div>
          <div className="mt-1 text-sm font-medium text-white">
            {doc.externalRef ?? "—"}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#98989D]">Dibuat Oleh</div>
          <div className="mt-1 text-sm font-medium text-white">
            {doc.createdByUsername} ({formatDateTimeId(doc.createdAt)})
          </div>
        </div>

        {doc.notes && (
          <div className="sm:col-span-2 lg:col-span-4">
            <div className="text-xs text-[#98989D]">Catatan Header</div>
            <div className="mt-1 text-sm text-white">{doc.notes}</div>
          </div>
        )}

        {doc.postedAt && (
          <div className="sm:col-span-2">
            <div className="text-xs text-[#98989D]">Diposting Oleh</div>
            <div className="mt-1 text-sm text-[#32D74B]">
              {doc.postedByUsername ?? "—"} · {formatDateTimeId(doc.postedAt)}
            </div>
          </div>
        )}

        {doc.cancelledAt && (
          <div className="sm:col-span-2">
            <div className="text-xs text-[#98989D]">Dibatalkan Oleh</div>
            <div className="mt-1 text-sm text-[#98989D]">
              {doc.cancelledByUsername ?? "—"} ·{" "}
              {formatDateTimeId(doc.cancelledAt)}
              {doc.cancelNote ? ` — "${doc.cancelNote}"` : ""}
            </div>
          </div>
        )}

        {doc.voidedAt && (
          <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 p-3">
            <div className="text-xs font-semibold text-[#FF453A]">
              Dokumen Di-VOID
            </div>
            <div className="mt-1 text-sm text-white">
              Oleh {doc.voidedByUsername ?? "—"} pada{" "}
              {formatDateTimeId(doc.voidedAt)} — Alasan: &ldquo;{doc.voidNote}
              &rdquo;
            </div>
          </div>
        )}
      </div>

      {/* Line Items Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="border-b border-[#2C2C2E] px-5 py-3.5">
          <h2 className="text-base font-semibold text-white">
            Rincian Baris Barang ({doc.items.length} baris)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#252525] text-xs uppercase text-[#98989D]">
              <tr>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Nama Barang</th>
                <th className="px-4 py-3">Lokasi Gudang</th>
                <th className="px-4 py-3 text-right">Jumlah</th>
                <th className="px-4 py-3 text-right">Harga Jual Satuan</th>
                <th className="px-4 py-3 text-right">Subtotal Jual</th>
                {(doc.status === "TERPOSTING" || doc.status === "DI_VOID") && (
                  <th className="px-4 py-3 text-right">
                    Biaya Rata-Rata (MWA)
                  </th>
                )}
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {doc.items.map((line) => (
                <tr key={line.id} className="hover:bg-[#252525]/50">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#00E5FF]">
                    {line.kodeSku}
                  </td>
                  <td className="px-4 py-3 font-medium text-white">
                    {line.namaBarang}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#98989D]">
                    {line.lokasiKode
                      ? `${line.lokasiKode} — ${line.lokasiNama}`
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                    {line.quantity} {line.satuanName}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                    {line.hargaJualSatuan !== null
                      ? formatIdrCurrency(line.hargaJualSatuan)
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-white">
                    {line.subtotalJual !== null
                      ? formatIdrCurrency(line.subtotalJual)
                      : "—"}
                  </td>
                  {(doc.status === "TERPOSTING" ||
                    doc.status === "DI_VOID") && (
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-[#98989D]">
                      {line.unitCost !== null
                        ? formatUnitCostIdr(line.unitCost)
                        : "—"}
                    </td>
                  )}
                  <td className="px-4 py-3 text-[#98989D]">
                    {line.notes ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#252525]/70 font-semibold text-white">
              <tr>
                <td colSpan={3} className="px-4 py-3 text-right text-xs uppercase text-[#98989D]">
                  Total
                </td>
                <td className="px-4 py-3 text-right font-mono">
                  {doc.totalQuantity}
                </td>
                <td className="px-4 py-3" />
                <td className="px-4 py-3 text-right font-mono text-[#00E5FF]">
                  {doc.totalNilaiJual !== null
                    ? formatIdrCurrency(doc.totalNilaiJual)
                    : "—"}
                </td>
                {(doc.status === "TERPOSTING" || doc.status === "DI_VOID") && (
                  <td className="px-4 py-3" />
                )}
                <td className="px-4 py-3" />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Cancel Draft Modal */}
      {cancelOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleCancelSubmit}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
          >
            <h3 className="text-lg font-semibold text-white">
              Batalkan Draft {doc.documentNumber}
            </h3>
            <p className="text-sm text-[#98989D]">
              Draft yang dibatalkan tidak akan memengaruhi Sisa Stok dan tidak dapat diposting lagi.
            </p>
            <div>
              <label
                htmlFor="cancel-note"
                className="mb-1 block text-xs font-medium text-[#98989D]"
              >
                Catatan Pembatalan (Opsional)
              </label>
              <textarea
                id="cancel-note"
                rows={3}
                value={cancelNote}
                onChange={(e) => setCancelNote(e.target.value)}
                placeholder="Alasan pembatalan draf..."
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCancelOpen(false)}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm text-[#98989D] hover:text-white"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#FF6961] disabled:opacity-50"
              >
                {busy ? "Membatalkan..." : "Konfirmasi Batalkan"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VOID Modal */}
      {voidOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleVoidSubmit}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#FF453A]/40 bg-[#1E1E1E] p-6"
          >
            <h3 className="text-lg font-semibold text-[#FF453A]">
              VOID Dokumen {doc.documentNumber}
            </h3>
            <p className="text-sm text-[#98989D]">
              Tindakan ini akan membalik seluruh Mutasi Stok KELUAR dokumen ini secara atomik dan mengembalikan Sisa Stok serta Valuasi Stok di Gudang asal. Tindakan tidak dapat diulang.
            </p>
            <div>
              <label
                htmlFor="void-note"
                className="mb-1 block text-xs font-medium text-[#98989D]"
              >
                Alasan VOID <span className="text-[#FF453A]">*</span>
              </label>
              <textarea
                id="void-note"
                required
                rows={3}
                value={voidNote}
                onChange={(e) => setVoidNote(e.target.value)}
                placeholder="Masukkan alasan VOID (wajib)..."
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setVoidOpen(false)}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm text-[#98989D] hover:text-white"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#FF6961] disabled:opacity-50"
              >
                {busy ? "Memproses VOID..." : "Konfirmasi VOID"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
