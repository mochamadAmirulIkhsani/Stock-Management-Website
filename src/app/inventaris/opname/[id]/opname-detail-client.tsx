"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import {
  computeLiveVariance,
  formatStokNumber,
  STOK_OPNAME_STATUS_LABELS,
  type StokOpnameConflictItem,
  type StokOpnameDetailView,
  type StokOpnameStatus,
} from "@/lib/stok-opname-constants";

interface OpnameDetailClientProps {
  initialDetail: StokOpnameDetailView;
  canCreate: boolean;
  canFinalize: boolean;
  canVoid: boolean;
}

interface DraftRowEdit {
  countedStok: string;
  notes: string;
}

function statusBadgeClass(status: StokOpnameStatus): string {
  switch (status) {
    case "DRAFT":
      return "border-[#FF9F0A]/40 bg-[#FF9F0A]/10 text-[#FF9F0A]";
    case "MENUNGGU_PERSETUJUAN":
      return "border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]";
    case "DITOLAK":
      return "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]";
    case "SELESAI":
      return "border-[#32D74B]/40 bg-[#32D74B]/10 text-[#32D74B]";
    case "DIBATALKAN":
      return "border-[#98989D]/40 bg-[#98989D]/10 text-[#98989D]";
    case "VOID":
      return "border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]";
  }
}

function buildEditsFromDetail(
  detail: StokOpnameDetailView
): Record<number, DraftRowEdit> {
  const map: Record<number, DraftRowEdit> = {};
  for (const item of detail.items) {
    map[item.barangId] = {
      countedStok:
        item.countedStok !== null ? String(Number(item.countedStok)) : "",
      notes: item.notes ?? "",
    };
  }
  return map;
}

export function OpnameDetailClient({
  initialDetail,
  canCreate,
  canFinalize,
  canVoid,
}: OpnameDetailClientProps) {
  const [detail, setDetail] = useState<StokOpnameDetailView>(initialDetail);
  const [sessionNotes, setSessionNotes] = useState(initialDetail.notes ?? "");
  const [edits, setEdits] = useState<Record<number, DraftRowEdit>>(() =>
    buildEditsFromDetail(initialDetail)
  );
  const [itemSearch, setItemSearch] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [conflicts, setConflicts] = useState<StokOpnameConflictItem[]>([]);

  // VOID modal state
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidNote, setVoidNote] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);

  const isDraft = detail.status === "DRAFT" || detail.status === "DITOLAK";
  const canEditDraft = isDraft && canCreate;

  const conflictBarangIds = useMemo(
    () => new Set(conflicts.map((c) => c.barangId)),
    [conflicts]
  );

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return detail.items;
    return detail.items.filter(
      (item) =>
        item.kodeSku.toLowerCase().includes(q) ||
        item.namaBarang.toLowerCase().includes(q) ||
        (item.namaLokasi?.toLowerCase().includes(q) ?? false)
    );
  }, [detail.items, itemSearch]);

  const summary = useMemo(() => {
    let counted = 0;
    let plus = 0;
    let minus = 0;
    let zero = 0;
    for (const item of detail.items) {
      const val = isDraft
        ? computeLiveVariance(
            edits[item.barangId]?.countedStok ?? "",
            item.systemStokSnapshot
          )
        : item.variance !== null
          ? Number(item.variance)
          : null;
      if (val !== null) {
        counted++;
        if (val > 0) plus++;
        else if (val < 0) minus++;
        else zero++;
      }
    }
    return { total: detail.items.length, counted, plus, minus, zero };
  }, [detail.items, edits, isDraft]);

  async function saveDraft(): Promise<boolean> {
    setBusyAction("save");
    setFeedback(null);
    try {
      const payload = {
        notes: sessionNotes.trim() || null,
        items: detail.items.map((item) => {
          const row = edits[item.barangId];
          return {
            barangId: item.barangId,
            countedStok: row?.countedStok.trim() ? row.countedStok.trim() : null,
            notes: row?.notes.trim() || null,
          };
        }),
      };

      const res = await fetch(`/api/stok-opname/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error ?? "Gagal menyimpan draf stok opname.",
        });
        return false;
      }

      setDetail(data.item);
      setSessionNotes(data.item.notes ?? "");
      setEdits(buildEditsFromDetail(data.item));
      setFeedback({
        type: "success",
        message: "Draf hitung fisik berhasil disimpan.",
      });
      return true;
    } catch {
      setFeedback({
        type: "error",
        message: "Terjadi kesalahan jaringan saat menyimpan draf.",
      });
      return false;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRefreshSnapshot() {
    setBusyAction("refresh");
    setFeedback(null);
    try {
      const res = await fetch(`/api/stok-opname/${detail.id}/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetCountedForConflicts: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error ?? "Gagal memuat ulang snapshot.",
        });
        return;
      }

      setDetail(data.item);
      setEdits(buildEditsFromDetail(data.item));
      setConflicts([]);
      const changed = (data.changedBarangIds ?? []).length;
      setFeedback({
        type: "success",
        message:
          changed > 0
            ? `Snapshot diperbarui (${changed} Barang mengalami perubahan Sisa Stok). Silakan tinjau ulang hitung fisik lalu finalisasi.`
            : "Snapshot diperbarui. Tidak ada perubahan Sisa Stok sejak snapshot sebelumnya.",
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Terjadi kesalahan jaringan saat memuat ulang snapshot.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFinalize() {
    setFeedback(null);
    setConflicts([]);

    // Save draft edits first if user has create permission
    if (canEditDraft) {
      const saved = await saveDraft();
      if (!saved) return;
    }

    setBusyAction("finalize");
    try {
      const endpoint = canFinalize
        ? `/api/stok-opname/${detail.id}/finalize`
        : `/api/stok-opname/${detail.id}/submit`;
      const res = await fetch(endpoint, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && Array.isArray(data.conflicts)) {
        setConflicts(data.conflicts);
        setFeedback({
          type: "error",
          message:
            data.error ??
            "Terdeteksi konflik mutasi stok. Muat ulang snapshot terlebih dahulu.",
        });
        return;
      }
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error ?? "Gagal memproses stok opname.",
        });
        return;
      }

      setDetail(data.item);
      setEdits(buildEditsFromDetail(data.item));
      setFeedback({
        type: "success",
        message:
          data.item.status === "MENUNGGU_PERSETUJUAN"
            ? "Sesi Stok Opname berhasil diajukan untuk persetujuan."
            : `Stok Opname berhasil difinalisasi. ${data.postedMutationsCount ?? 0} baris Mutasi Stok OPNAME diposting.`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Terjadi kesalahan jaringan saat memproses stok opname.",
      });
    } finally {
      setBusyAction(null);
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
    setBusyAction("withdraw");
    setFeedback(null);
    try {
      const res = await fetch(`/api/stok-opname/${detail.id}/withdraw`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error ?? "Gagal menarik kembali pengajuan.",
        });
        return;
      }
      setDetail(data.item);
      setEdits(buildEditsFromDetail(data.item));
      setFeedback({
        type: "success",
        message: "Pengajuan Stok Opname berhasil ditarik kembali ke Draft.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelDraft() {
    if (
      !window.confirm(
        `Batalkan sesi Stok Opname ${detail.documentNumber}? Nomor Dokumen tidak akan digunakan ulang.`
      )
    ) {
      return;
    }
    setBusyAction("cancel");
    setFeedback(null);
    try {
      const res = await fetch(`/api/stok-opname/${detail.id}/cancel`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error ?? "Gagal membatalkan sesi.",
        });
        return;
      }
      setDetail(data.item);
      setFeedback({
        type: "success",
        message: "Sesi Stok Opname telah dibatalkan.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVoidSubmit(e: React.FormEvent) {
    e.preventDefault();
    setVoidError(null);
    if (!voidNote.trim()) {
      setVoidError("Catatan alasan VOID wajib diisi.");
      return;
    }

    setBusyAction("void");
    try {
      const res = await fetch(`/api/stok-opname/${detail.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voidNote: voidNote.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setVoidError(data.error ?? "Gagal melakukan VOID dokumen.");
        return;
      }

      setDetail(data.item);
      setShowVoidModal(false);
      setVoidNote("");
      setFeedback({
        type: "success",
        message: `Dokumen ${detail.documentNumber} berhasil di-VOID (${data.voidMutationsCount ?? 0} baris mutasi dibalik).`,
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top navigation & header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/inventaris/opname"
            className="inline-flex items-center gap-1.5 text-xs text-[#98989D] hover:text-[#00E5FF]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Daftar Stok Opname
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold text-white">
              {detail.documentNumber}
            </h1>
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(detail.status)}`}
            >
              {STOK_OPNAME_STATUS_LABELS[detail.status]}
            </span>
          </div>
          <p className="mt-1 text-sm text-[#98989D]">
            Gudang: <span className="text-white">{detail.namaGudang}</span>
            {detail.namaZona ? ` · Zona: ${detail.namaZona}` : ""}
            {detail.namaKategori ? ` · Kategori: ${detail.namaKategori}` : ""}
            {" · "}Snapshot:{" "}
            {new Date(detail.snapshotAt).toLocaleString("id-ID")}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {isDraft && canEditDraft && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void saveDraft()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C2C2E] bg-[#252525] px-3.5 py-2 text-sm font-medium text-white hover:border-[#00E5FF]/50 disabled:opacity-50"
            >
              {busyAction === "save" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Simpan Draf
            </button>
          )}

          {isDraft && (canCreate || canFinalize) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRefreshSnapshot()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C2C2E] bg-[#252525] px-3.5 py-2 text-sm font-medium text-white hover:border-[#00E5FF]/50 disabled:opacity-50"
            >
              {busyAction === "refresh" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Muat Ulang Snapshot
            </button>
          )}

          {isDraft && (canCreate || canFinalize) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleFinalize()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#00E5FF]/90 disabled:opacity-50"
            >
              {busyAction === "finalize" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {detail.status === "DITOLAK"
                ? "Ajukan Ulang"
                : canFinalize
                  ? "Ajukan / Finalisasi"
                  : "Ajukan Persetujuan"}
            </button>
          )}

          {detail.status === "MENUNGGU_PERSETUJUAN" &&
            (canCreate || canFinalize) && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleWithdraw()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3.5 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
              >
                Tarik Kembali
              </button>
            )}

          {isDraft && (canCreate || canFinalize) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCancelDraft()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3.5 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20 disabled:opacity-50"
            >
              <Ban className="h-4 w-4" />
              Batalkan
            </button>
          )}

          {detail.status === "SELESAI" && canVoid && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                setVoidError(null);
                setVoidNote("");
                setShowVoidModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3.5 py-2 text-sm font-medium text-[#FF453A] hover:bg-[#FF453A]/20 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              VOID Dokumen
            </button>
          )}
        </div>
      </div>

      {/* Feedback banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-[#32D74B]/40 bg-[#32D74B]/10 text-[#32D74B]"
              : "border-[#FF453A]/40 bg-[#FF453A]/10 text-[#FF453A]"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Conflict banner */}
      {conflicts.length > 0 && (
        <div className="rounded-xl border border-[#FF9F0A]/50 bg-[#FF9F0A]/10 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF9F0A]" />
              <div>
                <h3 className="text-sm font-semibold text-[#FF9F0A]">
                  Konflik Mutasi Stok Terdeteksi ({conflicts.length} Barang)
                </h3>
                <p className="mt-0.5 text-xs text-white/80">
                  Barang berikut mengalami Mutasi Stok baru sejak snapshot
                  diambil. Muat ulang snapshot untuk memperbarui Sisa Stok
                  sistem, konfirmasi ulang hitung fisik, lalu finalisasi kembali.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRefreshSnapshot()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#FF9F0A] px-3.5 py-2 text-xs font-semibold text-[#121212] hover:bg-[#FF9F0A]/90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Muat Ulang Snapshot Sekarang
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#FF9F0A]/30 text-[#FF9F0A]">
                <tr>
                  <th className="py-1.5 pr-3">Barang</th>
                  <th className="py-1.5 pr-3">Snapshot Awal</th>
                  <th className="py-1.5 pr-3">Sisa Stok Terbaru</th>
                  <th className="py-1.5">Hitung Fisik Anda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FF9F0A]/20 text-white">
                {conflicts.map((c) => (
                  <tr key={c.barangId}>
                    <td className="py-1.5 pr-3 font-medium">
                      [{c.kodeSku}] {c.namaBarang}
                    </td>
                    <td className="py-1.5 pr-3">
                      {formatStokNumber(c.snapshotSystemStok)} {c.satuanName}
                    </td>
                    <td className="py-1.5 pr-3 font-semibold text-[#FF9F0A]">
                      {formatStokNumber(c.latestSystemStok)} {c.satuanName}
                    </td>
                    <td className="py-1.5">
                      {formatStokNumber(c.countedStok)} {c.satuanName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-3.5">
          <div className="text-xs text-[#98989D]">Total Barang</div>
          <div className="mt-1 text-xl font-semibold text-white">
            {summary.total}
          </div>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-3.5">
          <div className="text-xs text-[#98989D]">Sudah Dihitung</div>
          <div className="mt-1 text-xl font-semibold text-[#00E5FF]">
            {summary.counted}
          </div>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-3.5">
          <div className="text-xs text-[#98989D]">Selisih Plus (+)</div>
          <div className="mt-1 text-xl font-semibold text-[#32D74B]">
            {summary.plus}
          </div>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-3.5">
          <div className="text-xs text-[#98989D]">Selisih Minus (-)</div>
          <div className="mt-1 text-xl font-semibold text-[#FF453A]">
            {summary.minus}
          </div>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-3.5">
          <div className="text-xs text-[#98989D]">Sesuai (0)</div>
          <div className="mt-1 text-xl font-semibold text-[#98989D]">
            {summary.zero}
          </div>
        </div>
      </div>

      {/* Session notes & VOID note */}
      <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#98989D]">
              Catatan Sesi
            </label>
            {canEditDraft ? (
              <input
                type="text"
                maxLength={500}
                value={sessionNotes}
                onChange={(e) => setSessionNotes(e.target.value)}
                placeholder="Tambahkan catatan sesi opname..."
                className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
              />
            ) : (
              <p className="text-sm text-white">{detail.notes || "—"}</p>
            )}
          </div>
          <div className="text-xs text-[#98989D] space-y-1">
            <div>
              Dibuat oleh:{" "}
              <span className="text-white">{detail.dibuatOlehUsername}</span> (
              {new Date(detail.createdAt).toLocaleString("id-ID")})
            </div>
            {detail.difinalisasiOlehUsername && detail.finalizedAt && (
              <div>
                Difinalisasi oleh:{" "}
                <span className="text-[#32D74B]">
                  {detail.difinalisasiOlehUsername}
                </span>{" "}
                ({new Date(detail.finalizedAt).toLocaleString("id-ID")})
              </div>
            )}
            {detail.status === "VOID" && detail.voidNote && (
              <div className="text-[#FF453A]">
                Alasan VOID ({detail.divoidOlehUsername}): {detail.voidNote}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Counting table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="flex flex-col gap-3 border-b border-[#2C2C2E] p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-white">
            Daftar Hitung Fisik Barang
          </h2>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98989D]" />
            <input
              type="text"
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              placeholder="Filter SKU, nama Barang, lokasi..."
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] py-1.5 pl-9 pr-3 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Barang</th>
                <th className="px-4 py-3">Lokasi Gudang</th>
                <th className="px-4 py-3 text-right">Sisa Stok (Snapshot)</th>
                <th className="px-4 py-3 text-right">Hitung Fisik</th>
                <th className="px-4 py-3 text-right">Selisih</th>
                <th className="px-4 py-3">Catatan Baris</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {filteredItems.map((item) => {
                const rowEdit = edits[item.barangId] ?? {
                  countedStok: "",
                  notes: "",
                };
                const liveVariance = isDraft
                  ? computeLiveVariance(
                      rowEdit.countedStok,
                      item.systemStokSnapshot
                    )
                  : item.variance !== null
                    ? Number(item.variance)
                    : null;
                const isConflict = conflictBarangIds.has(item.barangId);

                return (
                  <tr
                    key={item.id}
                    className={
                      isConflict
                        ? "bg-[#FF9F0A]/10"
                        : "transition hover:bg-[#252525]/50"
                    }
                  >
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#00E5FF]">
                        {item.kodeSku}
                      </div>
                      <div className="font-medium text-white">
                        {item.namaBarang}
                      </div>
                      <div className="text-xs text-[#98989D]">
                        {item.kategoriName ?? "Tanpa Kategori"} ·{" "}
                        {item.satuanName}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      {item.kodeLokasi
                        ? `${item.kodeLokasi} (${item.namaLokasi})`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-white">
                      {formatStokNumber(item.systemStokSnapshot)}{" "}
                      <span className="text-xs text-[#98989D]">
                        {item.satuanName}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEditDraft ? (
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={rowEdit.countedStok}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [item.barangId]: {
                                ...rowEdit,
                                countedStok: e.target.value,
                              },
                            }))
                          }
                          placeholder="0"
                          className="w-28 rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-right font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                        />
                      ) : (
                        <span className="font-mono text-white">
                          {formatStokNumber(item.countedStok)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium">
                      {liveVariance === null ? (
                        <span className="text-[#98989D]">—</span>
                      ) : liveVariance > 0 ? (
                        <span className="text-[#32D74B]">
                          +{formatStokNumber(liveVariance)}
                        </span>
                      ) : liveVariance < 0 ? (
                        <span className="text-[#FF453A]">
                          {formatStokNumber(liveVariance)}
                        </span>
                      ) : (
                        <span className="text-[#98989D]">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canEditDraft ? (
                        <input
                          type="text"
                          maxLength={500}
                          value={rowEdit.notes}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [item.barangId]: {
                                ...rowEdit,
                                notes: e.target.value,
                              },
                            }))
                          }
                          placeholder="Catatan opsional..."
                          className="w-full min-w-[160px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-xs text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                        />
                      ) : (
                        <span className="text-xs text-[#98989D]">
                          {item.notes || "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* VOID Modal */}
      {showVoidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-white">
              VOID Dokumen {detail.documentNumber}
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Tindakan ini akan membalik seluruh baris Mutasi Stok OPNAME yang
              diposting dokumen ini secara atomik. Jika ada Barang yang Sisa
              Stok-nya akan menjadi negatif, seluruh VOID akan ditolak.
            </p>

            <form onSubmit={handleVoidSubmit} className="mt-4 space-y-4">
              {voidError && (
                <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3 py-2 text-xs text-[#FF453A]">
                  {voidError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#98989D]">
                  Catatan Alasan VOID <span className="text-[#FF453A]">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  maxLength={500}
                  value={voidNote}
                  onChange={(e) => setVoidNote(e.target.value)}
                  placeholder="Jelaskan alasan pembatalan dokumen..."
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowVoidModal(false)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:bg-[#252525] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#FF453A]/90 disabled:opacity-50"
                >
                  {busyAction === "void" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Konfirmasi VOID
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
