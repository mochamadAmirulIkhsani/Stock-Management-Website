"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  RETUR_PEMBELIAN_REASON_PRESETS,
  RETUR_PEMBELIAN_SOURCE_TYPE_LABEL,
  type ReturPembelianSourceType,
} from "@/lib/retur-pembelian-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
}

interface SupplierOption {
  id: number;
  kodePemasok: string;
  namaPemasok: string;
}

interface LocationOption {
  id: number;
  gudangId: number;
  kodeLokasi: string;
  namaLokasi: string;
}

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
}

interface StockRow {
  gudangId: number;
  barangId: number;
  sisaStok: string;
  biayaRataRata: string;
  lokasiId: number | null;
}

export interface ReturnableInbOption {
  id: number;
  documentNumber: string;
  gudangId: number;
  pemasokId: number | null;
  items: {
    barangMasukItemId: number;
    barangId: number;
    lokasiId: number | null;
    kodeSku: string;
    namaBarang: string;
    satuanName: string;
    receivedQty: string;
    remainingQty: string;
  }[];
}

export interface ReturnablePoOption {
  id: number;
  documentNumber: string;
  gudangId: number;
  pemasokId: number;
  items: {
    pesananPembelianItemId: number;
    barangId: number;
    kodeSku: string;
    namaBarang: string;
    satuanName: string;
    receivedQty: string;
    remainingQty: string;
  }[];
}

interface DraftLine {
  key: string;
  barangId: number | "";
  lokasiId: number | "";
  barangMasukItemId: number | null;
  pesananPembelianItemId: number | null;
  maxQty: string | null;
  quantity: string;
  notes: string;
}

interface ReturFormClientProps {
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
  locations: LocationOption[];
  barangOptions: BarangOption[];
  stockRows: StockRow[];
  returnableInbs: ReturnableInbOption[];
  returnablePos: ReturnablePoOption[];
}

export function ReturFormClient({
  warehouses,
  suppliers,
  locations,
  barangOptions,
  stockRows,
  returnableInbs,
  returnablePos,
}: ReturFormClientProps) {
  const router = useRouter();
  const defaultWarehouseId =
    warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? "";

  const [sourceType, setSourceType] =
    useState<ReturPembelianSourceType>("BARANG_MASUK");
  const [barangMasukId, setBarangMasukId] = useState<number | "">("");
  const [pesananPembelianId, setPesananPembelianId] = useState<number | "">("");
  const [gudangId, setGudangId] = useState<number | "">(defaultWarehouseId);
  const [pemasokId, setPemasokId] = useState<number | "">(
    suppliers[0]?.id ?? ""
  );
  const [returnedAt, setReturnedAt] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState<string>(
    RETUR_PEMBELIAN_REASON_PRESETS[0]
  );
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: "line-1",
      barangId: "",
      lokasiId: "",
      barangMasukItemId: null,
      pesananPembelianItemId: null,
      maxQty: null,
      quantity: "1",
      notes: "",
    },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stockMap = useMemo(() => {
    const map = new Map<string, StockRow>();
    for (const s of stockRows) {
      map.set(`${s.gudangId}:${s.barangId}`, s);
    }
    return map;
  }, [stockRows]);

  const warehouseLocations = useMemo(
    () =>
      gudangId === ""
        ? []
        : locations.filter((l) => l.gudangId === Number(gudangId)),
    [locations, gudangId]
  );

  function handleSourceChange(next: ReturPembelianSourceType) {
    setSourceType(next);
    setBarangMasukId("");
    setPesananPembelianId("");
    setError(null);
    if (next === "LANGSUNG") {
      setLines([
        {
          key: `line-${Date.now()}`,
          barangId: "",
          lokasiId: "",
          barangMasukItemId: null,
          pesananPembelianItemId: null,
          maxQty: null,
          quantity: "1",
          notes: "",
        },
      ]);
    } else {
      setLines([]);
    }
  }

  function handleSelectInb(idStr: string) {
    if (!idStr) {
      setBarangMasukId("");
      setLines([]);
      return;
    }
    const id = Number(idStr);
    setBarangMasukId(id);
    const doc = returnableInbs.find((d) => d.id === id);
    if (!doc) return;
    setGudangId(doc.gudangId);
    if (doc.pemasokId) setPemasokId(doc.pemasokId);
    setLines(
      doc.items.map((item) => ({
        key: `inb-${item.barangMasukItemId}`,
        barangId: item.barangId,
        lokasiId: item.lokasiId ?? "",
        barangMasukItemId: item.barangMasukItemId,
        pesananPembelianItemId: null,
        maxQty: item.remainingQty,
        quantity: item.remainingQty,
        notes: "",
      }))
    );
  }

  function handleSelectPo(idStr: string) {
    if (!idStr) {
      setPesananPembelianId("");
      setLines([]);
      return;
    }
    const id = Number(idStr);
    setPesananPembelianId(id);
    const doc = returnablePos.find((d) => d.id === id);
    if (!doc) return;
    setGudangId(doc.gudangId);
    setPemasokId(doc.pemasokId);
    setLines(
      doc.items.map((item) => ({
        key: `po-${item.pesananPembelianItemId}`,
        barangId: item.barangId,
        lokasiId: "",
        barangMasukItemId: null,
        pesananPembelianItemId: item.pesananPembelianItemId,
        maxQty: item.remainingQty,
        quantity: item.remainingQty,
        notes: "",
      }))
    );
  }

  function addStandaloneLine() {
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length}`,
        barangId: "",
        lokasiId: "",
        barangMasukItemId: null,
        pesananPembelianItemId: null,
        maxQty: null,
        quantity: "1",
        notes: "",
      },
    ]);
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l))
    );
  }

  async function submit(postImmediately: boolean) {
    setError(null);
    if (gudangId === "" || pemasokId === "") {
      setError("Gudang asal dan Pemasok tujuan wajib dipilih.");
      return;
    }
    const activeLines = lines.filter(
      (l) => l.barangId !== "" && Number(l.quantity) > 0
    );
    if (activeLines.length === 0) {
      setError("Minimal satu baris barang dengan jumlah > 0 wajib diisi.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/retur-pembelian", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gudangId: Number(gudangId),
          pemasokId: Number(pemasokId),
          sourceType,
          barangMasukId:
            sourceType === "BARANG_MASUK" && barangMasukId !== ""
              ? Number(barangMasukId)
              : null,
          pesananPembelianId:
            sourceType === "PESANAN_PEMBELIAN" && pesananPembelianId !== ""
              ? Number(pesananPembelianId)
              : null,
          returnedAt: returnedAt ? new Date(returnedAt).toISOString() : null,
          reason: reason.trim(),
          notes: notes.trim() || null,
          postImmediately,
          items: activeLines.map((l) => ({
            barangId: Number(l.barangId),
            lokasiId: l.lokasiId === "" ? null : Number(l.lokasiId),
            barangMasukItemId: l.barangMasukItemId,
            pesananPembelianItemId: l.pesananPembelianItemId,
            quantity: l.quantity.trim(),
            notes: l.notes.trim() || null,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal menyimpan dokumen Retur Pembelian.");
        return;
      }
      router.push(`/pembelian/retur/${json.item.id}`);
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan Retur Pembelian.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Buat Retur Pembelian
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Posting retur mengurangi Sisa Stok di Gudang asal dengan jenis
            mutasi RETUR_PEMBELIAN pada Biaya Rata-Rata Satuan saat ini.
          </p>
        </div>
        <Link
          href="/pembelian/retur"
          className="inline-flex items-center justify-center rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:border-[#3A3A3C] hover:text-white"
        >
          Kembali ke Daftar
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Source mode selector */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 space-y-5">
        <div>
          <label className="block text-xs font-medium uppercase tracking-wider text-[#98989D]">
            Sumber Retur
          </label>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                "BARANG_MASUK",
                "PESANAN_PEMBELIAN",
                "LANGSUNG",
              ] as ReturPembelianSourceType[]
            ).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => handleSourceChange(mode)}
                className={`rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                  sourceType === mode
                    ? "border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]"
                    : "border-[#2C2C2E] bg-[#121212] text-[#98989D] hover:text-white"
                }`}
              >
                {RETUR_PEMBELIAN_SOURCE_TYPE_LABEL[mode]}
              </button>
            ))}
          </div>
        </div>

        {sourceType === "BARANG_MASUK" && (
          <div>
            <label
              htmlFor="select-inb"
              className="block text-xs font-medium text-[#98989D]"
            >
              Pilih Dokumen Barang Masuk (Terposting)
            </label>
            <select
              id="select-inb"
              value={barangMasukId}
              onChange={(e) => handleSelectInb(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">— Pilih Barang Masuk —</option>
              {returnableInbs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.documentNumber} ({d.items.length} baris dapat diretur)
                </option>
              ))}
            </select>
          </div>
        )}

        {sourceType === "PESANAN_PEMBELIAN" && (
          <div>
            <label
              htmlFor="select-po"
              className="block text-xs font-medium text-[#98989D]"
            >
              Pilih Pesanan Pembelian (Sudah Diterima)
            </label>
            <select
              id="select-po"
              value={pesananPembelianId}
              onChange={(e) => handleSelectPo(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">— Pilih Pesanan Pembelian —</option>
              {returnablePos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.documentNumber} ({d.items.length} baris dapat diretur)
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="retur-gudang"
              className="block text-xs font-medium text-[#98989D]"
            >
              Gudang Asal *
            </label>
            <select
              id="retur-gudang"
              value={gudangId}
              disabled={sourceType !== "LANGSUNG"}
              onChange={(e) =>
                setGudangId(e.target.value ? Number(e.target.value) : "")
              }
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white disabled:opacity-60 focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">— Pilih Gudang —</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  [{w.kodeGudang}] {w.namaGudang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="retur-pemasok"
              className="block text-xs font-medium text-[#98989D]"
            >
              Pemasok Tujuan *
            </label>
            <select
              id="retur-pemasok"
              value={pemasokId}
              disabled={
                sourceType === "PESANAN_PEMBELIAN" ||
                (sourceType === "BARANG_MASUK" &&
                  returnableInbs.find((d) => d.id === Number(barangMasukId))
                    ?.pemasokId !== null &&
                  barangMasukId !== "")
              }
              onChange={(e) =>
                setPemasokId(e.target.value ? Number(e.target.value) : "")
              }
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white disabled:opacity-60 focus:border-[#00E5FF] focus:outline-none"
            >
              <option value="">— Pilih Pemasok —</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.kodePemasok}] {s.namaPemasok}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="retur-date"
              className="block text-xs font-medium text-[#98989D]"
            >
              Tanggal Retur
            </label>
            <input
              id="retur-date"
              type="date"
              value={returnedAt}
              onChange={(e) => setReturnedAt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="retur-reason"
              className="block text-xs font-medium text-[#98989D]"
            >
              Alasan Retur *
            </label>
            <input
              id="retur-reason"
              type="text"
              list="retur-reason-presets"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Barang Rusak"
              className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
            <datalist id="retur-reason-presets">
              {RETUR_PEMBELIAN_REASON_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
          </div>
        </div>

        <div>
          <label
            htmlFor="retur-notes"
            className="block text-xs font-medium text-[#98989D]"
          >
            Catatan Dokumen
          </label>
          <textarea
            id="retur-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan tambahan (opsional)"
            className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </div>
      </div>

      {/* Line items */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Daftar Barang</h2>
          {sourceType === "LANGSUNG" && (
            <button
              type="button"
              onClick={addStandaloneLine}
              className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
            >
              + Tambah Baris
            </button>
          )}
        </div>

        {lines.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#2C2C2E] p-6 text-center text-sm text-[#98989D]">
            Pilih dokumen referensi di atas untuk memuat baris barang yang dapat
            diretur.
          </div>
        ) : (
          <div className="space-y-3">
            {lines.map((line) => {
              const stock =
                gudangId !== "" && line.barangId !== ""
                  ? stockMap.get(`${gudangId}:${line.barangId}`)
                  : undefined;
              const barangInfo =
                line.barangId !== ""
                  ? barangOptions.find((b) => b.id === Number(line.barangId))
                  : undefined;
              return (
                <div
                  key={line.key}
                  className="grid grid-cols-1 gap-3 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-[#98989D]">
                      Barang
                    </label>
                    {sourceType === "LANGSUNG" ? (
                      <select
                        value={line.barangId}
                        onChange={(e) => {
                          const nextBId = e.target.value
                            ? Number(e.target.value)
                            : "";
                          const defLok =
                            gudangId !== "" && nextBId !== ""
                              ? (stockMap.get(`${gudangId}:${nextBId}`)
                                  ?.lokasiId ?? "")
                              : "";
                          updateLine(line.key, {
                            barangId: nextBId,
                            lokasiId: defLok,
                          });
                        }}
                        className="mt-1 w-full rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
                      >
                        <option value="">— Pilih Barang —</option>
                        {barangOptions.map((b) => (
                          <option key={b.id} value={b.id}>
                            [{b.kodeSku}] {b.namaBarang} ({b.satuanName})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="mt-1 rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white">
                        {barangInfo
                          ? `[${barangInfo.kodeSku}] ${barangInfo.namaBarang}`
                          : `Barang #${line.barangId}`}
                      </div>
                    )}
                    {stock && (
                      <p className="mt-1 font-mono text-[11px] text-[#98989D]">
                        Stok Gudang: {stock.sisaStok} · MWA: Rp{" "}
                        {Number(stock.biayaRataRata).toLocaleString("id-ID")}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-[#98989D]">
                      Lokasi (Opsional)
                    </label>
                    <select
                      value={line.lokasiId}
                      onChange={(e) =>
                        updateLine(line.key, {
                          lokasiId: e.target.value
                            ? Number(e.target.value)
                            : "",
                        })
                      }
                      className="mt-1 w-full rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
                    >
                      <option value="">— Tanpa Lokasi —</option>
                      {warehouseLocations.map((lok) => (
                        <option key={lok.id} value={lok.id}>
                          [{lok.kodeLokasi}] {lok.namaLokasi}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#98989D]">
                      Jumlah Retur{" "}
                      {line.maxQty ? `(Maks ${line.maxQty})` : ""}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={line.maxQty ?? undefined}
                      value={line.quantity}
                      onChange={(e) =>
                        updateLine(line.key, { quantity: e.target.value })
                      }
                      className="mt-1 w-full rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 font-mono text-sm text-white"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-[#98989D]">
                      Catatan Baris
                    </label>
                    <input
                      type="text"
                      value={line.notes}
                      onChange={(e) =>
                        updateLine(line.key, { notes: e.target.value })
                      }
                      placeholder="Opsional"
                      className="mt-1 w-full rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
                    />
                  </div>

                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeLine(line.key)}
                      className="rounded border border-[#FF453A]/40 px-2.5 py-2 text-xs text-[#FF453A] hover:bg-[#FF453A]/10"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void submit(false)}
          className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#252525] disabled:opacity-50"
        >
          {submitting ? "Menyimpan..." : "Simpan sebagai Draft"}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void submit(true)}
          className="rounded-lg bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
        >
          {submitting ? "Memposting..." : "Simpan & Posting Retur"}
        </button>
      </div>
    </div>
  );
}
