"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BarcodeScannerModal } from "@/components/barcode-scanner-modal";
import {
  formatIdrCurrency,
  formatUnitCostIdr,
} from "@/lib/valuasi-stok-constants";

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  sisaStok: string;
}

interface UserOption {
  id: number;
  username: string;
}

interface GudangOption {
  id: number;
  kode: string;
  nama: string;
  isDefault: boolean;
}

interface MutasiItem {
  id: number;
  gudangId: number;
  gudangKode: string;
  gudangName: string;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  type:
    | "MASUK"
    | "KELUAR"
    | "OPNAME"
    | "PENYESUAIAN"
    | "TRANSFER_KELUAR"
    | "TRANSFER_MASUK"
    | "REVALUASI"
    | "RETUR_PEMBELIAN"
    | "VOID";
  quantityDelta: string;
  resultingBalance: string;
  unitCost: string | null;
  totalCostDelta: string | null;
  resultingUnitCost: string | null;
  resultingTotalValue: string | null;
  note: string | null;
  documentNumber: string | null;
  documentType: string | null;
  documentId: number | null;
  referenceMutasiId: number | null;
  isVoided: boolean;
  dibuatOleh: number;
  dibuatOlehUsername: string;
  createdAt: string;
}

interface MutasiClientProps {
  initialType: "MASUK" | "KELUAR" | "OPNAME";
  initialBarangId: string;
  canOpname: boolean;
  canVoid: boolean;
  canExport: boolean;
  usersList: UserOption[];
  gudangList?: GudangOption[];
}

export function MutasiClient({
  initialType,
  initialBarangId,
  canOpname,
  canVoid,
  canExport,
  usersList,
  gudangList: initialGudangList = [],
}: MutasiClientProps) {
  const [type, setType] = useState<"MASUK" | "KELUAR" | "OPNAME">(initialType);
  const [gudangList, setGudangList] = useState<GudangOption[]>(initialGudangList);
  const defaultGudang =
    initialGudangList.find((g) => g.isDefault) ?? initialGudangList[0] ?? null;
  const [gudangId, setGudangId] = useState<string>(
    defaultGudang ? String(defaultGudang.id) : ""
  );
  const [barangList, setBarangList] = useState<BarangOption[]>([]);
  const [barangId, setBarangId] = useState<string>(initialBarangId);
  const [skuInput, setSkuInput] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");

  // History filters & pagination
  const [filterGudangId, setFilterGudangId] = useState("");
  const [filterBarangId, setFilterBarangId] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");
  const [filterDibuatOleh, setFilterDibuatOleh] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const quantityInputRef = useRef<HTMLInputElement | null>(null);

  const [history, setHistory] = useState<MutasiItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // VOID modal/inline state
  const [voidTarget, setVoidTarget] = useState<MutasiItem | null>(null);
  const [voidNote, setVoidNote] = useState("");
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  useEffect(() => {
    setType(initialType);
  }, [initialType]);

  useEffect(() => {
    if (initialBarangId) {
      setBarangId(initialBarangId);
    }
  }, [initialBarangId]);

  const loadBarang = useCallback(async () => {
    const barangRes = await fetch("/api/barang?archived=false&pageSize=100", {
      cache: "no-store",
    });
    if (barangRes.ok) {
      const bData = await barangRes.json();
      const items: BarangOption[] = bData.items ?? [];
      setBarangList(items);
      setBarangId((prev) => {
        if (prev && items.some((b) => String(b.id) === prev)) return prev;
        return items[0] ? String(items[0].id) : "";
      });
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
      });
      if (filterGudangId) params.set("gudangId", filterGudangId);
      if (filterBarangId) params.set("barangId", filterBarangId);
      if (filterType) params.set("type", filterType);
      if (filterStartDate) params.set("startDate", filterStartDate);
      if (filterEndDate) params.set("endDate", filterEndDate);
      if (filterDibuatOleh) params.set("dibuatOleh", filterDibuatOleh);

      const mutasiRes = await fetch(`/api/mutasi-stok?${params.toString()}`, {
        cache: "no-store",
      });
      if (mutasiRes.ok) {
        const mData = await mutasiRes.json();
        setHistory(mData.items ?? []);
        setTotal(mData.total ?? 0);
        setTotalPages(mData.totalPages ?? 1);
      }
    } catch {
      setError("Gagal memuat riwayat mutasi stok.");
    } finally {
      setHistoryLoading(false);
      setLoading(false);
    }
  }, [page, filterGudangId, filterBarangId, filterType, filterStartDate, filterEndDate, filterDibuatOleh]);

  useEffect(() => {
    void loadBarang();
  }, [loadBarang]);

  useEffect(() => {
    if (gudangList.length > 0) return;
    fetch("/api/lookups/gudang", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const items: GudangOption[] = data?.items ?? [];
        if (items.length > 0) {
          setGudangList(items);
          const def = items.find((g) => g.isDefault) ?? items[0];
          if (def) setGudangId(String(def.id));
        }
      })
      .catch(() => {});
  }, [gudangList.length]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const selectedBarang = barangList.find((b) => String(b.id) === barangId) ?? null;

  const opnamePreviewDelta = (() => {
    if (type !== "OPNAME" || !selectedBarang) return null;
    const trimmed = quantity.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
    const actual = Number(trimmed);
    const current = Number(selectedBarang.sisaStok);
    const diff = actual - current;
    return `${diff >= 0 ? "+" : ""}${diff.toFixed(2)}`;
  })();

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
      const parsedGudangId = Number(gudangId);
      const validGudangId =
        Number.isInteger(parsedGudangId) && parsedGudangId > 0
          ? parsedGudangId
          : undefined;
      const endpoint =
        type === "OPNAME" ? "/api/mutasi-stok/opname" : "/api/mutasi-stok";
      const payload =
        type === "OPNAME"
          ? {
              barangId: parsedBarangId,
              ...(validGudangId ? { gudangId: validGudangId } : {}),
              actualQuantity: quantity.trim(),
              note: note.trim(),
            }
          : {
              barangId: parsedBarangId,
              ...(validGudangId ? { gudangId: validGudangId } : {}),
              type,
              quantity: quantity.trim(),
              note: note.trim() || null,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan mutasi stok.");
        return;
      }

      const label =
        type === "MASUK"
          ? "Barang Masuk"
          : type === "KELUAR"
            ? "Barang Keluar"
            : "Stok Opname";
      setSuccessMessage(
        `${label} berhasil dicatat. Sisa stok terbaru: ${data.barang.sisaStok} ${selectedBarang?.satuanName ?? ""}`.trim()
      );
      setQuantity("");
      setNote("");
      await Promise.all([loadBarang(), loadHistory()]);
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan mutasi stok.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!voidTarget) return;
    setVoidError(null);
    setError(null);
    setSuccessMessage(null);
    setVoidSubmitting(true);

    try {
      const res = await fetch(`/api/mutasi-stok/${voidTarget.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: voidNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVoidError(data.error ?? "Gagal melakukan VOID mutasi.");
        return;
      }

      setSuccessMessage(
        `Mutasi #${voidTarget.id} berhasil di-VOID. Sisa stok terbaru: ${data.barang.sisaStok} ${voidTarget.satuanName}.`
      );
      setVoidTarget(null);
      setVoidNote("");
      await Promise.all([loadBarang(), loadHistory()]);
    } catch {
      setVoidError("Terjadi kesalahan jaringan saat memproses VOID.");
    } finally {
      setVoidSubmitting(false);
    }
  }

  function resetFilters() {
    setFilterGudangId("");
    setFilterBarangId("");
    setFilterType("");
    setFilterStartDate("");
    setFilterEndDate("");
    setFilterDibuatOleh("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Mutasi Stok</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Catat setiap pergerakan barang masuk, barang keluar, stok opname, dan pantau riwayat mutasi.
        </p>
      </div>

      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5  sm:p-6">
        <div
          className={`grid gap-3 ${canOpname ? "grid-cols-3" : "grid-cols-2"}`}
          role="tablist"
          aria-label="Jenis mutasi stok"
        >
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
                ? "bg-[#00E5FF] text-[#121212] "
                : "border border-[#2C2C2E] bg-[#121212] text-white hover:bg-[#252525]"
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
                ? "bg-rose-600 text-white "
                : "border border-[#2C2C2E] bg-[#121212] text-white hover:bg-[#252525]"
            }`}
          >
            - Barang Keluar
          </button>
          {canOpname && (
            <button
              type="button"
              role="tab"
              aria-selected={type === "OPNAME"}
              onClick={() => {
                setType("OPNAME");
                setError(null);
                setSuccessMessage(null);
              }}
              className={`min-h-[48px] rounded-lg px-4 py-3 text-sm font-semibold transition-colors ${
                type === "OPNAME"
                  ? "bg-amber-600 text-white "
                  : "border border-[#2C2C2E] bg-[#121212] text-white hover:bg-[#252525]"
              }`}
            >
              Stok Opname
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="rounded-lg border border-[#32D74B]/40 bg-[#121212] px-4 py-3 text-sm text-[#32D74B]"
            >
              {successMessage}
            </div>
          )}

          <div>
            <label htmlFor="mutasi-sku" className="block text-sm font-medium text-white">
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
                className="min-h-[44px] flex-1 rounded-lg border border-[#2C2C2E] px-3 py-2 text-base text-white focus:border-slate-500 focus:outline-none sm:text-sm"
              />
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => void resolveSku(skuInput)}
                  className="min-h-[44px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2 text-sm font-medium text-white hover:bg-[#121212]"
                >
                  Cari SKU
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[44px] rounded-lg border border-slate-900 bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF]"
                >
                  Scan Kamera
                </button>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="mutasi-gudang" className="block text-sm font-medium text-white">
              Gudang
            </label>
            <select
              id="mutasi-gudang"
              value={gudangId}
              onChange={(e) => setGudangId(e.target.value)}
              disabled={gudangList.length === 0}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-slate-500 focus:outline-none"
            >
              {gudangList.length === 0 ? (
                <option value="">Gudang Utama (Default)</option>
              ) : (
                gudangList.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{g.kode}] {g.nama}
                    {g.isDefault ? " (Default)" : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="mutasi-barang" className="block text-sm font-medium text-white">
              Barang
            </label>
            <select
              id="mutasi-barang"
              value={barangId}
              onChange={(e) => setBarangId(e.target.value)}
              disabled={loading || barangList.length === 0}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-slate-500 focus:outline-none"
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
            <label htmlFor="mutasi-jumlah" className="block text-sm font-medium text-white">
              {type === "OPNAME" ? "Stok Fisik Aktual" : "Jumlah"}{" "}
              {selectedBarang ? `(${selectedBarang.satuanName})` : ""}
            </label>
            <input
              ref={quantityInputRef}
              id="mutasi-jumlah"
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder={
                type === "OPNAME"
                  ? "Masukkan jumlah fisik aktual (contoh: 8 atau 0)"
                  : "Contoh: 10 atau 2.50"
              }
              required
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-base text-white focus:border-slate-500 focus:outline-none"
            />
            {selectedBarang && (
              <p className="mt-1 text-xs text-[#98989D]">
                Sisa stok saat ini:{" "}
                <span className="font-medium text-white">
                  {selectedBarang.sisaStok} {selectedBarang.satuanName}
                </span>
                {opnamePreviewDelta !== null && (
                  <>
                    {" · "}Selisih opname:{" "}
                    <span className="font-semibold text-amber-700">
                      {opnamePreviewDelta} {selectedBarang.satuanName}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="mutasi-catatan" className="block text-sm font-medium text-white">
              {type === "OPNAME" ? "Catatan Stok Opname (Wajib)" : "Catatan (Opsional)"}
            </label>
            <input
              id="mutasi-catatan"
              type="text"
              maxLength={500}
              required={type === "OPNAME"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                type === "MASUK"
                  ? "Contoh: Restok dari pemasok"
                  : type === "KELUAR"
                    ? "Contoh: Pengiriman pesanan pelanggan"
                    : "Contoh: Hasil hitung fisik gudang bulanan"
              }
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm text-white focus:border-slate-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || barangList.length === 0}
            className={`min-h-[48px] w-full rounded-lg px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
              type === "MASUK"
                ? "bg-[#00E5FF] hover:bg-[#33ECFF]"
                : type === "KELUAR"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-amber-600 hover:bg-amber-700"
            }`}
          >
            {submitting
              ? "Menyimpan..."
              : type === "MASUK"
                ? "Simpan Barang Masuk"
                : type === "KELUAR"
                  ? "Simpan Barang Keluar"
                  : "Simpan Stok Opname"}
          </button>
        </form>
      </section>

      {voidTarget && (
        <section
          aria-label="Konfirmasi VOID Mutasi"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-5  sm:p-6"
        >
          <h2 className="text-base font-semibold text-white">
            VOID Mutasi #{voidTarget.id} — {voidTarget.namaBarang}
          </h2>
          <p className="mt-1 text-sm text-white">
            Jenis: <span className="font-semibold">{voidTarget.type}</span> · Perubahan:{" "}
            <span className="font-mono font-semibold">
              {voidTarget.quantityDelta} {voidTarget.satuanName}
            </span>
          </p>
          <form onSubmit={handleVoidSubmit} className="mt-4 space-y-3">
            {voidError && (
              <div
                role="alert"
                className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-2 text-sm text-rose-800"
              >
                {voidError}
              </div>
            )}
            <div>
              <label htmlFor="void-catatan" className="block text-sm font-medium text-white">
                Catatan VOID (Wajib)
              </label>
              <input
                id="void-catatan"
                type="text"
                required
                maxLength={500}
                value={voidNote}
                onChange={(e) => setVoidNote(e.target.value)}
                placeholder="Alasan pembatalan mutasi ini"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-slate-500 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={voidSubmitting}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {voidSubmitting ? "Memproses..." : "Konfirmasi VOID"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoidTarget(null);
                  setVoidNote("");
                  setVoidError(null);
                }}
                className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2 text-sm font-medium text-white hover:bg-[#121212]"
              >
                Batal
              </button>
            </div>
          </form>
        </section>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onDetected={(code) => {
          setSkuInput(code);
          void resolveSku(code);
        }}
        onClose={() => setScannerOpen(false)}
      />

      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] ">
        <div className="border-b border-[#2C2C2E] px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-white">
              Riwayat Mutasi Stok
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {canExport &&
                (["xlsx", "csv", "pdf"] as const).map((fmt) => {
                  const params = new URLSearchParams({ format: fmt });
                  if (filterGudangId) params.set("gudangId", filterGudangId);
                  if (filterBarangId) params.set("barangId", filterBarangId);
                  if (filterType) params.set("type", filterType);
                  if (filterStartDate) params.set("startDate", filterStartDate);
                  if (filterEndDate) params.set("endDate", filterEndDate);
                  if (filterDibuatOleh) params.set("dibuatOleh", filterDibuatOleh);
                  return (
                    <a
                      key={fmt}
                      href={`/api/reports/mutasi-stok?${params.toString()}`}
                      download
                      className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#121212]"
                    >
                      Ekspor {fmt.toUpperCase()}
                    </a>
                  );
                })}
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#121212]"
              >
                Reset Filter
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label htmlFor="filter-gudang" className="block text-xs font-medium text-[#98989D]">
                Filter Gudang
              </label>
              <select
                id="filter-gudang"
                value={filterGudangId}
                onChange={(e) => {
                  setFilterGudangId(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
              >
                <option value="">Semua Gudang</option>
                {gudangList.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{g.kode}] {g.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-barang" className="block text-xs font-medium text-[#98989D]">
                Filter Barang
              </label>
              <select
                id="filter-barang"
                value={filterBarangId}
                onChange={(e) => {
                  setFilterBarangId(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
              >
                <option value="">Semua Barang</option>
                {barangList.map((item) => (
                  <option key={item.id} value={item.id}>
                    [{item.kodeSku}] {item.namaBarang}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-type" className="block text-xs font-medium text-[#98989D]">
                Filter Jenis
              </label>
              <select
                id="filter-type"
                value={filterType}
                onChange={(e) => {
                  setFilterType(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
              >
                <option value="">Semua Jenis</option>
                <option value="MASUK">MASUK</option>
                <option value="KELUAR">KELUAR</option>
                <option value="OPNAME">OPNAME</option>
                <option value="PENYESUAIAN">PENYESUAIAN</option>
                <option value="TRANSFER_KELUAR">TRANSFER_KELUAR</option>
                <option value="TRANSFER_MASUK">TRANSFER_MASUK</option>
                <option value="REVALUASI">REVALUASI</option>
                <option value="RETUR_PEMBELIAN">RETUR_PEMBELIAN</option>
                <option value="VOID">VOID</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-start-date" className="block text-xs font-medium text-[#98989D]">
                Dari Tanggal
              </label>
              <input
                id="filter-start-date"
                type="date"
                value={filterStartDate}
                onChange={(e) => {
                  setFilterStartDate(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label htmlFor="filter-end-date" className="block text-xs font-medium text-[#98989D]">
                Sampai Tanggal
              </label>
              <input
                id="filter-end-date"
                type="date"
                value={filterEndDate}
                onChange={(e) => {
                  setFilterEndDate(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label htmlFor="filter-dibuat-oleh" className="block text-xs font-medium text-[#98989D]">
                Dibuat Oleh
              </label>
              <select
                id="filter-dibuat-oleh"
                value={filterDibuatOleh}
                onChange={(e) => {
                  setFilterDibuatOleh(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
              >
                <option value="">Semua Pengguna</option>
                {usersList.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {loading || historyLoading ? (
          <div className="p-6 text-center text-sm text-[#98989D]">Memuat riwayat mutasi...</div>
        ) : history.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#98989D]">
            Belum ada mutasi stok yang sesuai filter.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
                <thead className="bg-[#121212] text-xs font-medium text-[#98989D]">
                  <tr>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Gudang</th>
                    <th className="px-4 py-3">Nomor Dokumen</th>
                    <th className="px-4 py-3">Barang</th>
                    <th className="px-4 py-3">Jenis</th>
                    <th className="px-4 py-3 text-right">Perubahan</th>
                    <th className="px-4 py-3 text-right">Sisa Stok</th>
                    <th className="px-4 py-3 text-right">Biaya Satuan</th>
                    <th className="px-4 py-3 text-right">Delta Nilai</th>
                    <th className="px-4 py-3 text-right">Valuasi Stok</th>
                    <th className="px-4 py-3">Catatan</th>
                    <th className="px-4 py-3">Oleh</th>
                    {canVoid && <th className="px-4 py-3 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2C2C2E] bg-[#1E1E1E]">
                  {history.map((row) => {
                    const dotColor =
                      row.type === "MASUK" || row.type === "TRANSFER_MASUK"
                        ? "bg-[#32D74B]"
                        : row.type === "KELUAR" ||
                            row.type === "TRANSFER_KELUAR" ||
                            row.type === "RETUR_PEMBELIAN"
                          ? "bg-[#FF453A]"
                          : row.type === "OPNAME" || row.type === "PENYESUAIAN"
                            ? "bg-[#FF9F0A]"
                            : row.type === "REVALUASI"
                              ? "bg-[#00E5FF]"
                              : "bg-[#7b7266]";
                    return (
                    <tr key={row.id} className="transition-colors duration-150 hover:bg-[#252525]">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-[#98989D]">
                        <div>{new Date(row.createdAt).toLocaleString("id-ID")}</div>
                        <div className="text-[11px] text-[#98989D]">#{row.id}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="text-xs font-medium text-white">{row.gudangName}</div>
                        <div className="font-mono text-[11px] text-[#98989D]">{row.gudangKode}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                        {row.documentNumber ? (
                          <span className="text-[#00E5FF]">{row.documentNumber}</span>
                        ) : (
                          <span className="inline-flex rounded border border-[#2C2C2E] bg-[#121212] px-2 py-0.5 text-[11px] text-[#98989D]">
                            Legacy v1
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">{row.namaBarang}</div>
                        <div className="font-mono text-xs text-[#98989D]">{row.kodeSku}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-white">
                            <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
                            <span>{row.type}</span>
                          </span>
                          {row.isVoided && (
                            <span className="font-mono text-[11px] text-[#98989D]">
                              (Sudah di-VOID)
                            </span>
                          )}
                          {row.type === "VOID" && row.referenceMutasiId && (
                            <span className="font-mono text-[11px] text-[#98989D]">
                              Ref #{row.referenceMutasiId}
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium tabular-nums ${
                          Number(row.quantityDelta) > 0
                            ? "text-[#32D74B]"
                            : Number(row.quantityDelta) < 0
                              ? "text-[#FF453A]"
                              : "text-white"
                        }`}
                      >
                        {Number(row.quantityDelta) > 0
                          ? `+${row.quantityDelta}`
                          : row.quantityDelta}{" "}
                        {row.satuanName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-[#98989D]">
                        {row.resultingBalance} {row.satuanName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-[#98989D]">
                        {row.unitCost !== null ? formatUnitCostIdr(row.unitCost) : "—"}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums ${
                          row.totalCostDelta === null
                            ? "text-[#98989D]"
                            : Number(row.totalCostDelta) > 0
                              ? "text-[#32D74B]"
                              : Number(row.totalCostDelta) < 0
                                ? "text-[#FF453A]"
                                : "text-white"
                        }`}
                      >
                        {row.totalCostDelta !== null
                          ? `${Number(row.totalCostDelta) > 0 ? "+" : ""}${formatIdrCurrency(row.totalCostDelta)}`
                          : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-[#00E5FF]">
                        {row.resultingTotalValue !== null
                          ? formatIdrCurrency(row.resultingTotalValue)
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#98989D]">
                        {row.note ?? <span className="text-[#98989D]">-</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-[#98989D]">
                        {row.dibuatOlehUsername}
                      </td>
                      {canVoid && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {row.type !== "VOID" && !row.isVoided && !row.documentNumber ? (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(row);
                                setVoidNote("");
                                setVoidError(null);
                              }}
                              className="rounded border border-[#FF453A]/40 bg-[#3A1C1C] px-2.5 py-1 text-xs font-semibold text-[#FF453A] hover:bg-[#4d2424]"
                            >
                              VOID
                            </button>
                          ) : row.documentNumber && row.type !== "VOID" && !row.isVoided ? (
                            <span className="text-[11px] text-[#98989D]">VOID via Dokumen</span>
                          ) : (
                            <span className="text-xs text-[#98989D]">-</span>
                          )}
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2C2C2E] px-5 py-3 text-xs text-[#98989D] sm:px-6">
              <div>
                Halaman <span className="font-semibold text-white">{page}</span> dari{" "}
                <span className="font-semibold text-white">{totalPages}</span> ({total} mutasi)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 font-medium text-white hover:bg-[#121212] disabled:opacity-50"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 font-medium text-white hover:bg-[#121212] disabled:opacity-50"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
