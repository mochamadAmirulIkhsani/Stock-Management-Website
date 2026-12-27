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

interface UserOption {
  id: number;
  username: string;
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
  referenceMutasiId: number | null;
  isVoided: boolean;
  dibuatOleh: number;
  dibuatOlehUsername: string;
  createdAt: string;
}

interface MutasiClientProps {
  initialType: "MASUK" | "KELUAR" | "OPNAME";
  initialBarangId: string;
  userRole: "ADMIN" | "STAF";
  usersList: UserOption[];
}

export function MutasiClient({
  initialType,
  initialBarangId,
  userRole,
  usersList,
}: MutasiClientProps) {
  const isAdmin = userRole === "ADMIN";
  const [type, setType] = useState<"MASUK" | "KELUAR" | "OPNAME">(initialType);
  const [barangList, setBarangList] = useState<BarangOption[]>([]);
  const [barangId, setBarangId] = useState<string>(initialBarangId);
  const [skuInput, setSkuInput] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");

  // History filters & pagination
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
  }, [page, filterBarangId, filterType, filterStartDate, filterEndDate, filterDibuatOleh]);

  useEffect(() => {
    void loadBarang();
  }, [loadBarang]);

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
      const endpoint =
        type === "OPNAME" ? "/api/mutasi-stok/opname" : "/api/mutasi-stok";
      const payload =
        type === "OPNAME"
          ? {
              barangId: parsedBarangId,
              actualQuantity: quantity.trim(),
              note: note.trim(),
            }
          : {
              barangId: parsedBarangId,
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
        <h1 className="text-xl font-semibold text-slate-900">Mutasi Stok</h1>
        <p className="mt-1 text-sm text-slate-600">
          Catat setiap pergerakan barang masuk, barang keluar, stok opname, dan pantau riwayat mutasi.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div
          className={`grid gap-3 ${isAdmin ? "grid-cols-3" : "grid-cols-2"}`}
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
          {isAdmin && (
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
                  ? "bg-amber-600 text-white shadow-sm"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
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
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-slate-500 focus:outline-none"
            />
            {selectedBarang && (
              <p className="mt-1 text-xs text-slate-500">
                Sisa stok saat ini:{" "}
                <span className="font-medium text-slate-700">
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
            <label htmlFor="mutasi-catatan" className="block text-sm font-medium text-slate-700">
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
                  ? "Contoh: Restok dari supplier"
                  : type === "KELUAR"
                    ? "Contoh: Pengiriman pesanan pelanggan"
                    : "Contoh: Hasil hitung fisik gudang bulanan"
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
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 shadow-sm sm:p-6"
        >
          <h2 className="text-base font-semibold text-slate-900">
            VOID Mutasi #{voidTarget.id} — {voidTarget.namaBarang}
          </h2>
          <p className="mt-1 text-sm text-slate-700">
            Jenis: <span className="font-semibold">{voidTarget.type}</span> · Perubahan:{" "}
            <span className="font-mono font-semibold">
              {voidTarget.quantityDelta} {voidTarget.satuanName}
            </span>
          </p>
          <form onSubmit={handleVoidSubmit} className="mt-4 space-y-3">
            {voidError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800"
              >
                {voidError}
              </div>
            )}
            <div>
              <label htmlFor="void-catatan" className="block text-sm font-medium text-slate-700">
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
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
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
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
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

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              Riwayat Mutasi Stok
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin &&
                (["xlsx", "csv", "pdf"] as const).map((fmt) => {
                  const params = new URLSearchParams({ format: fmt });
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
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Ekspor {fmt.toUpperCase()}
                    </a>
                  );
                })}
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset Filter
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="filter-barang" className="block text-xs font-medium text-slate-600">
                Filter Barang
              </label>
              <select
                id="filter-barang"
                value={filterBarangId}
                onChange={(e) => {
                  setFilterBarangId(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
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
              <label htmlFor="filter-type" className="block text-xs font-medium text-slate-600">
                Filter Jenis
              </label>
              <select
                id="filter-type"
                value={filterType}
                onChange={(e) => {
                  setFilterType(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
              >
                <option value="">Semua Jenis</option>
                <option value="MASUK">MASUK</option>
                <option value="KELUAR">KELUAR</option>
                <option value="OPNAME">OPNAME</option>
                <option value="VOID">VOID</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-start-date" className="block text-xs font-medium text-slate-600">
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="filter-end-date" className="block text-xs font-medium text-slate-600">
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="filter-dibuat-oleh" className="block text-xs font-medium text-slate-600">
                Dibuat Oleh
              </label>
              <select
                id="filter-dibuat-oleh"
                value={filterDibuatOleh}
                onChange={(e) => {
                  setFilterDibuatOleh(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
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
          <div className="p-6 text-center text-sm text-slate-500">Memuat riwayat mutasi...</div>
        ) : history.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            Belum ada mutasi stok yang sesuai filter.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#1f1b16]/10 text-left text-sm">
                <thead className="bg-[#f2eee6]/70 text-xs font-medium text-[#5e554a]">
                  <tr>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Barang</th>
                    <th className="px-4 py-3">Jenis</th>
                    <th className="px-4 py-3 text-right">Perubahan</th>
                    <th className="px-4 py-3 text-right">Sisa Stok</th>
                    <th className="px-4 py-3">Catatan</th>
                    <th className="px-4 py-3">Oleh</th>
                    {isAdmin && <th className="px-4 py-3 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1f1b16]/8 bg-[#fdfbf7]">
                  {history.map((row) => {
                    const dotColor =
                      row.type === "MASUK"
                        ? "bg-[#16a34a]"
                        : row.type === "KELUAR"
                          ? "bg-[#dc2626]"
                          : row.type === "OPNAME"
                            ? "bg-[#d97706]"
                            : "bg-[#7b7266]";
                    return (
                    <tr key={row.id} className="transition-colors duration-150 hover:bg-[#efe9df]/45">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-[#5e554a]">
                        <div>{new Date(row.createdAt).toLocaleString("id-ID")}</div>
                        <div className="text-[11px] text-[#7b7266]">#{row.id}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1f1b16]">{row.namaBarang}</div>
                        <div className="font-mono text-xs text-[#7b7266]">{row.kodeSku}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#1f1b16]">
                            <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
                            <span>{row.type}</span>
                          </span>
                          {row.isVoided && (
                            <span className="font-mono text-[11px] text-[#7b7266]">
                              (Sudah di-VOID)
                            </span>
                          )}
                          {row.type === "VOID" && row.referenceMutasiId && (
                            <span className="font-mono text-[11px] text-[#7b7266]">
                              Ref #{row.referenceMutasiId}
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium tabular-nums ${
                          Number(row.quantityDelta) > 0
                            ? "text-[#166534]"
                            : Number(row.quantityDelta) < 0
                              ? "text-[#b91c1c]"
                              : "text-[#1f1b16]"
                        }`}
                      >
                        {Number(row.quantityDelta) > 0
                          ? `+${row.quantityDelta}`
                          : row.quantityDelta}{" "}
                        {row.satuanName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-[#5e554a]">
                        {row.resultingBalance} {row.satuanName}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5e554a]">
                        {row.note ?? <span className="text-[#7b7266]">-</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-[#5e554a]">
                        {row.dibuatOlehUsername}
                      </td>
                      {isAdmin && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {row.type !== "VOID" && !row.isVoided ? (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(row);
                                setVoidNote("");
                                setVoidError(null);
                              }}
                              className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              VOID
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">-</span>
                          )}
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-xs text-slate-600 sm:px-6">
              <div>
                Halaman <span className="font-semibold text-slate-900">{page}</span> dari{" "}
                <span className="font-semibold text-slate-900">{totalPages}</span> ({total} mutasi)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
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
