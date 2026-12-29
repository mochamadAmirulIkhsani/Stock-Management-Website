"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  BARANG_KELUAR_REASON_LABELS,
  BARANG_KELUAR_REASONS,
  type BarangKeluarDetail,
  type BarangKeluarReason,
} from "@/lib/barang-keluar-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

export interface FormWarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
}

export interface FormCustomerOption {
  id: number;
  kodePelanggan: string;
  namaPelanggan: string;
}

export interface FormBarangOption {
  id: number;
  kodeSku: string;
  barcode: string | null;
  namaBarang: string;
  satuanName: string;
  hargaJualDefault: string | null;
}

export interface FormLokasiOption {
  id: number;
  gudangId: number;
  kodeLokasi: string;
  namaLokasi: string;
}

export interface FormStokRow {
  gudangId: number;
  barangId: number;
  sisaStok: string;
  lokasiId: number | null;
}

interface LineDraft {
  key: string;
  barangId: string;
  lokasiId: string;
  quantity: string;
  hargaJualSatuan: string;
  notes: string;
}

interface BarangKeluarFormClientProps {
  mode: "create" | "edit";
  initialDoc?: BarangKeluarDetail;
  warehouses: FormWarehouseOption[];
  customers: FormCustomerOption[];
  barangOptions: FormBarangOption[];
  lokasiOptions: FormLokasiOption[];
  stokRows: FormStokRow[];
  onSaved?: (doc: BarangKeluarDetail) => void;
  onCancelEdit?: () => void;
}

function toLocalDateTimeInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function BarangKeluarFormClient({
  mode,
  initialDoc,
  warehouses,
  customers,
  barangOptions,
  lokasiOptions,
  stokRows,
  onSaved,
  onCancelEdit,
}: BarangKeluarFormClientProps) {
  const router = useRouter();

  const defaultGudangId =
    initialDoc?.gudangId ??
    warehouses.find((w) => w.isDefault)?.id ??
    warehouses[0]?.id ??
    0;

  const [gudangId, setGudangId] = useState<string>(
    defaultGudangId ? String(defaultGudangId) : ""
  );
  const [reason, setReason] = useState<BarangKeluarReason>(
    initialDoc?.reason ?? "PENJUALAN"
  );
  const [pelangganId, setPelangganId] = useState<string>(
    initialDoc?.pelangganId ? String(initialDoc.pelangganId) : ""
  );
  const [issuedAt, setIssuedAt] = useState<string>(
    toLocalDateTimeInput(initialDoc?.issuedAt)
  );
  const [externalRef, setExternalRef] = useState<string>(
    initialDoc?.externalRef ?? ""
  );
  const [notes, setNotes] = useState<string>(initialDoc?.notes ?? "");
  const [scanInput, setScanInput] = useState("");
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);

  const [lines, setLines] = useState<LineDraft[]>(() => {
    if (initialDoc && initialDoc.items.length > 0) {
      return initialDoc.items.map((item, idx) => ({
        key: `line-${item.id}-${idx}`,
        barangId: String(item.barangId),
        lokasiId: item.lokasiId ? String(item.lokasiId) : "",
        quantity: item.quantity,
        hargaJualSatuan: item.hargaJualSatuan ?? "",
        notes: item.notes ?? "",
      }));
    }
    return [
      {
        key: "line-0",
        barangId: "",
        lokasiId: "",
        quantity: "1",
        hargaJualSatuan: "",
        notes: "",
      },
    ];
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const barangById = useMemo(
    () => new Map(barangOptions.map((b) => [String(b.id), b])),
    [barangOptions]
  );

  const filteredLokasi = useMemo(
    () => lokasiOptions.filter((l) => String(l.gudangId) === gudangId),
    [lokasiOptions, gudangId]
  );

  const stokMap = useMemo(() => {
    const map = new Map<string, FormStokRow>();
    for (const s of stokRows) {
      map.set(`${s.gudangId}:${s.barangId}`, s);
    }
    return map;
  }, [stokRows]);

  function getStockInfo(bId: string): FormStokRow | undefined {
    if (!gudangId || !bId) return undefined;
    return stokMap.get(`${gudangId}:${bId}`);
  }

  function handleReasonChange(nextReason: BarangKeluarReason) {
    setReason(nextReason);
    if (nextReason === "PEMAKAIAN_INTERNAL") {
      setPelangganId("");
      setLines((prev) =>
        prev.map((l) => ({
          ...l,
          hargaJualSatuan: "",
        }))
      );
    } else if (nextReason === "PENJUALAN") {
      setLines((prev) =>
        prev.map((l) => {
          if (l.hargaJualSatuan.trim() !== "" || !l.barangId) return l;
          const b = barangById.get(l.barangId);
          return {
            ...l,
            hargaJualSatuan: b?.hargaJualDefault ?? "",
          };
        })
      );
    }
  }

  function handleGudangChange(nextGudangId: string) {
    setGudangId(nextGudangId);
    setLines((prev) =>
      prev.map((l) => {
        const s = l.barangId
          ? stokMap.get(`${nextGudangId}:${l.barangId}`)
          : undefined;
        return {
          ...l,
          lokasiId: s?.lokasiId ? String(s.lokasiId) : "",
        };
      })
    );
  }

  function handleBarangChange(key: string, nextBarangId: string) {
    const b = barangById.get(nextBarangId);
    const s = nextBarangId && gudangId ? stokMap.get(`${gudangId}:${nextBarangId}`) : undefined;
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        let nextHarga = l.hargaJualSatuan;
        if (reason === "PENJUALAN") {
          nextHarga = b?.hargaJualDefault ?? "";
        } else if (reason === "PEMAKAIAN_INTERNAL") {
          nextHarga = "";
        }
        return {
          ...l,
          barangId: nextBarangId,
          lokasiId: s?.lokasiId ? String(s.lokasiId) : "",
          hargaJualSatuan: nextHarga,
        };
      })
    );
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${Math.random()}`,
        barangId: "",
        lokasiId: "",
        quantity: "1",
        hargaJualSatuan: "",
        notes: "",
      },
    ]);
  }

  function removeLine(key: string) {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  }

  function handleScanSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = scanInput.trim().toLowerCase();
    if (!code) return;

    const matched = barangOptions.find(
      (b) =>
        b.kodeSku.toLowerCase() === code ||
        (b.barcode && b.barcode.toLowerCase() === code)
    );

    if (!matched) {
      setScanFeedback(`Kode SKU atau barcode "${scanInput.trim()}" tidak ditemukan.`);
      return;
    }

    const matchedId = String(matched.id);
    const s = gudangId ? stokMap.get(`${gudangId}:${matchedId}`) : undefined;

    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.barangId === matchedId);
      if (existingIdx >= 0) {
        return prev.map((l, i) => {
          if (i !== existingIdx) return l;
          const currQty = Number(l.quantity) || 0;
          return { ...l, quantity: String(currQty + 1) };
        });
      }

      const emptyIdx = prev.findIndex((l) => l.barangId === "");
      const newLine: LineDraft = {
        key: `line-${Date.now()}-${Math.random()}`,
        barangId: matchedId,
        lokasiId: s?.lokasiId ? String(s.lokasiId) : "",
        quantity: "1",
        hargaJualSatuan:
          reason === "PENJUALAN" ? (matched.hargaJualDefault ?? "") : "",
        notes: "",
      };

      if (emptyIdx >= 0) {
        return prev.map((l, i) => (i === emptyIdx ? newLine : l));
      }
      return [...prev, newLine];
    });

    setScanFeedback(
      `Ditambahkan: [${matched.kodeSku}] ${matched.namaBarang}`
    );
    setScanInput("");
  }

  const totalNilaiJualPreview = useMemo(() => {
    let sum = 0;
    let hasAny = false;
    for (const l of lines) {
      const qty = Number(l.quantity);
      const price = l.hargaJualSatuan.trim() === "" ? null : Number(l.hargaJualSatuan);
      if (Number.isFinite(qty) && qty > 0 && price !== null && Number.isFinite(price) && price >= 0) {
        hasAny = true;
        sum += qty * price;
      }
    }
    return hasAny ? sum : null;
  }, [lines]);

  async function submitDocument(postImmediately: boolean) {
    setError(null);

    if (!gudangId) {
      setError("Gudang asal wajib dipilih.");
      return;
    }
    if (reason === "PENJUALAN" && !pelangganId) {
      setError("Pelanggan wajib dipilih untuk alasan Penjualan / Pengiriman Pelanggan.");
      return;
    }
    if (reason === "LAINNYA" && !notes.trim()) {
      setError("Catatan header wajib diisi untuk alasan Pengeluaran Lainnya.");
      return;
    }

    const parsedItems = lines.map((l) => ({
      barangId: Number(l.barangId),
      lokasiId: l.lokasiId ? Number(l.lokasiId) : null,
      quantity: l.quantity.trim(),
      hargaJualSatuan:
        l.hargaJualSatuan.trim() === "" ? null : l.hargaJualSatuan.trim(),
      notes: l.notes.trim() || null,
    }));

    if (parsedItems.some((i) => !Number.isInteger(i.barangId) || i.barangId <= 0)) {
      setError("Semua baris harus memilih Barang.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        gudangId: Number(gudangId),
        reason,
        pelangganId:
          reason === "PEMAKAIAN_INTERNAL"
            ? null
            : pelangganId
              ? Number(pelangganId)
              : null,
        issuedAt: issuedAt ? new Date(issuedAt).toISOString() : null,
        externalRef: externalRef.trim() || null,
        notes: notes.trim() || null,
        items: parsedItems,
      };

      if (mode === "create") {
        payload.postImmediately = postImmediately;
      }

      const url =
        mode === "edit" && initialDoc
          ? `/api/barang-keluar/${initialDoc.id}`
          : "/api/barang-keluar";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan dokumen Barang Keluar.");
        return;
      }

      if (onSaved) {
        onSaved(data.item);
      } else {
        router.push(`/barang-keluar/${data.item.id}`);
        router.refresh();
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Header Section */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          Informasi Dokumen
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="form-gudang"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Gudang Asal <span className="text-[#FF453A]">*</span>
            </label>
            <select
              id="form-gudang"
              value={gudangId}
              onChange={(e) => handleGudangChange(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">Pilih Gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={String(w.id)}>
                  {w.kodeGudang} — {w.namaGudang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="form-reason"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Alasan Pengeluaran <span className="text-[#FF453A]">*</span>
            </label>
            <select
              id="form-reason"
              value={reason}
              onChange={(e) =>
                handleReasonChange(e.target.value as BarangKeluarReason)
              }
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              {BARANG_KELUAR_REASONS.map((r) => (
                <option key={r} value={r}>
                  {BARANG_KELUAR_REASON_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="form-pelanggan"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Pelanggan{" "}
              {reason === "PENJUALAN" ? (
                <span className="text-[#FF453A]">* (Wajib)</span>
              ) : reason === "PEMAKAIAN_INTERNAL" ? (
                <span className="text-[#98989D]">(Tidak digunakan)</span>
              ) : (
                <span className="text-[#98989D]">(Opsional)</span>
              )}
            </label>
            <select
              id="form-pelanggan"
              value={pelangganId}
              disabled={reason === "PEMAKAIAN_INTERNAL"}
              onChange={(e) => setPelangganId(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">
                {reason === "PEMAKAIAN_INTERNAL"
                  ? "— Kosong (Pemakaian Internal) —"
                  : "— Pilih Pelanggan —"}
              </option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.kodePelanggan} — {c.namaPelanggan}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="form-issued-at"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Tanggal Pengeluaran
            </label>
            <input
              id="form-issued-at"
              type="datetime-local"
              value={issuedAt}
              onChange={(e) => setIssuedAt(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="form-ext-ref"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Referensi Eksternal (Surat Jalan / Invoice)
            </label>
            <input
              id="form-ext-ref"
              type="text"
              value={externalRef}
              onChange={(e) => setExternalRef(e.target.value)}
              placeholder="Contoh: SJ-2026-001"
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="form-notes"
              className="mb-1 block text-xs font-medium text-[#98989D]"
            >
              Catatan Header{" "}
              {reason === "LAINNYA" && (
                <span className="text-[#FF453A]">* (Wajib)</span>
              )}
            </label>
            <input
              id="form-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                reason === "LAINNYA"
                  ? "Jelaskan alasan pengeluaran lainnya..."
                  : "Catatan tambahan (opsional)"
              }
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Scanner bar */}
      <form
        onSubmit={handleScanSubmit}
        className="flex flex-col gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:flex-row sm:items-center"
      >
        <div className="flex-1">
          <label
            htmlFor="sku-scanner"
            className="mb-1 block text-xs font-medium text-[#98989D]"
          >
            Pindai Kode SKU / Barcode (Tekan Enter untuk menambah atau menaikkan jumlah)
          </label>
          <input
            id="sku-scanner"
            type="text"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Pindai atau ketik kode SKU / barcode..."
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="mt-auto rounded-lg border border-[#00E5FF]/50 bg-[#00E5FF]/10 px-4 py-2 text-sm font-medium text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/20"
        >
          Tambah via Pindai
        </button>
        {scanFeedback && (
          <p className="text-xs text-[#98989D] sm:ml-2">{scanFeedback}</p>
        )}
      </form>

      {/* Lines Table */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">
              Daftar Baris Barang
            </h2>
            <p className="text-xs text-[#98989D]">
              Harga Jual Satuan bersifat opsional dan terpisah penuh dari Biaya Rata-Rata Satuan (Valuasi Stok MWA).
            </p>
          </div>
          <button
            type="button"
            onClick={addLine}
            className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-xs font-medium text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
          >
            + Tambah Baris
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#252525] text-xs uppercase text-[#98989D]">
              <tr>
                <th className="px-3 py-2.5">Barang</th>
                <th className="px-3 py-2.5">Lokasi Gudang</th>
                <th className="px-3 py-2.5 text-right">Sisa Stok</th>
                <th className="px-3 py-2.5 text-right">Jumlah</th>
                <th className="px-3 py-2.5 text-right">Harga Jual Satuan (IDR)</th>
                <th className="px-3 py-2.5 text-right">Subtotal Jual</th>
                <th className="px-3 py-2.5">Catatan Baris</th>
                <th className="px-3 py-2.5 text-right">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {lines.map((line) => {
                const b = barangById.get(line.barangId);
                const stock = getStockInfo(line.barangId);
                const qtyNum = Number(line.quantity);
                const priceNum =
                  line.hargaJualSatuan.trim() === ""
                    ? null
                    : Number(line.hargaJualSatuan);
                const subtotal =
                  Number.isFinite(qtyNum) &&
                  qtyNum > 0 &&
                  priceNum !== null &&
                  Number.isFinite(priceNum) &&
                  priceNum >= 0
                    ? qtyNum * priceNum
                    : null;

                return (
                  <tr key={line.key}>
                    <td className="min-w-[220px] px-3 py-2.5">
                      <select
                        value={line.barangId}
                        onChange={(e) =>
                          handleBarangChange(line.key, e.target.value)
                        }
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                      >
                        <option value="">Pilih Barang</option>
                        {barangOptions.map((opt) => (
                          <option key={opt.id} value={String(opt.id)}>
                            {opt.kodeSku} — {opt.namaBarang} ({opt.satuanName})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="min-w-[150px] px-3 py-2.5">
                      <select
                        value={line.lokasiId}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? { ...l, lokasiId: e.target.value }
                                : l
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                      >
                        <option value="">— Tanpa Lokasi —</option>
                        {filteredLokasi.map((loc) => (
                          <option key={loc.id} value={String(loc.id)}>
                            {loc.kodeLokasi} — {loc.namaLokasi}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs text-[#98989D]">
                      {stock ? `${stock.sisaStok} ${b?.satuanName ?? ""}` : "0.00"}
                    </td>
                    <td className="w-28 px-3 py-2.5">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? { ...l, quantity: e.target.value }
                                : l
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-right font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                      />
                    </td>
                    <td className="w-40 px-3 py-2.5">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.hargaJualSatuan}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? { ...l, hargaJualSatuan: e.target.value }
                                : l
                            )
                          )
                        }
                        placeholder="Opsional"
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-right font-mono text-sm text-white placeholder-[#98989D]/60 focus:border-[#00E5FF] focus:outline-none"
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-sm text-white">
                      {subtotal !== null ? formatIdrCurrency(subtotal) : "—"}
                    </td>
                    <td className="min-w-[140px] px-3 py-2.5">
                      <input
                        type="text"
                        value={line.notes}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? { ...l, notes: e.target.value }
                                : l
                            )
                          )
                        }
                        placeholder="Catatan baris..."
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-sm text-white placeholder-[#98989D]/60 focus:border-[#00E5FF] focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={lines.length <= 1}
                        onClick={() => removeLine(line.key)}
                        className="rounded-lg border border-[#FF453A]/40 px-2.5 py-1 text-xs text-[#FF453A] hover:bg-[#FF453A]/15 disabled:opacity-30"
                      >
                        Hapus
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-[#2C2C2E] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-[#98989D]">
            Total Estimasi Nilai Jual:{" "}
            <span className="font-mono font-semibold text-white">
              {totalNilaiJualPreview !== null
                ? formatIdrCurrency(totalNilaiJualPreview)
                : "—"}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {mode === "edit" ? (
              <>
                {onCancelEdit && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onCancelEdit}
                    className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm font-medium text-[#98989D] hover:text-white"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDocument(false)}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {submitting ? "Menyimpan..." : "Simpan Perubahan Draft"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDocument(false)}
                  className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm font-semibold text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF] disabled:opacity-50"
                >
                  {submitting ? "Memproses..." : "Simpan sebagai Draft"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDocument(true)}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {submitting ? "Memproses..." : "Simpan & Langsung Posting"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
