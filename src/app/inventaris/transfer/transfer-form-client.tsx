"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  TRANSFER_MODES,
  TRANSFER_MODE_LABELS,
  type TransferMode,
  type TransferStokDetailView,
} from "@/lib/transfer-stok-constants";

export interface ActiveWarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
}

export interface ActiveBarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
}

interface DraftLineState {
  barangId: string;
  quantity: string;
  notes: string;
}

interface TransferFormClientProps {
  warehouses: ActiveWarehouseOption[];
  barangOptions: ActiveBarangOption[];
  defaultMode: TransferMode;
  canReceive: boolean;
  existingDraft?: TransferStokDetailView;
  onSavedDraft?: (updated: TransferStokDetailView) => void;
  onCancelEdit?: () => void;
}

export function TransferFormClient({
  warehouses,
  barangOptions,
  defaultMode,
  canReceive,
  existingDraft,
  onSavedDraft,
  onCancelEdit,
}: TransferFormClientProps) {
  const router = useRouter();
  const isEditing = Boolean(existingDraft);

  const initialSource = existingDraft
    ? String(existingDraft.sourceGudangId)
    : String(warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? "");

  const initialDest = existingDraft
    ? String(existingDraft.destGudangId)
    : String(
        warehouses.find((w) => String(w.id) !== initialSource)?.id ?? ""
      );

  const [sourceGudangId, setSourceGudangId] = useState(initialSource);
  const [destGudangId, setDestGudangId] = useState(initialDest);
  const [mode, setMode] = useState<TransferMode>(
    existingDraft?.mode ?? defaultMode
  );
  const [notes, setNotes] = useState(existingDraft?.notes ?? "");
  const [lines, setLines] = useState<DraftLineState[]>(
    existingDraft && existingDraft.items.length > 0
      ? existingDraft.items.map((item) => ({
          barangId: String(item.barangId),
          quantity: item.quantity,
          notes: item.notes ?? "",
        }))
      : [{ barangId: "", quantity: "1", notes: "" }]
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addLine() {
    setLines((prev) => [...prev, { barangId: "", quantity: "1", notes: "" }]);
  }

  function removeLine(idx: number) {
    setLines((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  function updateLine(idx: number, patch: Partial<DraftLineState>) {
    setLines((prev) =>
      prev.map((line, i) => (i === idx ? { ...line, ...patch } : line))
    );
  }

  async function handleSubmit(action: "DRAFT" | "DISPATCH" | "TERIMA_LANGSUNG") {
    setError(null);
    const srcId = Number(sourceGudangId);
    const dstId = Number(destGudangId);

    if (!srcId || !dstId) {
      setError("Gudang asal dan gudang tujuan wajib dipilih.");
      return;
    }
    if (srcId === dstId) {
      setError("Gudang asal dan gudang tujuan harus berbeda.");
      return;
    }

    const parsedItems = lines.map((line) => ({
      barangId: Number(line.barangId),
      quantity: line.quantity.trim(),
      notes: line.notes.trim() || null,
    }));

    if (parsedItems.some((item) => !item.barangId || !item.quantity)) {
      setError("Setiap baris harus memilih Barang dan mengisi jumlah positif.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isEditing
        ? `/api/transfer-stok/${existingDraft!.id}`
        : "/api/transfer-stok";
      const method = isEditing ? "PATCH" : "POST";
      const payload = isEditing
        ? {
            sourceGudangId: srcId,
            destGudangId: dstId,
            mode,
            notes: notes.trim() || null,
            items: parsedItems,
          }
        : {
            sourceGudangId: srcId,
            destGudangId: dstId,
            mode,
            notes: notes.trim() || null,
            items: parsedItems,
            action,
          };

      const res = await fetch(endpoint, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? "Gagal menyimpan Transfer Stok.");
      }

      const saved = json.item as TransferStokDetailView;
      if (isEditing && onSavedDraft) {
        onSavedDraft(saved);
      } else {
        router.push(`/inventaris/transfer/${saved.id}`);
        router.refresh();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal menyimpan Transfer Stok."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">
            {isEditing
              ? `Ubah Draft ${existingDraft!.documentNumber}`
              : "Formulir Transfer Stok"}
          </h2>
          <p className="text-xs text-[#98989D]">
            {isEditing
              ? "Nomor Dokumen bersifat tetap dan tidak berubah saat Draft diperbarui."
              : "Nomor Dokumen TRF akan diterbitkan otomatis dan permanen saat disimpan."}
          </p>
        </div>
        {!isEditing && (
          <Link
            href="/inventaris/transfer"
            className="text-xs text-[#98989D] hover:text-white"
          >
            ← Kembali ke Daftar
          </Link>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#98989D]">
            Gudang Asal *
          </label>
          <select
            value={sourceGudangId}
            onChange={(e) => setSourceGudangId(e.target.value)}
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Pilih Gudang Asal</option>
            {warehouses.map((w) => (
              <option key={w.id} value={String(w.id)}>
                {w.kodeGudang} — {w.namaGudang}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#98989D]">
            Gudang Tujuan *
          </label>
          <select
            value={destGudangId}
            onChange={(e) => setDestGudangId(e.target.value)}
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Pilih Gudang Tujuan</option>
            {warehouses.map((w) => (
              <option
                key={w.id}
                value={String(w.id)}
                disabled={String(w.id) === sourceGudangId}
              >
                {w.kodeGudang} — {w.namaGudang}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#98989D]">
            Mode Transfer
          </label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as TransferMode)}
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            {TRANSFER_MODES.map((m) => (
              <option key={m} value={m}>
                {TRANSFER_MODE_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-[#98989D]">
          Catatan Dokumen
        </label>
        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={500}
          placeholder="Keterangan pengiriman, nomor surat jalan, dll. (opsional)"
          className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
        />
      </div>

      {/* Line items */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-white">Daftar Barang</h3>
          <button
            type="button"
            onClick={addLine}
            className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1.5 text-xs font-medium text-[#00E5FF] transition hover:bg-[#00E5FF]/20"
          >
            + Tambah Baris
          </button>
        </div>

        <div className="space-y-2">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className="grid gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-5">
                <label className="mb-1 block text-[11px] text-[#98989D]">
                  Barang *
                </label>
                <select
                  value={line.barangId}
                  onChange={(e) => updateLine(idx, { barangId: e.target.value })}
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                >
                  <option value="">Pilih Barang</option>
                  {barangOptions.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      [{b.kodeSku}] {b.namaBarang} ({b.satuanName})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-[#98989D]">
                  Jumlah *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={line.quantity}
                  onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm tabular-nums text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] text-[#98989D]">
                  Catatan Baris
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={line.notes}
                  onChange={(e) => updateLine(idx, { notes: e.target.value })}
                  placeholder="Opsional"
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="flex items-end sm:col-span-1">
                <button
                  type="button"
                  disabled={lines.length <= 1}
                  onClick={() => removeLine(idx)}
                  className="w-full rounded-lg border border-[#2C2C2E] px-2 py-2 text-xs text-[#FF453A] transition hover:border-[#FF453A]/50 hover:bg-[#FF453A]/10 disabled:opacity-30"
                >
                  Hapus
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#2C2C2E] pt-4">
        {isEditing && onCancelEdit && (
          <button
            type="button"
            disabled={submitting}
            onClick={onCancelEdit}
            className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:text-white"
          >
            Batal
          </button>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmit("DRAFT")}
          className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm font-medium text-white transition hover:border-[#00E5FF] disabled:opacity-50"
        >
          {submitting
            ? "Menyimpan..."
            : isEditing
              ? "Simpan Perubahan Draft"
              : "Simpan sebagai Draft"}
        </button>

        {!isEditing && mode === "DUA_TAHAP" && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit("DISPATCH")}
            className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#00E5FF]/90 disabled:opacity-50"
          >
            {submitting ? "Memproses..." : "Simpan & Kirim (Dalam Perjalanan)"}
          </button>
        )}

        {!isEditing && mode === "TERIMA_LANGSUNG" && canReceive && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit("TERIMA_LANGSUNG")}
            className="rounded-lg bg-[#32D74B] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#32D74B]/90 disabled:opacity-50"
          >
            {submitting ? "Memproses..." : "Simpan & Terima Langsung"}
          </button>
        )}

        {!isEditing && mode === "TERIMA_LANGSUNG" && !canReceive && (
          <p className="text-xs text-amber-300">
            Mode Terima Langsung memerlukan hak akses{" "}
            <code>transfer_stok:receive</code> untuk langsung dieksekusi.
          </p>
        )}
      </div>
    </div>
  );
}
