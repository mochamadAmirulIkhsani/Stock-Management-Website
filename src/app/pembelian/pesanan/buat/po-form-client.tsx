"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  calculatePoLinePricing,
  calculatePoTotals,
  PO_DISCOUNT_TYPE_LABELS,
  PO_DISCOUNT_TYPES,
  type PoDiscountType,
} from "@/lib/pesanan-pembelian-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface ConvertiblePrOption {
  id: number;
  documentNumber: string;
  gudangId: number;
  suggestedPemasokId: number | null;
  items: Array<{
    id: number;
    barangId: number;
    kodeSku: string;
    namaBarang: string;
    satuanName: string;
    quantityRemaining: string;
    defaultPrice: string;
  }>;
}

interface PoLineDraft {
  barangId: string;
  quantityOrdered: string;
  unitPrice: string;
  discountType: PoDiscountType;
  discountValue: string;
  notes: string;
  prConversions: Array<{ prItemId: number; quantity: string; prNumber: string }>;
}

interface Props {
  warehouses: Array<{
    id: number;
    kodeGudang: string;
    namaGudang: string;
    isDefault?: boolean;
  }>;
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
  convertiblePrs?: ConvertiblePrOption[];
  preselectedPrIds?: number[];
  initial?: {
    id: number;
    documentNumber: string;
    pemasokId: number;
    gudangId: number;
    poDate: string;
    expectedDate: string;
    paymentTermsDays: number;
    ppnPercent: string;
    notes: string | null;
    items: Array<{
      barangId: number;
      quantityOrdered: string;
      unitPrice: string;
      discountType: PoDiscountType;
      discountValue: string;
      notes: string | null;
      prSources: Array<{
        prId: number;
        prDocumentNumber: string;
        prItemId: number;
        quantityConverted: string;
      }>;
    }>;
  };
  onSaved?: () => void;
}

export function PoFormClient({
  warehouses,
  suppliers,
  barangOptions,
  defaultPpnPercent,
  defaultPaymentTermsDays,
  convertiblePrs = [],
  preselectedPrIds = [],
  initial,
  onSaved,
}: Props) {
  const router = useRouter();

  const initialPrs = convertiblePrs.filter((p) =>
    preselectedPrIds.includes(p.id)
  );
  const initialGudang =
    initial?.gudangId ??
    initialPrs[0]?.gudangId ??
    warehouses.find((w) => w.isDefault)?.id ??
    warehouses[0]?.id ??
    "";
  const initialPemasok =
    initial?.pemasokId ??
    initialPrs[0]?.suggestedPemasokId ??
    suppliers[0]?.id ??
    "";
  const matchedSup = suppliers.find((s) => String(s.id) === String(initialPemasok));

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextWeekIso = new Date(Date.now() + 7 * 86400000)
    .toISOString()
    .slice(0, 10);

  const [pemasokId, setPemasokId] = useState(String(initialPemasok));
  const [gudangId, setGudangId] = useState(String(initialGudang));
  const [poDate, setPoDate] = useState(
    initial ? initial.poDate.slice(0, 10) : todayIso
  );
  const [expectedDate, setExpectedDate] = useState(
    initial ? initial.expectedDate.slice(0, 10) : nextWeekIso
  );
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    String(
      initial?.paymentTermsDays ??
        matchedSup?.paymentTermsDays ??
        defaultPaymentTermsDays
    )
  );
  const [ppnPercent, setPpnPercent] = useState(
    initial?.ppnPercent ?? defaultPpnPercent
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [lines, setLines] = useState<PoLineDraft[]>(() => {
    if (initial?.items.length) {
      return initial.items.map((l) => ({
        barangId: String(l.barangId),
        quantityOrdered: l.quantityOrdered,
        unitPrice: l.unitPrice,
        discountType: l.discountType,
        discountValue: l.discountValue,
        notes: l.notes ?? "",
        prConversions: l.prSources.map((s) => ({
          prItemId: s.prItemId,
          quantity: s.quantityConverted,
          prNumber: s.prDocumentNumber,
        })),
      }));
    }
    if (initialPrs.length > 0) {
      const targetG = initialPrs[0]!.gudangId;
      return initialPrs
        .filter((p) => p.gudangId === targetG)
        .flatMap((pr) =>
          pr.items.map((it) => ({
            barangId: String(it.barangId),
            quantityOrdered: it.quantityRemaining,
            unitPrice: it.defaultPrice,
            discountType: "NONE" as PoDiscountType,
            discountValue: "0",
            notes: "",
            prConversions: [
              {
                prItemId: it.id,
                quantity: it.quantityRemaining,
                prNumber: pr.documentNumber,
              },
            ],
          }))
        );
    }
    return [
      {
        barangId: "",
        quantityOrdered: "1",
        unitPrice: "0",
        discountType: "NONE",
        discountValue: "0",
        notes: "",
        prConversions: [],
      },
    ];
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matchingPrs = useMemo(
    () => convertiblePrs.filter((p) => String(p.gudangId) === gudangId),
    [convertiblePrs, gudangId]
  );

  const pricingPreview = useMemo(() => {
    const perLine = lines.map((l) =>
      calculatePoLinePricing({
        quantityOrdered: l.quantityOrdered || "0",
        unitPrice: l.unitPrice || "0",
        discountType: l.discountType,
        discountValue: l.discountValue || "0",
      })
    );
    const totals = calculatePoTotals(
      perLine.map((p) => p.lineSubtotalNetCents),
      ppnPercent || "0"
    );
    return { perLine, totals };
  }, [lines, ppnPercent]);

  const handlePemasokChange = (nextId: string) => {
    setPemasokId(nextId);
    const sup = suppliers.find((s) => String(s.id) === nextId);
    if (sup && sup.paymentTermsDays !== null) {
      setPaymentTermsDays(String(sup.paymentTermsDays));
    }
  };

  const handleImportPr = (prIdStr: string) => {
    const pr = matchingPrs.find((p) => String(p.id) === prIdStr);
    if (!pr || pr.items.length === 0) return;
    setLines((prev) => {
      const cleaned = prev.filter((l) => l.barangId !== "");
      const additions: PoLineDraft[] = pr.items.map((it) => ({
        barangId: String(it.barangId),
        quantityOrdered: it.quantityRemaining,
        unitPrice: it.defaultPrice,
        discountType: "NONE",
        discountValue: "0",
        notes: "",
        prConversions: [
          {
            prItemId: it.id,
            quantity: it.quantityRemaining,
            prNumber: pr.documentNumber,
          },
        ],
      }));
      return [...cleaned, ...additions];
    });
  };

  const handleSubmit = async (e: React.FormEvent, submitAfterSave = false) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        pemasokId: Number(pemasokId),
        gudangId: Number(gudangId),
        poDate: poDate || null,
        expectedDate,
        paymentTermsDays: Number(paymentTermsDays || 0),
        ppnPercent: ppnPercent || "0",
        notes: notes.trim() || null,
        items: lines.map((l) => ({
          barangId: Number(l.barangId),
          quantityOrdered: l.quantityOrdered,
          unitPrice: l.unitPrice,
          discountType: l.discountType,
          discountValue: l.discountType === "NONE" ? "0" : l.discountValue || "0",
          notes: l.notes.trim() || null,
          prConversions:
            l.prConversions.length === 1
              ? [
                  {
                    prItemId: l.prConversions[0]!.prItemId,
                    quantity: l.quantityOrdered,
                  },
                ]
              : l.prConversions.map((c) => ({
                  prItemId: c.prItemId,
                  quantity: c.quantity,
                })),
        })),
      };

      const url = initial
        ? `/api/pesanan-pembelian/${initial.id}`
        : "/api/pesanan-pembelian";
      const res = await fetch(url, {
        method: initial ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan PO.");

      const savedId = data.item.id as number;
      if (submitAfterSave) {
        const subRes = await fetch(`/api/pesanan-pembelian/${savedId}/submit`, {
          method: "POST",
        });
        const subData = await subRes.json();
        if (!subRes.ok) {
          throw new Error(subData.error || "PO tersimpan, namun gagal diajukan.");
        }
      }

      if (onSaved) {
        onSaved();
      } else {
        router.push(`/pembelian/pesanan/${savedId}`);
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
            : "Buat Pesanan Pembelian (PO)"}
        </h1>
        {!initial && (
          <Link
            href="/pembelian/pesanan"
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
          <span className="text-[#98989D]">Pemasok *</span>
          <select
            required
            value={pemasokId}
            onChange={(e) => handlePemasokChange(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          >
            <option value="">Pilih Pemasok...</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.kodePemasok} — {s.namaPemasok}
              </option>
            ))}
          </select>
        </label>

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
          <span className="text-[#98989D]">Tanggal PO</span>
          <input
            type="date"
            value={poDate}
            onChange={(e) => setPoDate(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">Estimasi Kedatangan *</span>
          <input
            type="date"
            required
            value={expectedDate}
            onChange={(e) => setExpectedDate(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">Termin Pembayaran (Hari)</span>
          <input
            type="number"
            min={0}
            max={365}
            value={paymentTermsDays}
            onChange={(e) => setPaymentTermsDays(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">PPN Header (%)</span>
          <input
            type="number"
            step="0.01"
            min="0"
            max="100"
            value={ppnPercent}
            onChange={(e) => setPpnPercent(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          />
        </label>
      </div>

      {!initial && matchingPrs.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#00E5FF]/30 bg-[#00E5FF]/5 p-3 text-sm">
          <span className="text-[#00E5FF] font-medium">
            Tarik dari PR Disetujui (Gudang sama):
          </span>
          <select
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                handleImportPr(e.target.value);
                e.target.value = "";
              }
            }}
            className="rounded border border-[#2E2E2E] bg-[#121212] px-3 py-1.5 text-sm text-[#F5F5F7]"
          >
            <option value="">+ Pilih PR untuk digabung...</option>
            {matchingPrs.map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.documentNumber} ({pr.items.length} baris tersisa)
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F5F5F7]">
            Baris Pesanan
          </h2>
          <button
            type="button"
            onClick={() =>
              setLines((prev) => [
                ...prev,
                {
                  barangId: "",
                  quantityOrdered: "1",
                  unitPrice: "0",
                  discountType: "NONE",
                  discountValue: "0",
                  notes: "",
                  prConversions: [],
                },
              ])
            }
            className="rounded-lg border border-[#00E5FF]/40 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10"
          >
            + Tambah Baris
          </button>
        </div>

        <div className="space-y-2">
          {lines.map((line, idx) => {
            const calc = pricingPreview.perLine[idx];
            return (
              <div
                key={idx}
                className="space-y-2 rounded-lg border border-[#252525] bg-[#121212] p-3"
              >
                <div className="grid gap-2 sm:grid-cols-12">
                  <select
                    required
                    value={line.barangId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const found = barangOptions.find(
                        (b) => String(b.id) === nextId
                      );
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                barangId: nextId,
                                unitPrice: found?.hargaBeliDefault ?? l.unitPrice,
                              }
                            : l
                        )
                      );
                    }}
                    className="rounded border border-[#2E2E2E] bg-[#181818] px-2 py-1.5 text-sm text-[#F5F5F7] sm:col-span-4"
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
                    value={line.quantityOrdered}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, quantityOrdered: e.target.value }
                            : l
                        )
                      )
                    }
                    placeholder="Jumlah"
                    className="rounded border border-[#2E2E2E] bg-[#181818] px-2 py-1.5 text-sm text-[#F5F5F7] sm:col-span-2"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitPrice: e.target.value } : l
                        )
                      )
                    }
                    placeholder="Harga Satuan"
                    className="rounded border border-[#2E2E2E] bg-[#181818] px-2 py-1.5 text-sm text-[#F5F5F7] sm:col-span-2"
                  />
                  <select
                    value={line.discountType}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                discountType: e.target.value as PoDiscountType,
                              }
                            : l
                        )
                      )
                    }
                    className="rounded border border-[#2E2E2E] bg-[#181818] px-2 py-1.5 text-sm text-[#F5F5F7] sm:col-span-2"
                  >
                    {PO_DISCOUNT_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {PO_DISCOUNT_TYPE_LABELS[dt]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={line.discountType === "NONE"}
                    value={line.discountValue}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, discountValue: e.target.value }
                            : l
                        )
                      )
                    }
                    placeholder="Diskon"
                    className="rounded border border-[#2E2E2E] bg-[#181818] px-2 py-1.5 text-sm text-[#F5F5F7] disabled:opacity-40 sm:col-span-1"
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
                <div className="flex flex-wrap items-center justify-between text-xs text-[#98989D]">
                  <span>
                    {line.prConversions.length > 0
                      ? `Sumber PR: ${line.prConversions.map((c) => c.prNumber).join(", ")}`
                      : "Pesanan Langsung (Direct PO)"}
                  </span>
                  <span className="font-mono text-[#F5F5F7]">
                    Harga Netto: {formatIdrCurrency(calc?.netUnitPrice)} ·
                    Subtotal: {formatIdrCurrency(calc?.lineSubtotalNet)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-[#98989D]">Catatan PO</span>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-[#2E2E2E] bg-[#121212] px-3 py-2 text-[#F5F5F7]"
          />
        </label>

        <div className="rounded-xl border border-[#2E2E2E] bg-[#121212] p-4 text-sm space-y-1.5">
          <div className="flex justify-between text-[#98989D]">
            <span>Subtotal Netto</span>
            <span className="font-mono text-[#F5F5F7]">
              {formatIdrCurrency(pricingPreview.totals.subtotalNet)}
            </span>
          </div>
          <div className="flex justify-between text-[#98989D]">
            <span>PPN ({ppnPercent || 0}%)</span>
            <span className="font-mono text-[#F5F5F7]">
              {formatIdrCurrency(pricingPreview.totals.ppnAmount)}
            </span>
          </div>
          <div className="flex justify-between border-t border-[#2E2E2E] pt-2 text-base font-semibold text-[#00E5FF]">
            <span>Grand Total</span>
            <span className="font-mono">
              {formatIdrCurrency(pricingPreview.totals.grandTotal)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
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
          Simpan & Ajukan / Terbitkan
        </button>
      </div>
    </form>
  );
}
