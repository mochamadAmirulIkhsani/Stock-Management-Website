"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  hargaBeliDefault: string | null;
}

interface LineDraft {
  barangId: string;
  quantityRequested: string;
  estimatedUnitPrice: string;
  notes: string;
}

interface Props {
  warehouses: Array<{
    id: number;
    kodeGudang: string;
    namaGudang: string;
    isDefault?: boolean;
  }>;
  suppliers: Array<{ id: number; kodePemasok: string; namaPemasok: string }>;
  barangOptions: BarangOption[];
  initial?: {
    id: number;
    documentNumber: string;
    gudangId: number;
    neededByDate: string | null;
    suggestedPemasokId: number | null;
    notes: string | null;
    items: Array<{
      barangId: number;
      quantityRequested: string;
      estimatedUnitPrice: string | null;
      notes: string | null;
    }>;
  };
  onSaved?: () => void;
}

export function PrFormClient({
  warehouses,
  suppliers,
  barangOptions,
  initial,
  onSaved,
}: Props) {
  const router = useRouter();
  const defaultWh =
    initial?.gudangId ??
    warehouses.find((w) => w.isDefault)?.id ??
    warehouses[0]?.id ??
    "";

  const [gudangId, setGudangId] = useState(String(defaultWh));
  const [neededByDate, setNeededByDate] = useState(
    initial?.neededByDate ? initial.neededByDate.slice(0, 10) : ""
  );
  const [suggestedPemasokId, setSuggestedPemasokId] = useState(
    initial?.suggestedPemasokId ? String(initial.suggestedPemasokId) : ""
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [lines, setLines] = useState<LineDraft[]>(
    initial?.items.length
      ? initial.items.map((l) => ({
          barangId: String(l.barangId),
          quantityRequested: l.quantityRequested,
          estimatedUnitPrice: l.estimatedUnitPrice ?? "",
          notes: l.notes ?? "",
        }))
      : [
          {
            barangId: "",
            quantityRequested: "1",
            estimatedUnitPrice: "",
            notes: "",
          },
        ]
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleBarangChange = (idx: number, nextBarangId: string) => {
    const found = barangOptions.find((b) => String(b.id) === nextBarangId);
    setLines((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              barangId: nextBarangId,
              estimatedUnitPrice:
                found?.hargaBeliDefault ?? l.estimatedUnitPrice,
            }
          : l
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent, submitAfterSave = false) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        gudangId: Number(gudangId),
        neededByDate: neededByDate || null,
        suggestedPemasokId: suggestedPemasokId
          ? Number(suggestedPemasokId)
          : null,
        notes: notes.trim() || null,
        items: lines.map((l) => ({
          barangId: Number(l.barangId),
          quantityRequested: l.quantityRequested,
          estimatedUnitPrice: l.estimatedUnitPrice.trim() || null,
          notes: l.notes.trim() || null,
        })),
      };

      const url = initial
        ? `/api/permintaan-pembelian/${initial.id}`
        : "/api/permintaan-pembelian";
      const res = await fetch(url, {
        method: initial ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan PR.");

      const savedId = data.item.id as number;
      if (submitAfterSave) {
        const subRes = await fetch(
          `/api/permintaan-pembelian/${savedId}/submit`,
          { method: "POST" }
        );
        const subData = await subRes.json();
        if (!subRes.ok) {
          throw new Error(subData.error || "PR tersimpan, namun gagal diajukan.");
        }
      }

      if (onSaved) {
        onSaved();
      } else {
        router.push(`/pembelian/permintaan/${savedId}`);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e, false)}
      className="space-y-6 rounded-xl border border-[#2E2E2E] bg-[#181818] p-6"
    >
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-[#F5F5F7]">
          {initial
            ? `Ubah ${initial.documentNumber}`
            : "Buat Permintaan Pembelian (PR)"}
        </h1>
        {!initial && (
          <Link
            href="/pembelian/permintaan"
            className="text-sm text-[#98989D] hover:text-[#F5F5F7]"
          >
            Kembali
          </Link>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">Gudang Tujuan *</span>
          <select
            required
            value={gudangId}
            onChange={(e) => setGudangId(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.kodeGudang} — {w.namaGudang}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">Tanggal Dibutuhkan</span>
          <input
            type="date"
            value={neededByDate}
            onChange={(e) => setNeededByDate(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">Saran Pemasok (Opsional)</span>
          <select
            value={suggestedPemasokId}
            onChange={(e) => setSuggestedPemasokId(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          >
            <option value="">— Tanpa Saran —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.kodePemasok} — {s.namaPemasok}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block space-y-1 text-sm">
        <span className="text-[#98989D]">Catatan / Justifikasi</span>
        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          placeholder="Alasan permintaan pembelian..."
        />
      </label>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F5F5F7]">Daftar Barang</h2>
          <button
            type="button"
            onClick={() =>
              setLines((prev) => [
                ...prev,
                {
                  barangId: "",
                  quantityRequested: "1",
                  estimatedUnitPrice: "",
                  notes: "",
                },
              ])
            }
            className="rounded-lg border border-[#00E5FF]/40 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10"
          >
            + Tambah Baris
          </button>
        </div>

        <div className="space-y-2">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className="grid gap-2 rounded-lg border border-[#252525] bg-[#121212] p-3 sm:grid-cols-12"
            >
              <select
                required
                value={line.barangId}
                onChange={(e) => handleBarangChange(idx, e.target.value)}
                className="rounded border border-[#2E2E2E] bg-[#181818] px-2.5 py-1.5 text-sm text-[#F5F5F7] sm:col-span-5"
              >
                <option value="">Pilih Barang...</option>
                {barangOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.kodeSku} — {b.namaBarang} ({b.satuanName})
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={line.quantityRequested}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx
                        ? { ...l, quantityRequested: e.target.value }
                        : l
                    )
                  )
                }
                placeholder="Jumlah"
                className="rounded border border-[#2E2E2E] bg-[#181818] px-2.5 py-1.5 text-sm text-[#F5F5F7] sm:col-span-2"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                value={line.estimatedUnitPrice}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx
                        ? { ...l, estimatedUnitPrice: e.target.value }
                        : l
                    )
                  )
                }
                placeholder="Est. Harga (Rp)"
                className="rounded border border-[#2E2E2E] bg-[#181818] px-2.5 py-1.5 text-sm text-[#F5F5F7] sm:col-span-2"
              />
              <input
                type="text"
                value={line.notes}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx ? { ...l, notes: e.target.value } : l
                    )
                  )
                }
                placeholder="Catatan baris"
                className="rounded border border-[#2E2E2E] bg-[#181818] px-2.5 py-1.5 text-sm text-[#F5F5F7] sm:col-span-2"
              />
              <button
                type="button"
                disabled={lines.length === 1}
                onClick={() =>
                  setLines((prev) => prev.filter((_, i) => i !== idx))
                }
                className="rounded border border-[#FF453A]/30 px-2 py-1 text-xs text-[#FF453A] disabled:opacity-30 sm:col-span-1"
              >
                Hapus
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg border border-[#2E2E2E] bg-[#252525] px-4 py-2 text-sm font-medium text-[#F5F5F7] hover:bg-[#303030] disabled:opacity-50"
        >
          Simpan Draft
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={(e) => void handleSubmit(e, true)}
          className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0B0B0D] hover:bg-[#00E5FF]/90 disabled:opacity-50"
        >
          Simpan & Ajukan
        </button>
      </div>
    </form>
  );
}
