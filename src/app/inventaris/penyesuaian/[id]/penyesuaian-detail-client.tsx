"use client";

import Link from "next/link";
import { useState } from "react";
import {
  PENYESUAIAN_STATUS_META,
  type PenyesuaianDetail,
} from "@/lib/penyesuaian-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface ReasonOption {
  id: number;
  code: string;
  name: string;
}

interface BarangOption {
  id: number;
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
}

interface DraftLineInput {
  barangId: string;
  quantityDelta: string;
  note: string;
}

interface Props {
  initialDetail: PenyesuaianDetail;
  warehouses: WarehouseOption[];
  reasons: ReasonOption[];
  barangOptions: BarangOption[];
  canManage: boolean;
  canVoid: boolean;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDelta(raw: string): string {
  const num = Number(raw);
  if (Number.isNaN(num)) return raw;
  return num > 0 ? `+${num.toFixed(2)}` : num.toFixed(2);
}

export function PenyesuaianDetailClient({
  initialDetail,
  warehouses,
  reasons,
  barangOptions,
  canManage,
  canVoid,
}: Props) {
  const [detail, setDetail] = useState<PenyesuaianDetail>(initialDetail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Edit Draft state
  const [editing, setEditing] = useState(false);
  const [editGudangId, setEditGudangId] = useState(String(initialDetail.gudangId));
  const [editReasonId, setEditReasonId] = useState(String(initialDetail.reasonId));
  const [editNote, setEditNote] = useState(initialDetail.note);
  const [editLines, setEditLines] = useState<DraftLineInput[]>(
    initialDetail.items.map((i) => ({
      barangId: String(i.barangId),
      quantityDelta: i.quantityDelta,
      note: i.note ?? "",
    }))
  );

  // VOID modal state
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidNote, setVoidNote] = useState("");

  const statusMeta = PENYESUAIAN_STATUS_META[detail.status];

  function startEdit() {
    setError(null);
    setFeedback(null);
    setEditGudangId(String(detail.gudangId));
    setEditReasonId(String(detail.reasonId));
    setEditNote(detail.note);
    setEditLines(
      detail.items.map((i) => ({
        barangId: String(i.barangId),
        quantityDelta: i.quantityDelta,
        note: i.note ?? "",
      }))
    );
    setEditing(true);
  }

  async function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/penyesuaian-stok/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gudangId: Number(editGudangId),
          reasonId: Number(editReasonId),
          note: editNote,
          items: editLines.map((l) => ({
            barangId: Number(l.barangId),
            quantityDelta: l.quantityDelta.trim(),
            note: l.note.trim() || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui Draft.");
        return;
      }
      setDetail(data.item);
      setEditing(false);
      setFeedback("Draft Penyesuaian Stok berhasil diperbarui.");
    } catch {
      setError("Terjadi kesalahan jaringan saat memperbarui Draft.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePost() {
    if (
      !window.confirm(
        `Posting Penyesuaian Stok ${detail.documentNumber}? Mutasi PENYESUAIAN akan dicatat secara permanen ke buku besar stok.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/penyesuaian-stok/${detail.id}/post`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memposting Penyesuaian Stok.");
        return;
      }
      setDetail(data.item);
      setEditing(false);
      setFeedback(
        data.item.status === "MENUNGGU_PERSETUJUAN"
          ? "Penyesuaian Stok berhasil diajukan untuk persetujuan."
          : "Penyesuaian Stok berhasil diposting (SELESAI)."
      );
    } catch {
      setError("Terjadi kesalahan jaringan saat memposting dokumen.");
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    if (
      !window.confirm(
        `Tarik kembali pengajuan ${detail.documentNumber} ke Draft?`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/penyesuaian-stok/${detail.id}/withdraw`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menarik kembali pengajuan.");
        return;
      }
      setDetail(data.item);
      setFeedback("Pengajuan berhasil ditarik kembali ke Draft.");
    } catch {
      setError("Terjadi kesalahan jaringan saat menarik kembali pengajuan.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (
      !window.confirm(
        `Batalkan Draft ${detail.documentNumber}? Nomor Dokumen tidak akan digunakan kembali.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/penyesuaian-stok/${detail.id}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal membatalkan Draft.");
        return;
      }
      setDetail(data.item);
      setEditing(false);
      setFeedback("Draft Penyesuaian Stok telah dibatalkan.");
    } catch {
      setError("Terjadi kesalahan jaringan saat membatalkan Draft.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoidSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/penyesuaian-stok/${detail.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voidNote }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal melakukan VOID dokumen.");
        return;
      }
      setDetail(data.item);
      setShowVoidModal(false);
      setVoidNote("");
      setFeedback("Dokumen Penyesuaian Stok berhasil di-VOID secara atomik.");
    } catch {
      setError("Terjadi kesalahan jaringan saat melakukan VOID.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Link
              href="/inventaris/penyesuaian"
              className="text-sm text-[#98989D] hover:text-white"
            >
              ← Kembali
            </Link>
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
          </div>
          <h1 className="font-mono text-2xl font-semibold text-white">
            {detail.documentNumber}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(detail.status === "DRAFT" || detail.status === "DITOLAK") &&
            canManage &&
            !editing && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={startEdit}
                  className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#252525] disabled:opacity-50"
                >
                  {detail.status === "DITOLAK" ? "Revisi Dokumen" : "Edit Draft"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancel}
                  className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3.5 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20 disabled:opacity-50"
                >
                  Batalkan
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePost}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {detail.status === "DITOLAK"
                    ? "Ajukan Ulang"
                    : "Ajukan / Posting"}
                </button>
              </>
            )}

          {detail.status === "MENUNGGU_PERSETUJUAN" && canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={handleWithdraw}
              className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              Tarik Kembali
            </button>
          )}

          {detail.status === "SELESAI" && canVoid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError(null);
                setShowVoidModal(true);
              }}
              className="rounded-lg border border-[#FF453A]/50 bg-[#FF453A]/15 px-4 py-2 text-sm font-semibold text-[#FF453A] hover:bg-[#FF453A]/25 disabled:opacity-50"
            >
              VOID Dokumen
            </button>
          )}
        </div>
      </div>

      {detail.status === "DITOLAK" && detail.rejectedReason && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-rose-200">
          <span className="font-semibold text-[#FF453A]">Ditolak: </span>
          {detail.rejectedReason}
        </div>
      )}

      {detail.status === "MENUNGGU_PERSETUJUAN" && (
        <div className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-4 py-3 text-sm text-[#00E5FF]">
          Dokumen sedang menunggu persetujuan. Pengeditan terkunci sampai
          keputusan diberikan atau Anda menarik kembali pengajuan.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]">
          {feedback}
        </div>
      )}

      {/* Header Metadata or Edit Form */}
      {editing ? (
        <form
          onSubmit={handleSaveDraft}
          className="space-y-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5"
        >
          <h2 className="text-base font-semibold text-white">
            Ubah Draft {detail.documentNumber}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#98989D]">
                Gudang *
              </label>
              <select
                required
                value={editGudangId}
                onChange={(e) => setEditGudangId(e.target.value)}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.kodeGudang} — {w.namaGudang}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#98989D]">
                Alasan Penyesuaian *
              </label>
              <select
                required
                value={editReasonId}
                onChange={(e) => setEditReasonId(e.target.value)}
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
              >
                {reasons.map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#98989D]">
              Catatan Dokumen *
            </label>
            <textarea
              required
              rows={2}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#98989D]">
                Baris Barang *
              </span>
              <button
                type="button"
                onClick={() =>
                  setEditLines((prev) => [
                    ...prev,
                    { barangId: "", quantityDelta: "", note: "" },
                  ])
                }
                className="rounded-lg border border-[#00E5FF]/40 px-2.5 py-1 text-xs font-medium text-[#00E5FF]"
              >
                + Tambah Baris
              </button>
            </div>
            {editLines.map((line, index) => (
              <div
                key={index}
                className="grid grid-cols-1 gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 sm:grid-cols-12"
              >
                <div className="sm:col-span-5">
                  <select
                    required
                    value={line.barangId}
                    onChange={(e) =>
                      setEditLines((prev) =>
                        prev.map((l, idx) =>
                          idx === index ? { ...l, barangId: e.target.value } : l
                        )
                      )
                    }
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="">Pilih Barang</option>
                    {barangOptions.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.kodeSku} — {b.namaBarang} ({b.satuanName})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    required
                    value={line.quantityDelta}
                    onChange={(e) =>
                      setEditLines((prev) =>
                        prev.map((l, idx) =>
                          idx === index
                            ? { ...l, quantityDelta: e.target.value }
                            : l
                        )
                      )
                    }
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    value={line.note}
                    onChange={(e) =>
                      setEditLines((prev) =>
                        prev.map((l, idx) =>
                          idx === index ? { ...l, note: e.target.value } : l
                        )
                      )
                    }
                    placeholder="Catatan baris"
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white"
                  />
                </div>
                <div className="flex items-center justify-end sm:col-span-1">
                  {editLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditLines((prev) =>
                          prev.filter((_, idx) => idx !== index)
                        )
                      }
                      className="text-xs text-[#FF453A]"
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
              onClick={() => setEditing(false)}
              className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] disabled:opacity-50"
            >
              {busy ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="text-xs text-[#98989D]">Gudang</div>
            <div className="mt-1 font-medium text-white">
              {detail.gudangNama} ({detail.gudangKode})
            </div>
          </div>
          <div>
            <div className="text-xs text-[#98989D]">Alasan Penyesuaian</div>
            <div className="mt-1 font-medium text-white">
              {detail.reasonName}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#98989D]">Dibuat Oleh</div>
            <div className="mt-1 text-sm text-white">
              {detail.createdByUsername} · {formatDateTime(detail.createdAt)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#98989D]">Diposting</div>
            <div className="mt-1 text-sm text-white">
              {detail.postedAt
                ? `${detail.postedByUsername ?? "—"} · ${formatDateTime(detail.postedAt)}`
                : "Belum diposting"}
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <div className="text-xs text-[#98989D]">Catatan Dokumen</div>
            <div className="mt-1 text-sm text-white">{detail.note}</div>
          </div>
          {detail.status === "VOID" && (
            <div className="rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 p-3 sm:col-span-2 lg:col-span-4">
              <div className="text-xs font-medium text-[#FF453A]">
                Di-VOID oleh {detail.voidedByUsername ?? "—"} pada{" "}
                {formatDateTime(detail.voidedAt)}
              </div>
              <div className="mt-1 text-sm text-white">
                Alasan VOID: {detail.voidNote}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lines Table */}
      <div className="overflow-x-auto rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="border-b border-[#2C2C2E] px-4 py-3 text-sm font-semibold text-white">
          Daftar Baris Barang ({detail.items.length})
        </div>
        <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
          <thead className="bg-[#161618] text-left text-xs uppercase tracking-wider text-[#98989D]">
            <tr>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Nama Barang</th>
              <th className="px-4 py-3 text-right">Sisa Stok Gudang</th>
              <th className="px-4 py-3 text-right">Perubahan</th>
              <th className="px-4 py-3">Catatan Baris</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2C2C2E]">
            {detail.items.map((line) => {
              const isPos = Number(line.quantityDelta) > 0;
              return (
                <tr key={line.id}>
                  <td className="px-4 py-3 font-mono text-white">
                    {line.kodeSku}
                  </td>
                  <td className="px-4 py-3 text-white">{line.namaBarang}</td>
                  <td className="px-4 py-3 text-right text-[#98989D]">
                    {line.currentWarehouseStock} {line.satuanName}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-semibold ${
                      isPos ? "text-[#32D74B]" : "text-[#FF453A]"
                    }`}
                  >
                    {formatDelta(line.quantityDelta)} {line.satuanName}
                  </td>
                  <td className="px-4 py-3 text-[#98989D]">
                    {line.note ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Linked Mutasi Stok */}
      {detail.mutations.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
          <div className="border-b border-[#2C2C2E] px-4 py-3 text-sm font-semibold text-white">
            Entri Mutasi Stok Terkait ({detail.mutations.length})
          </div>
          <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
            <thead className="bg-[#161618] text-left text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3 text-right">Delta</th>
                <th className="px-4 py-3 text-right">Sisa Stok Hasil</th>
                <th className="px-4 py-3">Waktu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {detail.mutations.map((m) => {
                const isPos = Number(m.quantityDelta) > 0;
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-3 font-mono text-[#98989D]">
                      #{m.id}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      {m.type}
                    </td>
                    <td className="px-4 py-3 text-white">
                      {m.kodeSku} — {m.namaBarang}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono ${
                        isPos ? "text-[#32D74B]" : "text-[#FF453A]"
                      }`}
                    >
                      {formatDelta(m.quantityDelta)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white">
                      {m.resultingBalance}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      {formatDateTime(m.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* VOID Modal */}
      {showVoidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
            <h2 className="text-lg font-semibold text-white">
              VOID Dokumen {detail.documentNumber}
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Seluruh baris mutasi PENYESUAIAN pada dokumen ini akan dibalik
              secara atomik.
            </p>

            <form onSubmit={handleVoidSubmit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#98989D]">
                  Alasan VOID (Wajib) *
                </label>
                <textarea
                  required
                  rows={3}
                  value={voidNote}
                  onChange={(e) => setVoidNote(e.target.value)}
                  placeholder="Masukkan alasan pembatalan (VOID)..."
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#FF453A] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowVoidModal(false)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy ? "Memproses VOID..." : "Konfirmasi VOID"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
