"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  APPROVAL_ACTION_LABELS,
  APPROVAL_DOC_TYPE_LABELS,
  APPROVAL_DOCUMENT_TYPES,
  APPROVAL_DOMAIN_LABELS,
  APPROVAL_STATUS_BADGE_CLASSES,
  APPROVAL_STATUS_LABELS,
  getApprovalDocumentHref,
  type ApprovalDocumentType,
  type ApprovalTab,
  type PersetujuanDetailView,
  type PersetujuanHistoryItemView,
  type PersetujuanRequestListItem,
} from "@/lib/persetujuan-constants";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

interface PersetujuanClientProps {
  activeTab: ApprovalTab;
  initialItems: PersetujuanRequestListItem[] | PersetujuanHistoryItemView[];
  initialTotal: number;
  initialTotalPages: number;
  initialCounts: {
    menunggu: number;
    disetujui: number;
    ditolak: number;
  };
  users?: Array<{
    id: number;
    username: string;
    namaLengkap: string | null;
  }>;
}

const TABS: readonly {
  id: ApprovalTab;
  label: string;
  href: string;
}[] = [
  { id: "menunggu", label: "Menunggu Persetujuan", href: "/persetujuan/menunggu" },
  { id: "disetujui", label: "Disetujui", href: "/persetujuan/disetujui" },
  { id: "ditolak", label: "Ditolak", href: "/persetujuan/ditolak" },
  { id: "riwayat", label: "Riwayat Persetujuan", href: "/persetujuan/riwayat" },
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PersetujuanClient({
  activeTab,
  initialItems,
  initialTotal,
  initialTotalPages,
  initialCounts,
  users = [],
}: PersetujuanClientProps) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [counts, setCounts] = useState(initialCounts);

  const [q, setQ] = useState("");
  const [docType, setDocType] = useState("");
  const [submittedBy, setSubmittedBy] = useState("");
  const [decidedBy, setDecidedBy] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(false);

  const [selectedDetail, setSelectedDetail] =
    useState<PersetujuanDetailView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionNote, setActionNote] = useState("");
  const [actionMode, setActionMode] = useState<"approve" | "reject" | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const fetchList = useCallback(
    async (targetPage = 1) => {
      setLoading(true);
      try {
        const sp = new URLSearchParams({
          tab: activeTab,
          page: String(targetPage),
        });
        if (q.trim()) sp.set("q", q.trim());
        if (docType) sp.set("documentType", docType);
        if (submittedBy) sp.set("submittedBy", submittedBy);
        if (decidedBy) sp.set("decidedBy", decidedBy);
        if (fromDate) sp.set("from", fromDate);
        if (toDate) sp.set("to", toDate);

        const res = await fetch(`/api/persetujuan?${sp.toString()}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          setItems(data.items ?? []);
          setTotal(data.total ?? 0);
          setPage(data.page ?? 1);
          setTotalPages(data.totalPages ?? 1);
          if (data.counts) setCounts(data.counts);
        }
      } finally {
        setLoading(false);
      }
    },
    [activeTab, q, docType, submittedBy, decidedBy, fromDate, toDate]
  );

  useEffect(() => {
    setItems(initialItems);
    setTotal(initialTotal);
    setTotalPages(initialTotalPages);
    setCounts(initialCounts);
    setPage(1);
    setSelectedDetail(null);
  }, [activeTab, initialItems, initialTotal, initialTotalPages, initialCounts]);

  async function openDetail(requestId: number) {
    setFeedbackError(null);
    setActionMode(null);
    setActionNote("");
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/persetujuan/${requestId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Gagal memuat detail persetujuan.");
        return;
      }
      setSelectedDetail(data);
    } catch {
      setFeedbackError("Gagal terhubung ke server.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleApprove() {
    if (!selectedDetail) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/persetujuan/${selectedDetail.request.id}/approve`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ note: actionNote.trim() || null }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Gagal menyetujui dokumen.");
        return;
      }
      setFeedbackSuccess(
        `Dokumen ${selectedDetail.request.documentNumber} berhasil disetujui.`
      );
      setSelectedDetail(null);
      setActionMode(null);
      setActionNote("");
      await fetchList(page);
      router.refresh();
    } catch {
      setFeedbackError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject() {
    if (!selectedDetail) return;
    if (!actionNote.trim()) {
      setFeedbackError("Alasan penolakan wajib diisi.");
      return;
    }
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/persetujuan/${selectedDetail.request.id}/reject`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ note: actionNote.trim() }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Gagal menolak dokumen.");
        return;
      }
      setFeedbackSuccess(
        `Dokumen ${selectedDetail.request.documentNumber} telah ditolak.`
      );
      setSelectedDetail(null);
      setActionMode(null);
      setActionNote("");
      await fetchList(page);
      router.refresh();
    } catch {
      setFeedbackError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleWithdraw(requestId: number, docNumber: string) {
    if (
      !window.confirm(
        `Tarik kembali permintaan persetujuan untuk ${docNumber} ke Draft?`
      )
    ) {
      return;
    }
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/persetujuan/${requestId}/withdraw`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Gagal menarik kembali permintaan.");
        return;
      }
      setFeedbackSuccess(
        `Permintaan persetujuan ${docNumber} berhasil ditarik kembali ke Draft.`
      );
      setSelectedDetail(null);
      await fetchList(page);
      router.refresh();
    } catch {
      setFeedbackError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Persetujuan</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Antrean peninjauan dokumen operasional sesuai domain hak akses Anda
          beserta pengajuan milik Anda sendiri.
        </p>
      </div>

      <nav
        aria-label="Tab Persetujuan"
        className="flex flex-wrap gap-2 border-b border-[#2C2C2E] pb-3"
      >
        {TABS.map((t) => {
          const isActive = t.id === activeTab;
          const badgeCount =
            t.id === "menunggu"
              ? counts.menunggu
              : t.id === "disetujui"
                ? counts.disetujui
                : t.id === "ditolak"
                  ? counts.ditolak
                  : null;
          return (
            <Link
              key={t.id}
              href={t.href}
              aria-current={isActive ? "page" : undefined}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "border border-[#00E5FF]/40 bg-[#00E5FF]/15 text-[#00E5FF]"
                  : "border border-transparent text-[#98989D] hover:bg-[#1E1E1E] hover:text-white"
              }`}
            >
              <span>{t.label}</span>
              {badgeCount !== null && (
                <span className="rounded-full bg-[#2C2C2E] px-2 py-0.5 text-xs text-white">
                  {badgeCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {feedbackError && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-200"
        >
          {feedbackError}
        </div>
      )}

      {feedbackSuccess && (
        <div
          role="status"
          className="rounded-lg border border-[#32D74B]/40 bg-[#121212] px-4 py-3 text-sm text-[#32D74B]"
        >
          {feedbackSuccess}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void fetchList(1);
        }}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-5"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari nomor dokumen / catatan..."
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none sm:col-span-2"
        />
        <select
          value={docType}
          onChange={(e) => setDocType(e.target.value)}
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Tipe Dokumen</option>
          {APPROVAL_DOCUMENT_TYPES.map((dt) => (
            <option key={dt} value={dt}>
              {dt} — {APPROVAL_DOC_TYPE_LABELS[dt]}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="Tanggal mulai"
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        />
        <div className="flex gap-2">
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="Tanggal selesai"
            className="min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="min-h-[40px] shrink-0 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF]"
          >
            Filter
          </button>
        </div>
        {activeTab === "riwayat" && users.length > 0 && (
          <>
            <select
              value={submittedBy}
              onChange={(e) => setSubmittedBy(e.target.value)}
              aria-label="Filter Pengaju"
              className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none sm:col-span-2"
            >
              <option value="">Semua Pengaju</option>
              {users.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.namaLengkap?.trim() || u.username} ({u.username})
                </option>
              ))}
            </select>
            <select
              value={decidedBy}
              onChange={(e) => setDecidedBy(e.target.value)}
              aria-label="Filter Penyetuju"
              className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none sm:col-span-2"
            >
              <option value="">Semua Penyetuju</option>
              {users.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.namaLengkap?.trim() || u.username} ({u.username})
                </option>
              ))}
            </select>
          </>
        )}
      </form>

      <div className="overflow-x-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        {activeTab === "riwayat" ? (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] text-xs uppercase text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Dokumen</th>
                <th className="px-4 py-3">Domain</th>
                <th className="px-4 py-3">Aksi</th>
                <th className="px-4 py-3">Pelaku</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {(items as PersetujuanHistoryItemView[]).length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Belum ada riwayat persetujuan.
                  </td>
                </tr>
              ) : (
                (items as PersetujuanHistoryItemView[]).map((h) => (
                  <tr key={h.id} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[#98989D]">
                      {formatDateTime(h.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={getApprovalDocumentHref(
                          h.documentType,
                          h.documentId
                        )}
                        className="font-mono font-medium text-[#00E5FF] hover:underline"
                      >
                        {h.documentNumber}
                      </Link>
                      <div className="text-xs text-[#98989D]">
                        {APPROVAL_DOC_TYPE_LABELS[h.documentType]} · Siklus #
                        {h.cycleNumber}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {APPROVAL_DOMAIN_LABELS[h.domain]}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-white">
                      {APPROVAL_ACTION_LABELS[h.action]}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      {h.actorName}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      {h.note ?? "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] text-xs uppercase text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Dokumen</th>
                <th className="px-4 py-3">Domain / Gudang</th>
                <th className="px-4 py-3">Diajukan</th>
                <th className="px-4 py-3">Nilai / Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {(items as PersetujuanRequestListItem[]).length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Tidak ada permintaan persetujuan pada daftar ini.
                  </td>
                </tr>
              ) : (
                (items as PersetujuanRequestListItem[]).map((r) => (
                  <tr key={r.id} className="hover:bg-[#252525]/60">
                    <td className="px-4 py-3">
                      <div className="font-mono font-medium text-white">
                        {r.documentNumber}
                      </div>
                      <div className="text-xs text-[#98989D]">
                        {APPROVAL_DOC_TYPE_LABELS[r.documentType as ApprovalDocumentType]}{" "}
                        · Siklus #{r.cycleNumber}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      <div>{APPROVAL_DOMAIN_LABELS[r.domain]}</div>
                      {r.gudangNama && (
                        <div className="text-[#98989D]">
                          {r.gudangKode} — {r.gudangNama}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#E5E5EA]">
                      <div>{r.submittedByName}</div>
                      <div className="text-[#98989D]">
                        {formatDateTime(r.submittedAt)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${APPROVAL_STATUS_BADGE_CLASSES[r.status]}`}
                      >
                        {APPROVAL_STATUS_LABELS[r.status]}
                      </span>
                      {r.summaryAmountIdr && (
                        <div className="mt-1 font-mono text-xs text-[#E5E5EA]">
                          {formatIdrCurrency(r.summaryAmountIdr)}
                        </div>
                      )}
                      {r.decisionNote && (
                        <div className="mt-1 max-w-xs truncate text-xs text-[#98989D]">
                          {r.decisionNote}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openDetail(r.id)}
                        className="min-h-[36px] rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1.5 text-xs font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/20"
                      >
                        {activeTab === "menunggu" ? "Tinjau" : "Detail"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[#98989D]">
          <span>
            Menampilkan halaman {page} dari {totalPages} (total {total} data)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => void fetchList(page - 1)}
              className="rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-white disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => void fetchList(page + 1)}
              className="rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-white disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      )}

      {(detailLoading || selectedDetail) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Permintaan Persetujuan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 space-y-5">
            {detailLoading || !selectedDetail ? (
              <div className="py-12 text-center text-sm text-[#98989D]">
                Memuat pratinjau dokumen...
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-semibold text-white">
                        {selectedDetail.request.documentNumber}
                      </h2>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${APPROVAL_STATUS_BADGE_CLASSES[selectedDetail.request.status]}`}
                      >
                        {APPROVAL_STATUS_LABELS[selectedDetail.request.status]}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#98989D]">
                      {
                        APPROVAL_DOC_TYPE_LABELS[
                          selectedDetail.request.documentType
                        ]
                      }{" "}
                      · Diajukan oleh {selectedDetail.request.submittedByName}{" "}
                      pada {formatDateTime(selectedDetail.request.submittedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDetail(null)}
                    className="rounded-lg border border-[#2C2C2E] px-2.5 py-1 text-xs text-[#98989D] hover:text-white"
                  >
                    Tutup
                  </button>
                </div>

                {selectedDetail.preview && (
                  <div className="space-y-3 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-white">
                        {selectedDetail.preview.gudangLabel}
                      </span>
                      <Link
                        href={selectedDetail.preview.documentHref}
                        className="text-[#00E5FF] hover:underline"
                      >
                        Buka Dokumen Lengkap &rarr;
                      </Link>
                    </div>
                    {selectedDetail.preview.subtitle && (
                      <div className="text-xs text-[#98989D]">
                        {selectedDetail.preview.subtitle}
                      </div>
                    )}
                    {selectedDetail.preview.notes && (
                      <div className="rounded-lg bg-[#1E1E1E] px-3 py-2 text-xs text-[#E5E5EA]">
                        Catatan: {selectedDetail.preview.notes}
                      </div>
                    )}
                    <div className="max-h-52 overflow-y-auto divide-y divide-[#2C2C2E] border-t border-[#2C2C2E]">
                      {selectedDetail.preview.lines.map((l, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-mono text-[#98989D]">
                              {l.kodeSku}
                            </span>{" "}
                            <span className="text-white">{l.namaBarang}</span>
                          </div>
                          <div className="text-right font-mono text-[#E5E5EA]">
                            <div>{l.quantityLabel}</div>
                            {l.amountLabel && (
                              <div className="text-[#98989D]">
                                {l.amountLabel}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    {selectedDetail.preview.totalLabel && (
                      <div className="border-t border-[#2C2C2E] pt-2 text-right text-xs font-semibold text-white">
                        {selectedDetail.preview.totalLabel}
                      </div>
                    )}
                  </div>
                )}

                {selectedDetail.permissions.selfApprovalBlockedReason && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
                    {selectedDetail.permissions.selfApprovalBlockedReason}
                  </div>
                )}

                {selectedDetail.request.status === "MENUNGGU" && (
                  <div className="space-y-3">
                    {actionMode && (
                      <div className="space-y-2 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4">
                        <label
                          htmlFor="decision-note"
                          className="block text-xs font-medium text-[#E5E5EA]"
                        >
                          {actionMode === "reject"
                            ? "Alasan Penolakan (wajib diisi)"
                            : "Catatan Persetujuan (opsional)"}
                        </label>
                        <textarea
                          id="decision-note"
                          rows={3}
                          value={actionNote}
                          onChange={(e) => setActionNote(e.target.value)}
                          placeholder={
                            actionMode === "reject"
                              ? "Jelaskan alasan penolakan agar pengaju dapat merevisi..."
                              : "Catatan tambahan (opsional)..."
                          }
                          className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setActionMode(null);
                              setActionNote("");
                            }}
                            className="rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-xs text-[#98989D]"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              actionMode === "approve"
                                ? void handleApprove()
                                : void handleReject()
                            }
                            className={`rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                              actionMode === "approve"
                                ? "bg-[#32D74B] text-[#121212]"
                                : "bg-[#FF453A] text-white"
                            }`}
                          >
                            {submitting
                              ? "Memproses..."
                              : actionMode === "approve"
                                ? "Konfirmasi Setujui"
                                : "Konfirmasi Tolak"}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap justify-end gap-2">
                      {selectedDetail.permissions.canWithdraw && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            void handleWithdraw(
                              selectedDetail.request.id,
                              selectedDetail.request.documentNumber
                            )
                          }
                          className="min-h-[40px] rounded-lg border border-amber-400/40 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/10"
                        >
                          Tarik Kembali
                        </button>
                      )}
                      {selectedDetail.permissions.canReject && !actionMode && (
                        <button
                          type="button"
                          onClick={() => setActionMode("reject")}
                          className="min-h-[40px] rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/15 px-4 py-2 text-xs font-semibold text-[#FF453A] hover:bg-[#FF453A]/25"
                        >
                          Tolak
                        </button>
                      )}
                      {selectedDetail.permissions.canApprove && !actionMode && (
                        <button
                          type="button"
                          onClick={() => setActionMode("approve")}
                          className="min-h-[40px] rounded-lg bg-[#32D74B] px-4 py-2 text-xs font-semibold text-[#121212] hover:bg-[#4AE062]"
                        >
                          Setujui
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {selectedDetail.history.length > 0 && (
                  <div className="space-y-2 border-t border-[#2C2C2E] pt-4">
                    <h3 className="text-xs font-semibold uppercase text-[#98989D]">
                      Riwayat Persetujuan Dokumen
                    </h3>
                    <ul className="space-y-2">
                      {selectedDetail.history.map((h) => (
                        <li
                          key={h.id}
                          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-white">
                              {APPROVAL_ACTION_LABELS[h.action]} (Siklus #
                              {h.cycleNumber}) · {h.actorName}
                            </span>
                            <span className="text-[#98989D]">
                              {formatDateTime(h.createdAt)}
                            </span>
                          </div>
                          {h.note && (
                            <div className="mt-1 text-[#98989D]">{h.note}</div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
