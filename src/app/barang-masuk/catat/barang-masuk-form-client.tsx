"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import {
  formatCentsBigIntToDecimal,
  formatIdrCurrency,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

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
  barcode: string | null;
  namaBarang: string;
  satuanName: string;
  hargaBeliDefault: string | null;
}

interface StockDefaultRow {
  gudangId: number;
  barangId: number;
  lokasiId: number | null;
  sisaStok: string;
}

interface ReceivablePoItemOption {
  poItemId: number;
  barangId: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantityOrdered: string;
  quantityReceived: string;
  quantityRemaining: string;
  netUnitPrice: string;
}

interface ReceivablePoOption {
  id: number;
  documentNumber: string;
  gudangId: number;
  gudangKode: string;
  gudangNama: string;
  pemasokId: number;
  pemasokKode: string;
  pemasokNama: string;
  status: string;
  items: ReceivablePoItemOption[];
}

interface LineDraft {
  key: string;
  barangId: string;
  lokasiId: string;
  pesananPembelianItemId: number | null;
  poOrdered?: string;
  poReceived?: string;
  poRemaining?: string;
  quantity: string;
  hargaBeliSatuan: string;
  notes: string;
}

interface Props {
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
  locations: LocationOption[];
  barangOptions: BarangOption[];
  stockDefaults: StockDefaultRow[];
  receivablePos?: ReceivablePoOption[];
  initialPoId?: number | null;
}

function toLocalDateTimeInput(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function safeLineSubtotal(qtyStr: string, priceStr: string): string {
  if (!/^\d+(\.\d{1,2})?$/.test(qtyStr.trim())) return "0.00";
  if (!/^\d+(\.\d{1,4})?$/.test(priceStr.trim())) return "0.00";
  try {
    const qtyCents = parseDecimalToCentsBigInt(qtyStr);
    const priceMicro = parseUnitCostToMicro(priceStr);
    return formatCentsBigIntToDecimal(
      mulQtyAndUnitCostToValueCents(qtyCents, priceMicro)
    );
  } catch {
    return "0.00";
  }
}

export function BarangMasukFormClient({
  warehouses,
  suppliers,
  locations,
  barangOptions,
  stockDefaults,
  receivablePos = [],
  initialPoId = null,
}: Props) {
  const router = useRouter();
  const defaultWarehouse =
    warehouses.find((w) => w.isDefault) ?? warehouses[0] ?? null;

  const matchedInitialPo =
    initialPoId !== null
      ? (receivablePos.find((p) => p.id === initialPoId) ?? null)
      : null;

  const stockDefaultMap = useMemo(() => {
    const map = new Map<string, StockDefaultRow>();
    for (const row of stockDefaults) {
      map.set(`${row.gudangId}:${row.barangId}`, row);
    }
    return map;
  }, [stockDefaults]);

  const buildLinesFromPo = (po: ReceivablePoOption): LineDraft[] =>
    po.items.map((item, idx) => {
      const stockRec = stockDefaults.find(
        (r) => r.gudangId === po.gudangId && r.barangId === item.barangId
      );
      return {
        key: `po-${po.id}-item-${item.poItemId}-${idx}`,
        barangId: String(item.barangId),
        lokasiId:
          stockRec && stockRec.lokasiId !== null
            ? String(stockRec.lokasiId)
            : "",
        pesananPembelianItemId: item.poItemId,
        poOrdered: item.quantityOrdered,
        poReceived: item.quantityReceived,
        poRemaining: item.quantityRemaining,
        quantity: item.quantityRemaining,
        hargaBeliSatuan: item.netUnitPrice,
        notes: "",
      };
    });

  const [sourceType, setSourceType] = useState<
    "LANGSUNG" | "PESANAN_PEMBELIAN"
  >(matchedInitialPo ? "PESANAN_PEMBELIAN" : "LANGSUNG");
  const [selectedPoId, setSelectedPoId] = useState<string>(
    matchedInitialPo ? String(matchedInitialPo.id) : ""
  );

  const [gudangId, setGudangId] = useState<string>(
    matchedInitialPo
      ? String(matchedInitialPo.gudangId)
      : defaultWarehouse
        ? String(defaultWarehouse.id)
        : ""
  );
  const [pemasokId, setPemasokId] = useState<string>(
    matchedInitialPo ? String(matchedInitialPo.pemasokId) : ""
  );
  const [receivedAt, setReceivedAt] = useState<string>(() =>
    toLocalDateTimeInput()
  );
  const [externalRef, setExternalRef] = useState<string>("");
  const [notes, setNotes] = useState<string>("");

  const [scanInput, setScanInput] = useState<string>("");
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const [lines, setLines] = useState<LineDraft[]>(() =>
    matchedInitialPo
      ? buildLinesFromPo(matchedInitialPo)
      : [
          {
            key: "line-1",
            barangId: "",
            lokasiId: "",
            pesananPembelianItemId: null,
            quantity: "1",
            hargaBeliSatuan: "0",
            notes: "",
          },
        ]
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPo = useMemo(
    () =>
      selectedPoId
        ? (receivablePos.find((p) => String(p.id) === selectedPoId) ?? null)
        : null,
    [receivablePos, selectedPoId]
  );

  const isPoMode = sourceType === "PESANAN_PEMBELIAN";

  const warehouseLocations = useMemo(() => {
    const gId = Number(gudangId);
    return locations.filter((l) => l.gudangId === gId);
  }, [locations, gudangId]);

  const barangById = useMemo(
    () => new Map(barangOptions.map((b) => [b.id, b])),
    [barangOptions]
  );

  const resolvePrefillForBarang = (bId: number, targetGudangId: number) => {
    const b = barangById.get(bId);
    const defaultPrice =
      b && b.hargaBeliDefault !== null ? b.hargaBeliDefault : "0";
    const stockRec = stockDefaultMap.get(`${targetGudangId}:${bId}`);
    const defaultLokasi =
      stockRec && stockRec.lokasiId !== null ? String(stockRec.lokasiId) : "";
    return { defaultPrice, defaultLokasi };
  };

  const handleSourceTypeChange = (
    nextSource: "LANGSUNG" | "PESANAN_PEMBELIAN"
  ) => {
    setError(null);
    setSourceType(nextSource);
    if (nextSource === "LANGSUNG") {
      setSelectedPoId("");
      setLines([
        {
          key: `line-${Date.now()}`,
          barangId: "",
          lokasiId: "",
          pesananPembelianItemId: null,
          quantity: "1",
          hargaBeliSatuan: "0",
          notes: "",
        },
      ]);
    } else {
      const firstPo = receivablePos[0] ?? null;
      if (firstPo) {
        setSelectedPoId(String(firstPo.id));
        setGudangId(String(firstPo.gudangId));
        setPemasokId(String(firstPo.pemasokId));
        setLines(buildLinesFromPo(firstPo));
      } else {
        setSelectedPoId("");
        setLines([]);
      }
    }
  };

  const handleSelectPo = (nextPoId: string) => {
    setError(null);
    setSelectedPoId(nextPoId);
    const po = receivablePos.find((p) => String(p.id) === nextPoId) ?? null;
    if (!po) {
      setLines([]);
      return;
    }
    setGudangId(String(po.gudangId));
    setPemasokId(String(po.pemasokId));
    setLines(buildLinesFromPo(po));
  };

  const handleWarehouseChange = (nextGudangId: string) => {
    setGudangId(nextGudangId);
    const gIdNum = Number(nextGudangId);
    setLines((prev) =>
      prev.map((line) => {
        if (!line.barangId) return { ...line, lokasiId: "" };
        const { defaultLokasi } = resolvePrefillForBarang(
          Number(line.barangId),
          gIdNum
        );
        return { ...line, lokasiId: defaultLokasi };
      })
    );
  };

  const handleLineBarangChange = (key: string, nextBarangId: string) => {
    const gIdNum = Number(gudangId);
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        if (!nextBarangId) {
          return {
            ...line,
            barangId: "",
            lokasiId: "",
            hargaBeliSatuan: "0",
          };
        }
        const { defaultPrice, defaultLokasi } = resolvePrefillForBarang(
          Number(nextBarangId),
          gIdNum
        );
        return {
          ...line,
          barangId: nextBarangId,
          lokasiId: defaultLokasi,
          hargaBeliSatuan: defaultPrice,
        };
      })
    );
  };

  const handleScanSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = scanInput.trim().toLowerCase();
    if (!query) return;

    const matched = barangOptions.find(
      (b) =>
        b.kodeSku.toLowerCase() === query ||
        (b.barcode && b.barcode.toLowerCase() === query)
    );

    if (!matched) {
      setScanFeedback(
        `Barang dengan Kode SKU atau Barcode "${scanInput.trim()}" tidak ditemukan.`
      );
      return;
    }

    const gIdNum = Number(gudangId);
    const { defaultPrice, defaultLokasi } = resolvePrefillForBarang(
      matched.id,
      gIdNum
    );

    setLines((prev) => {
      const existingIdx = prev.findIndex(
        (l) => Number(l.barangId) === matched.id
      );
      if (existingIdx >= 0) {
        return prev.map((l, idx) => {
          if (idx !== existingIdx) return l;
          const currentNum = Number(l.quantity) || 0;
          return { ...l, quantity: String(currentNum + 1) };
        });
      }

      // Reuse first empty placeholder line if present
      if (prev.length === 1 && prev[0]!.barangId === "") {
        return [
          {
            ...prev[0]!,
            barangId: String(matched.id),
            lokasiId: defaultLokasi,
            quantity: "1",
            hargaBeliSatuan: defaultPrice,
          },
        ];
      }

      return [
        ...prev,
        {
          key: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          barangId: String(matched.id),
          lokasiId: defaultLokasi,
          pesananPembelianItemId: null,
          quantity: "1",
          hargaBeliSatuan: defaultPrice,
          notes: "",
        },
      ];
    });

    setScanFeedback(
      `Ditambahkan: [${matched.kodeSku}] ${matched.namaBarang}`
    );
    setScanInput("");
    scanRef.current?.focus();
  };

  const addEmptyLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        barangId: "",
        lokasiId: "",
        pesananPembelianItemId: null,
        quantity: "1",
        hargaBeliSatuan: "0",
        notes: "",
      },
    ]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const summary = useMemo(() => {
    let totalQtyCents = 0n;
    let totalValueCents = 0n;
    let validLines = 0;

    for (const l of lines) {
      if (!l.barangId) continue;
      validLines++;
      if (/^\d+(\.\d{1,2})?$/.test(l.quantity.trim())) {
        const q = parseDecimalToCentsBigInt(l.quantity);
        totalQtyCents += q;
        if (/^\d+(\.\d{1,4})?$/.test(l.hargaBeliSatuan.trim())) {
          const p = parseUnitCostToMicro(l.hargaBeliSatuan);
          totalValueCents += mulQtyAndUnitCostToValueCents(q, p);
        }
      }
    }

    return {
      validLines,
      totalQty: formatCentsBigIntToDecimal(totalQtyCents),
      totalValue: formatCentsBigIntToDecimal(totalValueCents),
    };
  }, [lines]);

  const handleSubmit = async (postImmediately: boolean) => {
    setError(null);
    if (!gudangId) {
      setError("Gudang tujuan wajib dipilih.");
      return;
    }

    if (isPoMode && !selectedPoId) {
      setError("Pesanan Pembelian wajib dipilih.");
      return;
    }

    const validItems = lines.filter((l) => l.barangId !== "");
    if (validItems.length === 0) {
      setError("Minimal satu baris barang wajib dipilih.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        gudangId: Number(gudangId),
        sourceType,
        pesananPembelianId: isPoMode ? Number(selectedPoId) : null,
        pemasokId: pemasokId ? Number(pemasokId) : null,
        receivedAt: receivedAt ? new Date(receivedAt).toISOString() : null,
        externalRef: externalRef.trim() || null,
        notes: notes.trim() || null,
        postImmediately,
        items: validItems.map((l) => ({
          barangId: Number(l.barangId),
          lokasiId: l.lokasiId ? Number(l.lokasiId) : null,
          pesananPembelianItemId: isPoMode ? l.pesananPembelianItemId : null,
          quantity: l.quantity.trim(),
          hargaBeliSatuan: l.hargaBeliSatuan.trim(),
          notes: l.notes.trim() || null,
        })),
      };

      const res = await fetch("/api/barang-masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan dokumen Barang Masuk.");
        return;
      }

      router.push(`/barang-masuk/${data.item.id}`);
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan Barang Masuk.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Catat Barang Masuk
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Buat dokumen penerimaan barang multi-baris (Penerimaan Langsung atau
            Dari Pesanan Pembelian) untuk memperbarui Sisa Stok dan Biaya
            Rata-Rata Satuan.
          </p>
        </div>
        <Link
          href="/barang-masuk"
          className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2 text-sm text-[#E5E5EA] hover:border-[#00E5FF]/50 hover:text-white"
        >
          Kembali ke Daftar
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Header Fields */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[#98989D]">
          Informasi Dokumen
        </h2>

        {/* Source Type Toggle */}
        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#E5E5EA]">
              Sumber Penerimaan <span className="text-[#FF453A]">*</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleSourceTypeChange("LANGSUNG")}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  !isPoMode
                    ? "border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]"
                    : "border-[#2C2C2E] bg-[#121212] text-[#98989D] hover:text-white"
                }`}
              >
                Penerimaan Langsung
              </button>
              <button
                type="button"
                onClick={() => handleSourceTypeChange("PESANAN_PEMBELIAN")}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  isPoMode
                    ? "border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]"
                    : "border-[#2C2C2E] bg-[#121212] text-[#98989D] hover:text-white"
                }`}
              >
                Dari Pesanan Pembelian
              </button>
            </div>
          </div>

          {isPoMode && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-medium text-[#E5E5EA]">
                  Pilih Pesanan Pembelian (PO){" "}
                  <span className="text-[#FF453A]">*</span>
                </label>
                {selectedPo && (
                  <Link
                    href={`/pembelian/pesanan/${selectedPo.id}`}
                    className="font-mono text-xs text-[#00E5FF] hover:underline"
                  >
                    Lihat {selectedPo.documentNumber} →
                  </Link>
                )}
              </div>
              <select
                value={selectedPoId}
                onChange={(e) => handleSelectPo(e.target.value)}
                className="w-full rounded-lg border border-[#00E5FF]/50 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              >
                <option value="">
                  {receivablePos.length === 0
                    ? "Tidak ada PO yang siap diterima"
                    : "Pilih PO (Diterbitkan / Diterima Sebagian)..."}
                </option>
                {receivablePos.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.documentNumber} — {po.pemasokNama} ({po.gudangKode})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#E5E5EA]">
              Gudang Tujuan <span className="text-[#FF453A]">*</span>
            </label>
            <select
              value={gudangId}
              disabled={isPoMode}
              onChange={(e) => handleWarehouseChange(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            >
              <option value="">Pilih Gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.kodeGudang} — {w.namaGudang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#E5E5EA]">
              Pemasok {isPoMode ? "(Dari PO)" : "(Opsional)"}
            </label>
            <select
              value={pemasokId}
              disabled={isPoMode}
              onChange={(e) => setPemasokId(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            >
              <option value="">Tanpa Pemasok</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.kodePemasok} — {s.namaPemasok}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#E5E5EA]">
              Tanggal Penerimaan
            </label>
            <input
              type="datetime-local"
              value={receivedAt}
              onChange={(e) => setReceivedAt(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#E5E5EA]">
              Referensi Eksternal (Surat Jalan / Faktur)
            </label>
            <input
              type="text"
              value={externalRef}
              onChange={(e) => setExternalRef(e.target.value)}
              placeholder="Contoh: SJ-2026-001"
              maxLength={120}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[#E5E5EA]">
              Catatan Dokumen
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan tambahan penerimaan..."
              maxLength={500}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Scanner Input (Direct receiving only) */}
      {!isPoMode && (
        <form
          onSubmit={handleScanSubmit}
          className="rounded-xl border border-[#00E5FF]/30 bg-[#1E1E1E] p-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-medium text-[#00E5FF]">
                Pindai Barcode atau Kode SKU (Tekan Enter untuk menambah / tambah
                jumlah)
              </label>
              <input
                ref={scanRef}
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Pindai barcode atau ketik Kode SKU..."
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="mt-5 rounded-lg bg-[#252525] px-4 py-2 text-sm font-medium text-[#00E5FF] border border-[#00E5FF]/40 hover:bg-[#00E5FF]/10"
            >
              Tambah via Pindai
            </button>
          </div>
          {scanFeedback && (
            <p className="mt-2 text-xs text-[#E5E5EA]">{scanFeedback}</p>
          )}
        </form>
      )}

      {/* Multi-line Items */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#98989D]">
              Daftar Barang Diterima
            </h2>
            {isPoMode && selectedPo && (
              <p className="mt-0.5 text-xs text-[#98989D]">
                Harga beli satuan menggunakan Harga Netto PO (setelah diskon
                baris, tanpa PPN) untuk valuasi MWA.
              </p>
            )}
          </div>
          {!isPoMode ? (
            <button
              type="button"
              onClick={addEmptyLine}
              className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:border-[#00E5FF]/50"
            >
              + Tambah Baris
            </button>
          ) : (
            selectedPo && (
              <button
                type="button"
                onClick={() => setLines(buildLinesFromPo(selectedPo))}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:border-[#00E5FF]/50"
              >
                Muat Ulang Sisa Baris PO
              </button>
            )
          )}
        </div>

        <div className="space-y-3">
          {lines.map((line, index) => {
            const selectedBarang = line.barangId
              ? barangById.get(Number(line.barangId))
              : null;
            const subtotal = safeLineSubtotal(
              line.quantity,
              line.hargaBeliSatuan
            );

            return (
              <div
                key={line.key}
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] p-3"
              >
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  <div className="lg:col-span-4">
                    <label className="mb-1 block text-xs text-[#98989D]">
                      Baris #{index + 1} — Barang{" "}
                      <span className="text-[#FF453A]">*</span>
                    </label>
                    <select
                      value={line.barangId}
                      disabled={isPoMode}
                      onChange={(e) =>
                        handleLineBarangChange(line.key, e.target.value)
                      }
                      className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-70"
                    >
                      <option value="">Pilih Barang...</option>
                      {barangOptions.map((b) => (
                        <option key={b.id} value={b.id}>
                          [{b.kodeSku}] {b.namaBarang} ({b.satuanName})
                        </option>
                      ))}
                    </select>
                    {isPoMode && line.poRemaining && (
                      <div className="mt-1 text-[11px] text-[#98989D]">
                        PO Dipesan: {line.poOrdered} · Diterima:{" "}
                        {line.poReceived} ·{" "}
                        <span className="text-[#FFB300]">
                          Sisa: {line.poRemaining}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-xs text-[#98989D]">
                      Lokasi Gudang
                    </label>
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
                      className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                    >
                      <option value="">Tanpa Lokasi</option>
                      {warehouseLocations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.kodeLokasi} — {loc.namaLokasi}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-xs text-[#98989D]">
                      Jumlah {selectedBarang ? `(${selectedBarang.satuanName})` : ""}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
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
                      className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-xs text-[#98989D]">
                      {isPoMode
                        ? "Harga Netto PO (IDR)"
                        : "Harga Beli Satuan (IDR)"}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      readOnly={isPoMode}
                      value={line.hargaBeliSatuan}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) =>
                            l.key === line.key
                              ? { ...l, hargaBeliSatuan: e.target.value }
                              : l
                          )
                        )
                      }
                      className={`w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none ${isPoMode ? "opacity-70" : ""}`}
                    />
                  </div>

                  <div className="flex flex-col justify-between lg:col-span-2">
                    <label className="mb-1 block text-xs text-[#98989D]">
                      Subtotal
                    </label>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span className="font-mono text-sm font-medium text-[#00E5FF]">
                        {formatIdrCurrency(subtotal)}
                      </span>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeLine(line.key)}
                          className="text-xs text-[#FF453A] hover:underline"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-2">
                  <input
                    type="text"
                    value={line.notes}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, notes: e.target.value } : l
                        )
                      )
                    }
                    placeholder="Catatan baris (opsional)..."
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-1.5 text-xs text-[#E5E5EA] placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Summary & Actions */}
        <div className="mt-6 flex flex-col gap-4 border-t border-[#2C2C2E] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-6 text-sm">
            <div>
              <span className="text-[#98989D]">Baris Valid: </span>
              <strong className="text-white">{summary.validLines}</strong>
            </div>
            <div>
              <span className="text-[#98989D]">Total Jumlah: </span>
              <strong className="font-mono text-white">
                {summary.totalQty}
              </strong>
            </div>
            <div>
              <span className="text-[#98989D]">Total Nilai: </span>
              <strong className="font-mono text-[#00E5FF]">
                {formatIdrCurrency(summary.totalValue)}
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit(false)}
              className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm font-medium text-white transition hover:border-[#00E5FF]/50 disabled:opacity-50"
            >
              {submitting ? "Menyimpan..." : "Simpan sebagai Draft"}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit(true)}
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {submitting ? "Memproses..." : "Simpan & Langsung Posting"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
