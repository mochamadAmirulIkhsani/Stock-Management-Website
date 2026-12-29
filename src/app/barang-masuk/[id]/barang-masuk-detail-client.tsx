"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  BARANG_MASUK_SOURCE_TYPE_LABEL,
  BARANG_MASUK_STATUS_META,
  type BarangMasukDetail,
} from "@/lib/barang-masuk-constants";
import {
  formatIdrCurrency,
  formatUnitCostIdr,
} from "@/lib/valuasi-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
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
  hargaBeliDefault: string | null;
}

interface StockDefaultRow {
  gudangId: number;
  barangId: number;
  lokasiId: number | null;
}

interface EditLine {
  key: string;
  barangId: string;
  lokasiId: string;
  pesananPembelianItemId: number | null;
  quantity: string;
  hargaBeliSatuan: string;
  notes: string;
}

interface Props {
  initialDetail: BarangMasukDetail;
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
  locations: LocationOption[];
  barangOptions: BarangOption[];
  stockDefaults: StockDefaultRow[];
  canEdit: boolean;
  canPost: boolean;
  canCancel: boolean;
  canVoid: boolean;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function BarangMasukDetailClient({
  initialDetail,
  warehouses,
  suppliers,
  locations,
  barangOptions,
  stockDefaults,
  canEdit,
  canPost,
  canCancel,
  canVoid,
}: Props) {
  const [detail, setDetail] = useState<BarangMasukDetail>(initialDetail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Edit mode state (only for DRAFT)
  const [isEditing, setIsEditing] = useState(false);
  const [editGudangId, setEditGudangId] = useState(String(detail.gudangId));
  const [editPemasokId, setEditPemasokId] = useState(
    detail.pemasokId ? String(detail.pemasokId) : ""
  );
  const [editReceivedAt, setEditReceivedAt] = useState(
    toLocalDateTimeInput(detail.receivedAt)
  );
  const [editExternalRef, setEditExternalRef] = useState(
    detail.externalRef ?? ""
  );
  const [editNotes, setEditNotes] = useState(detail.notes ?? "");
  const [editLines, setEditLines] = useState<EditLine[]>(() =>
    detail.items.map((item, idx) => ({
      key: `edit-${item.id}-${idx}`,
      barangId: String(item.barangId),
      lokasiId: item.lokasiId ? String(item.lokasiId) : "",
      pesananPembelianItemId: item.pesananPembelianItemId,
      quantity: item.quantity,
      hargaBeliSatuan: item.hargaBeliSatuan,
      notes: item.notes ?? "",
    }))
  );

  // Cancel modal state
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelNote, setCancelNote] = useState("");

  // VOID modal state
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidNote, setVoidNote] = useState("");

  const statusMeta = BARANG_MASUK_STATUS_META[detail.status];

  const warehouseLocations = useMemo(() => {
    const gId = Number(editGudangId);
    return locations.filter((l) => l.gudangId === gId);
  }, [locations, editGudangId]);

  const barangById = useMemo(
    () => new Map(barangOptions.map((b) => [b.id, b])),
    [barangOptions]
  );

  const stockDefaultMap = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const row of stockDefaults) {
      map.set(`${row.gudangId}:${row.barangId}`, row.lokasiId);
    }
    return map;
  }, [stockDefaults]);

  const openEditMode = () => {
    setError(null);
    setSuccess(null);
    setEditGudangId(String(detail.gudangId));
    setEditPemasokId(detail.pemasokId ? String(detail.pemasokId) : "");
    setEditReceivedAt(toLocalDateTimeInput(detail.receivedAt));
    setEditExternalRef(detail.externalRef ?? "");
    setEditNotes(detail.notes ?? "");
    setEditLines(
      detail.items.map((item, idx) => ({
        key: `edit-${item.id}-${idx}`,
        barangId: String(item.barangId),
        lokasiId: item.lokasiId ? String(item.lokasiId) : "",
        pesananPembelianItemId: item.pesananPembelianItemId,
        quantity: item.quantity,
        hargaBeliSatuan: item.hargaBeliSatuan,
        notes: item.notes ?? "",
      }))
    );
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    setError(null);
    setSuccess(null);
    const validItems = editLines.filter((l) => l.barangId !== "");
    if (validItems.length === 0) {
      setError("Minimal satu baris barang wajib dipilih.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/barang-masuk/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gudangId: Number(editGudangId),
          sourceType: detail.sourceType,
          pesananPembelianId: detail.pesananPembelianId,
          pemasokId: editPemasokId ? Number(editPemasokId) : null,
          receivedAt: editReceivedAt
            ? new Date(editReceivedAt).toISOString()
            : null,
          externalRef: editExternalRef.trim() || null,
          notes: editNotes.trim() || null,
          items: validItems.map((l) => ({
            barangId: Number(l.barangId),
            lokasiId: l.lokasiId ? Number(l.lokasiId) : null,
            pesananPembelianItemId: l.pesananPembelianItemId,
            quantity: l.quantity.trim(),
            hargaBeliSatuan: l.hargaBeliSatuan.trim(),
            notes: l.notes.trim() || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui draf Barang Masuk.");
        return;
      }
      setDetail(data.item);
      setIsEditing(false);
      setSuccess("Perubahan draf Barang Masuk berhasil disimpan.");
    } catch {
      setError("Terjadi kesalahan jaringan saat menyimpan perubahan.");
    } finally {
      setBusy(false);
    }
  };

  const handlePost = async () => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-masuk/${detail.id}/post`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memposting dokumen Barang Masuk.");
        return;
      }
      setDetail(data.item);
      setIsEditing(false);
      setSuccess(
        "Dokumen Barang Masuk berhasil diposting. Sisa Stok dan Biaya Rata-Rata Satuan telah diperbarui."
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat memposting dokumen.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-masuk/${detail.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: cancelNote.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal membatalkan draf Barang Masuk.");
        return;
      }
      setDetail(data.item);
      setShowCancelModal(false);
      setCancelNote("");
      setSuccess("Draf Barang Masuk berhasil dibatalkan.");
    } catch {
      setError("Terjadi kesalahan jaringan saat membatalkan draf.");
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async () => {
    setError(null);
    setSuccess(null);
    if (!voidNote.trim()) {
      setError("Alasan VOID wajib diisi.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/barang-masuk/${detail.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: voidNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal melakukan VOID dokumen Barang Masuk.");
        setShowVoidModal(false);
        return;
      }
      setDetail(data.item);
      setShowVoidModal(false);
      setVoidNote("");
      setSuccess(
        "Dokumen Barang Masuk berhasil di-VOID secara atomik. Mutasi pembalikan telah dicatat."
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat melakukan VOID.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold text-white">
              {detail.documentNumber}
            </h1>
            <span
              className={`inline-flex rounded-full border px-3 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-[#98989D]">
            {BARANG_MASUK_SOURCE_TYPE_LABEL[detail.sourceType]}
            {detail.pesananPembelianId && detail.pesananPembelianNumber && (
              <>
                {" "}
                (
                <Link
                  href={`/pembelian/pesanan/${detail.pesananPembelianId}`}
                  className="font-mono text-[#00E5FF] hover:underline"
                >
                  {detail.pesananPembelianNumber}
                </Link>
                )
              </>
            )}{" "}
            • Dibuat oleh{" "}
            <span className="text-[#E5E5EA]">{detail.createdByUsername}</span>{" "}
            pada {formatDateTime(detail.createdAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/barang-masuk"
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-sm text-[#E5E5EA] hover:border-[#00E5FF]/50 hover:text-white"
          >
            Kembali
          </Link>

          {detail.status === "DRAFT" && !isEditing && (
            <>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={openEditMode}
                  className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-3.5 py-2 text-sm font-medium text-white hover:border-[#00E5FF]/50"
                >
                  Ubah Draft
                </button>
              )}
              {canCancel && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowCancelModal(true)}
                  className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3.5 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20"
                >
                  Batalkan Draft
                </button>
              )}
              {canPost && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePost()}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {busy ? "Memposting..." : "Posting Sekarang"}
                </button>
              )}
            </>
          )}

          {detail.status === "TERPOSTING" && canVoid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowVoidModal(true)}
              className="rounded-lg border border-[#FF453A]/50 bg-[#FF453A]/15 px-4 py-2 text-sm font-semibold text-[#FF453A] hover:bg-[#FF453A]/25"
            >
              VOID Dokumen
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-xl border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]">
          {success}
        </div>
      )}

      {detail.status === "DI_VOID" && (
        <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 p-4 text-sm text-[#FF453A]">
          <div className="font-semibold">Dokumen Telah Di-VOID</div>
          <p className="mt-1 text-xs text-[#E5E5EA]">
            Di-VOID oleh <strong>{detail.voidedByUsername ?? "—"}</strong> pada{" "}
            {formatDateTime(detail.voidedAt)}. Alasan:{" "}
            <span className="italic">{detail.voidNote ?? "—"}</span>
          </p>
        </div>
      )}

      {detail.status === "DIBATALKAN" && (
        <div className="rounded-xl border border-[#98989D]/40 bg-[#252525] p-4 text-sm text-[#E5E5EA]">
          <div className="font-semibold text-[#98989D]">
            Draf Telah Dibatalkan
          </div>
          <p className="mt-1 text-xs text-[#98989D]">
            Dibatalkan oleh <strong>{detail.cancelledByUsername ?? "—"}</strong>{" "}
            pada {formatDateTime(detail.cancelledAt)}
            {detail.cancelNote ? ` • Catatan: ${detail.cancelNote}` : ""}
          </p>
        </div>
      )}

      {/* Edit Mode Form (DRAFT only) */}
      {isEditing && detail.status === "DRAFT" ? (
        <div className="space-y-4 rounded-xl border border-[#00E5FF]/40 bg-[#1E1E1E] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">
              Ubah Draf Barang Masuk
            </h2>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="text-xs text-[#98989D] hover:text-white"
            >
              Batal Ubah
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[#98989D]">
                Gudang Tujuan
              </label>
              <select
                value={editGudangId}
                disabled={detail.sourceType === "PESANAN_PEMBELIAN"}
                onChange={(e) => {
                  const nextG = e.target.value;
                  setEditGudangId(nextG);
                  setEditLines((prev) =>
                    prev.map((l) => {
                      const defLoc = l.barangId
                        ? stockDefaultMap.get(`${nextG}:${l.barangId}`)
                        : null;
                      return { ...l, lokasiId: defLoc ? String(defLoc) : "" };
                    })
                  );
                }}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white disabled:opacity-60"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.kodeGudang} — {w.namaGudang}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#98989D]">
                Pemasok
              </label>
              <select
                value={editPemasokId}
                disabled={detail.sourceType === "PESANAN_PEMBELIAN"}
                onChange={(e) => setEditPemasokId(e.target.value)}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white disabled:opacity-60"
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
              <label className="mb-1 block text-xs text-[#98989D]">
                Tanggal Penerimaan
              </label>
              <input
                type="datetime-local"
                value={editReceivedAt}
                onChange={(e) => setEditReceivedAt(e.target.value)}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#98989D]">
                Referensi Eksternal
              </label>
              <input
                type="text"
                value={editExternalRef}
                onChange={(e) => setEditExternalRef(e.target.value)}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-[#98989D]">
                Catatan
              </label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-[#98989D]">
                Baris Barang
              </span>
              {detail.sourceType !== "PESANAN_PEMBELIAN" && (
                <button
                  type="button"
                  onClick={() =>
                    setEditLines((prev) => [
                      ...prev,
                      {
                        key: `edit-new-${Date.now()}`,
                        barangId: "",
                        lokasiId: "",
                        pesananPembelianItemId: null,
                        quantity: "1",
                        hargaBeliSatuan: "0",
                        notes: "",
                      },
                    ])
                  }
                  className="rounded border border-[#2C2C2E] bg-[#252525] px-2.5 py-1 text-xs text-[#00E5FF]"
                >
                  + Tambah Baris
                </button>
              )}
            </div>

            {editLines.map((line) => (
              <div
                key={line.key}
                className="grid grid-cols-1 gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 lg:grid-cols-12"
              >
                <select
                  value={line.barangId}
                  disabled={detail.sourceType === "PESANAN_PEMBELIAN"}
                  onChange={(e) => {
                    const nextB = e.target.value;
                    const bObj = barangById.get(Number(nextB));
                    const defLoc = stockDefaultMap.get(
                      `${editGudangId}:${nextB}`
                    );
                    setEditLines((prev) =>
                      prev.map((l) =>
                        l.key === line.key
                          ? {
                              ...l,
                              barangId: nextB,
                              lokasiId: defLoc ? String(defLoc) : "",
                              hargaBeliSatuan:
                                bObj?.hargaBeliDefault ?? l.hargaBeliSatuan,
                            }
                          : l
                      )
                    );
                  }}
                  className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2 py-1.5 text-sm text-white disabled:opacity-60 lg:col-span-4"
                >
                  <option value="">Pilih Barang...</option>
                  {barangOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      [{b.kodeSku}] {b.namaBarang}
                    </option>
                  ))}
                </select>

                <select
                  value={line.lokasiId}
                  onChange={(e) =>
                    setEditLines((prev) =>
                      prev.map((l) =>
                        l.key === line.key
                          ? { ...l, lokasiId: e.target.value }
                          : l
                      )
                    )
                  }
                  className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2 py-1.5 text-sm text-white lg:col-span-2"
                >
                  <option value="">Tanpa Lokasi</option>
                  {warehouseLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.kodeLokasi}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={line.quantity}
                  onChange={(e) =>
                    setEditLines((prev) =>
                      prev.map((l) =>
                        l.key === line.key
                          ? { ...l, quantity: e.target.value }
                          : l
                      )
                    )
                  }
                  placeholder="Jumlah"
                  className="rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2 py-1.5 font-mono text-sm text-white lg:col-span-2"
                />

                <input
                  type="text"
                  readOnly={detail.sourceType === "PESANAN_PEMBELIAN"}
                  value={line.hargaBeliSatuan}
                  onChange={(e) =>
                    setEditLines((prev) =>
                      prev.map((l) =>
                        l.key === line.key
                          ? { ...l, hargaBeliSatuan: e.target.value }
                          : l
                      )
                    )
                  }
                  placeholder="Harga Beli"
                  className={`rounded border border-[#2C2C2E] bg-[#1E1E1E] px-2 py-1.5 font-mono text-sm text-white lg:col-span-3 ${detail.sourceType === "PESANAN_PEMBELIAN" ? "opacity-60" : ""}`}
                />

                <div className="flex items-center justify-end lg:col-span-1">
                  {editLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditLines((prev) =>
                          prev.filter((l) => l.key !== line.key)
                        )
                      }
                      className="text-xs text-[#FF453A] hover:underline"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm text-[#E5E5EA]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveEdit()}
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] disabled:opacity-50"
            >
              {busy ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Header Metadata Card */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-xs text-[#98989D]">Gudang Tujuan</div>
              <div className="mt-1 font-medium text-white">
                {detail.gudangNama}
              </div>
              <div className="text-xs text-[#98989D]">{detail.gudangKode}</div>
            </div>
            <div>
              <div className="text-xs text-[#98989D]">Pemasok</div>
              <div className="mt-1 font-medium text-white">
                {detail.pemasokNama ?? "—"}
              </div>
              {detail.pemasokKode && (
                <div className="text-xs text-[#98989D]">
                  {detail.pemasokKode}
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-[#98989D]">Tanggal Penerimaan</div>
              <div className="mt-1 font-medium text-white">
                {formatDateTime(detail.receivedAt)}
              </div>
              {detail.postedAt && (
                <div className="text-xs text-[#32D74B]">
                  Diposting: {formatDateTime(detail.postedAt)} (
                  {detail.postedByUsername})
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-[#98989D]">
                Total Nilai Penerimaan
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-[#00E5FF]">
                {formatIdrCurrency(detail.totalValue)}
              </div>
              <div className="text-xs text-[#98989D]">
                Total Jumlah: {detail.totalQuantity} • {detail.items.length}{" "}
                baris
              </div>
            </div>
            {(detail.pesananPembelianId || detail.externalRef || detail.notes) && (
              <div className="border-t border-[#2C2C2E] pt-3 sm:col-span-2 lg:col-span-4">
                {detail.pesananPembelianId && detail.pesananPembelianNumber && (
                  <div className="mb-1 text-xs text-[#98989D]">
                    Pesanan Pembelian (PO):{" "}
                    <Link
                      href={`/pembelian/pesanan/${detail.pesananPembelianId}`}
                      className="font-mono font-medium text-[#00E5FF] hover:underline"
                    >
                      {detail.pesananPembelianNumber}
                    </Link>
                  </div>
                )}
                {detail.externalRef && (
                  <div className="text-xs text-[#98989D]">
                    Referensi Eksternal:{" "}
                    <span className="font-mono text-white">
                      {detail.externalRef}
                    </span>
                  </div>
                )}
                {detail.notes && (
                  <div className="mt-1 text-xs text-[#98989D]">
                    Catatan:{" "}
                    <span className="text-[#E5E5EA]">{detail.notes}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Line Items Table */}
          <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
            <div className="border-b border-[#2C2C2E] px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#98989D]">
                Daftar Barang ({detail.items.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#2C2C2E] bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
                  <tr>
                    <th className="px-4 py-3">Kode SKU & Barang</th>
                    <th className="px-4 py-3">Lokasi Gudang</th>
                    <th className="px-4 py-3 text-right">Jumlah</th>
                    <th className="px-4 py-3 text-right">Harga Beli Satuan</th>
                    <th className="px-4 py-3 text-right">Subtotal</th>
                    <th className="px-4 py-3">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2C2C2E]">
                  {detail.items.map((line) => (
                    <tr key={line.id}>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs text-[#00E5FF]">
                          {line.kodeSku}
                        </div>
                        <div className="font-medium text-white">
                          {line.namaBarang}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                        {line.lokasiKode
                          ? `${line.lokasiKode} — ${line.lokasiNama}`
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-white">
                        {line.quantity}{" "}
                        <span className="text-xs text-[#98989D]">
                          {line.satuanName}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#E5E5EA]">
                        {formatUnitCostIdr(line.hargaBeliSatuan)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-white">
                        {formatIdrCurrency(line.subtotal)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#98989D]">
                        {line.notes ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Linked Mutasi Stok Ledger */}
      {detail.mutations.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
          <div className="border-b border-[#2C2C2E] px-5 py-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#98989D]">
              Mutasi Stok & Snapshot Valuasi ({detail.mutations.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#2C2C2E] bg-[#252525] text-xs uppercase tracking-wider text-[#98989D]">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Tipe</th>
                  <th className="px-4 py-3">Barang</th>
                  <th className="px-4 py-3 text-right">Perubahan</th>
                  <th className="px-4 py-3 text-right">Sisa Stok</th>
                  <th className="px-4 py-3 text-right">
                    Biaya Rata-Rata Baru
                  </th>
                  <th className="px-4 py-3 text-right">Nilai Persediaan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E]">
                {detail.mutations.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      {formatDateTime(m.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${
                          m.type === "VOID"
                            ? "border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]"
                            : "border-[#32D74B]/40 bg-[#32D74B]/10 text-[#32D74B]"
                        }`}
                      >
                        {m.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-white">
                      <span className="font-mono text-xs text-[#00E5FF]">
                        {m.kodeSku}
                      </span>{" "}
                      {m.namaBarang}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white">
                      {m.quantityDelta}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#E5E5EA]">
                      {m.resultingBalance}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#E5E5EA]">
                      {formatUnitCostIdr(m.resultingUnitCost)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#00E5FF]">
                      {formatIdrCurrency(m.resultingTotalValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cancel Draft Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
            <h3 className="text-lg font-semibold text-white">
              Batalkan Draf Barang Masuk
            </h3>
            <p className="mt-1 text-sm text-[#98989D]">
              Nomor Dokumen{" "}
              <strong className="font-mono text-white">
                {detail.documentNumber}
              </strong>{" "}
              akan berstatus Dibatalkan dan tidak akan dipakai ulang.
            </p>
            <textarea
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
              rows={3}
              placeholder="Catatan pembatalan (opsional)..."
              className="mt-4 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm text-[#E5E5EA]"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancel()}
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Memproses..." : "Ya, Batalkan Draf"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VOID Modal */}
      {showVoidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#FF453A]/40 bg-[#1E1E1E] p-6">
            <h3 className="text-lg font-semibold text-[#FF453A]">
              VOID Dokumen Barang Masuk
            </h3>
            <p className="mt-1 text-sm text-[#98989D]">
              Seluruh baris mutasi pada{" "}
              <strong className="font-mono text-white">
                {detail.documentNumber}
              </strong>{" "}
              akan dibalik secara atomik. Aksi ini tidak dapat dibatalkan dan
              akan ditolak apabila menyebabkan Sisa Stok menjadi negatif.
            </p>
            <label className="mt-4 block text-xs font-medium text-[#E5E5EA]">
              Alasan VOID <span className="text-[#FF453A]">*</span>
            </label>
            <textarea
              value={voidNote}
              onChange={(e) => setVoidNote(e.target.value)}
              rows={3}
              placeholder="Tuliskan alasan VOID secara jelas..."
              className="mt-1.5 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 text-sm text-white placeholder-[#636366] focus:border-[#FF453A] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVoidModal(false)}
                className="rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 py-2 text-sm text-[#E5E5EA]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy || !voidNote.trim()}
                onClick={() => void handleVoid()}
                className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Memproses VOID..." : "Konfirmasi VOID"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
