"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BarcodeScannerModal } from "@/components/barcode-scanner-modal";

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  sisaStok: string;
}

interface MutasiItem {
  id: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  type: "MASUK" | "KELUAR" | "OPNAME" | "VOID";
  quantityDelta: string;
  resultingBalance: string;
  note: string | null;
  dibuatOlehUsername: string;
  createdAt: string;
}

interface MutasiClientProps {
  initialType: "MASUK" | "KELUAR";
  initialBarangId: string;
}

export function MutasiClient({
  initialType,
  initialBarangId,
}: MutasiClientProps) {
  const [type, setType] = useState<"MASUK" | "KELUAR">(initialType);
  const [barangList, setBarangList] = useState<BarangOption[]>([]);
  const [barangId, setBarangId] = useState<string>(initialBarangId);
  const [skuInput, setSkuInput] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");

  const quantityInputRef = useRef<HTMLInputElement | null>(null);

  const [history, setHistory] = useState<MutasiItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    setType(initialType);
  }, [initialType]);

  useEffect(() => {
    if (initialBarangId) {
      setBarangId(initialBarangId);
    }
  }, [initialBarangId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [barangRes, mutasiRes] = await Promise.all([
        fetch("/api/barang?archived=false&pageSize=100", { cache: "no-store" }),
        fetch("/api/mutasi-stok?pageSize=20", { cache: "no-store" }),
      ]);

      if (barangRes.ok) {
        const bData = await barangRes.json();
        const items: BarangOption[] = bData.items ?? [];
        setBarangList(items);
        setBarangId((prev) => {
          if (prev && items.some((b) => String(b.id) === prev)) return prev;
          return items[0] ? String(items[0].id) : "";
        });
      }

      if (mutasiRes.ok) {
        const mData = await mutasiRes.json();
        setHistory(mData.items ?? []);
      }
    } catch {
      setError("Gagal memuat data mutasi stok.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedBarang = barangList.find((b) => String(b.id) === barangId) ?? null;

  const resolveSku = useCallback(
    async (rawSku: string) => {
      const normalized = rawSku.trim().toLowerCase();
      if (!normalized) return;

      setError(null);
      setSuccessMessage(null);

      let matched = barangList.find(
        (b) => b.kodeSku.toLowerCase() === normalized
      );

      if (!matched) {
        try {
          const res = await fetch(
            `/api/barang?q=${encodeURIComponent(rawSku.trim())}&archived=false&pageSize=20`,
            { cache: "no-store" }
          );
          if (res.ok) {
            const data = await res.json();
            const items: BarangOption[] = data.items ?? [];
            matched = items.find((b) => b.kodeSku.toLowerCase() === normalized);
            if (matched && !barangList.some((b) => b.id === matched!.id)) {
              setBarangList((prev) => [matched!, ...prev]);
            }
          }
        } catch {
          setError("Gagal mencari SKU di server.");
          return;
        }
      }

      if (!matched) {
        setError(`SKU "${rawSku.trim()}" tidak ditemukan atau sudah diarsipkan.`);
        return;
      }

      setBarangId(String(matched.id));
      setSkuInput(matched.kodeSku);
      setSuccessMessage(
        `Barang dipilih: [${matched.kodeSku}] ${matched.namaBarang}`
      );
      quantityInputRef.current?.focus();
    },
    [barangList]
  );

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const parsedBarangId = Number(barangId);
    if (!Number.isInteger(parsedBarangId) || parsedBarangId <= 0) {
      setError("Pilih barang terlebih dahulu.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/mutasi-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barangId: parsedBarangId,
          type,
          quantity: quantity.trim(),
          note: note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan mutasi stok.");
        return;
      }

      const label = type === "MASUK" ? "Barang Masuk" : "Barang Keluar";
      setSuccessMessage(
        `${label} berhasil dicatat. Sisa stok terbaru: ${data.barang.sisaStok} ${selectedBarang?.satuanName ?? ""}`.trim()
      );
      setQuantity("");
      setNote("");
      await loadData();
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan mutasi stok.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Mutasi Stok</h1>
        <p className="mt-1 text-sm text-slate-600">
          Catat setiap pergerakan barang masuk dan barang keluar secara atomik.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="grid grid-cols-2 gap-3" role="tablist" aria-label="Jenis mutasi stok">
          <button
            type="button"
            role="tab"
            aria-selected={type === "MASUK"}
            onClick={() => {
              setType("MASUK");
              setError(null);
              setSuccessMessage(null);
            }}
            className={`min-h-[48px] rounded-lg px-4 py-3 text-sm font-semibold transition-colors ${
              type === "MASUK"
                ? "bg-emerald-600 text-white shadow-sm"
                : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            + Barang Masuk
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={type === "KELUAR"}
            onClick={() => {
              setType("KELUAR");
              setError(null);
              setSuccessMessage(null);
            }}
            className={`min-h-[48px] rounded-lg px-4 py-3 text-sm font-semibold transition-colors ${
              type === "KELUAR"
                ? "bg-rose-600 text-white shadow-sm"
                : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            - Barang Keluar
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              {successMessage}
            </div>
          )}

          <div>
            <label htmlFor="mutasi-sku" className="block text-sm font-medium text-slate-700">
              Scan / Input Kode SKU
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="mutasi-sku"
                type="text"
                value={skuInput}
                onChange={(e) => setSkuInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void resolveSku(skuInput);
                  }
                }}
                placeholder="Scan barcode (USB/Bluetooth) atau ketik kode SKU + Enter"
                className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-slate-500 focus:outline-none sm:text-sm"
              />
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => void resolveSku(skuInput)}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cari SKU
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[44px] rounded-lg border border-slate-900 bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                >
                  Scan Kamera
                </button>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="mutasi-barang" className="block text-sm font-medium text-slate-700">
              Barang
            </label>
            <select
              id="mutasi-barang"
              value={barangId}
              onChange={(e) => setBarangId(e.target.value)}
              disabled={loading || barangList.length === 0}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              {barangList.length === 0 ? (
                <option value="">Belum ada barang aktif</option>
              ) : (
                barangList.map((item) => (
                  <option key={item.id} value={item.id}>
                    [{item.kodeSku}] {item.namaBarang} — Sisa: {item.sisaStok} {item.satuanName}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="mutasi-jumlah" className="block text-sm font-medium text-slate-700">
              Jumlah {selectedBarang ? `(${selectedBarang.satuanName})` : ""}
            </label>
            <input
              ref={quantityInputRef}
              id="mutasi-jumlah"
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Contoh: 10 atau 2.50"
              required
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-slate-500 focus:outline-none"
            />
            {selectedBarang && (
              <p className="mt-1 text-xs text-slate-500">
                Sisa stok saat ini:{" "}
                <span className="font-medium text-slate-700">
                  {selectedBarang.sisaStok} {selectedBarang.satuanName}
                </span>
              </p>
            )}
          </div>

          <div>
            <label htmlFor="mutasi-catatan" className="block text-sm font-medium text-slate-700">
              Catatan (Opsional)
            </label>
            <input
              id="mutasi-catatan"
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                type === "MASUK"
                  ? "Contoh: Restok dari supplier"
                  : "Contoh: Pengiriman pesanan pelanggan"
              }
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || barangList.length === 0}
            className={`min-h-[48px] w-full rounded-lg px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
              type === "MASUK"
                ? "bg-emerald-600 hover:bg-emerald-700"
                : "bg-rose-600 hover:bg-rose-700"
            }`}
          >
            {submitting
              ? "Menyimpan..."
              : type === "MASUK"
                ? "Simpan Barang Masuk"
                : "Simpan Barang Keluar"}
          </button>
        </form>
      </section>

      <BarcodeScannerModal
        open={scannerOpen}
        onDetected={(code) => {
          setSkuInput(code);
          void resolveSku(code);
        }}
        onClose={() => setScannerOpen(false)}
      />

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-900">
            Riwayat Mutasi Stok Terbaru
          </h2>
        </div>

        {loading ? (
          <div className="p-6 text-center text-sm text-slate-500">Memuat riwayat mutasi...</div>
        ) : history.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            Belum ada mutasi stok yang tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Barang</th>
                  <th className="px-4 py-3">Jenis</th>
                  <th className="px-4 py-3 text-right">Perubahan</th>
                  <th className="px-4 py-3 text-right">Sisa Stok</th>
                  <th className="px-4 py-3">Catatan</th>
                  <th className="px-4 py-3">Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {history.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                      {new Date(row.createdAt).toLocaleString("id-ID")}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{row.namaBarang}</div>
                      <div className="text-xs text-slate-500">{row.kodeSku}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${
                          row.type === "MASUK"
                            ? "bg-emerald-100 text-emerald-800"
                            : row.type === "KELUAR"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {row.type}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900">
                      {Number(row.quantityDelta) > 0 ? `+${row.quantityDelta}` : row.quantityDelta}{" "}
                      {row.satuanName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-700">
                      {row.resultingBalance} {row.satuanName}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {row.note ?? <span className="text-slate-400">-</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-700">
                      {row.dibuatOlehUsername}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
