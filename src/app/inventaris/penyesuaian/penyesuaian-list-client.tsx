"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  PENYESUAIAN_STATUSES,
  PENYESUAIAN_STATUS_META,
  type PenyesuaianListItem,
} from "@/lib/penyesuaian-stok-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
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
  warehouses: WarehouseOption[];
  reasons: ReasonOption[];
  barangOptions: BarangOption[];
  canCreate: boolean;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PenyesuaianListClient({
  warehouses,
  reasons,
  barangOptions,
  canCreate,
}: Props) {
  const router = useRouter();
  const defaultWarehouseId =
    warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? 0;

  const [items, setItems] = useState<PenyesuaianListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [gudangFilter, setGudangFilter] = useState("");

  // Create Draft modal state
  const [showCreate, setShowCreate] = useState(false);
  const [formGudangId, setFormGudangId] = useState(String(defaultWarehouseId || ""));
  const [formReasonId, setFormReasonId] = useState(String(reasons[0]?.id ?? ""));
  const [formNote, setFormNote] = useState("");
  const [formLines, setFormLines] = useState<DraftLineInput[]>([
    { barangId: "", quantityDelta: "", note: "" },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "20");
      if (q.trim()) params.set("q", q.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (gudangFilter) params.set("gudangId", gudangFilter);

      const res = await fetch(`/api/penyesuaian-stok?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat daftar Penyesuaian Stok.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Terjadi kesalahan jaringan saat memuat data.");
    } finally {
      setLoading(false);
    }
  }, [page, q, statusFilter, gudangFilter]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  function addLine() {
    setFormLines((prev) => [
      ...prev,
      { barangId: "", quantityDelta: "", note: "" },
    ]);
  }

  function removeLine(index: number) {
    setFormLines((prev) => prev.filter((_, idx) => idx !== index));
  }

  function updateLine(index: number, patch: Partial<DraftLineInput>) {
    setFormLines((prev) =>
      prev.map((line, idx) => (idx === index ? { ...line, ...patch } : line))
    );
  }

  async function handleCreateDraft(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const payload = {
        gudangId: Number(formGudangId),
        reasonId: Number(formReasonId),
        note: formNote,
        items: formLines.map((l) => ({
          barangId: Number(l.barangId),
          quantityDelta: l.quantityDelta.trim(),
          note: l.note.trim() || null,
        })),
      };

      const res = await fetch("/api/penyesuaian-stok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Gagal menyimpan Draft Penyesuaian Stok.");
        return;
      }

      setShowCreate(false);
      router.push(`/inventaris/penyesuaian/${data.item.id}`);
    } catch {
      setFormError("Terjadi kesalahan jaringan saat menyimpan Draft.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Penyesuaian Stok
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Dokumen penyesuaian stok multi-baris dengan alasan terstruktur,
            Nomor Dokumen otomatis, dan VOID atomik.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowCreate(true);
            }}
            className="inline-flex items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#33ECFF]"
          >
            + Buat Penyesuaian Stok
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-3">
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
          placeholder="Cari Nomor Dokumen atau catatan..."
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Status</option>
          {PENYESUAIAN_STATUSES.map((st) => (
            <option key={st} value={st}>
              {PENYESUAIAN_STATUS_META[st].label}
            </option>
          ))}
        </select>
        <select
          value={gudangFilter}
          onChange={(e) => {
            setPage(1);
            setGudangFilter(e.target.value);
          }}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="">Semua Gudang</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.kodeGudang} — {w.namaGudang}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
          <thead className="bg-[#161618] text-left text-xs uppercase tracking-wider text-[#98989D]">
            <tr>
              <th className="px-4 py-3">Nomor Dokumen</th>
              <th className="px-4 py-3">Gudang</th>
              <th className="px-4 py-3">Alasan</th>
              <th className="px-4 py-3">Baris</th>
              <th className="px-4 py-3">Catatan</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Dibuat</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2C2C2E]">
            {loading ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-[#98989D]"
                >
                  Memuat daftar Penyesuaian Stok...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-[#98989D]"
                >
                  Belum ada dokumen Penyesuaian Stok.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const statusMeta = PENYESUAIAN_STATUS_META[item.status];
                return (
                  <tr
                    key={item.id}
                    className="transition hover:bg-[#252525]"
                  >
                    <td className="px-4 py-3 font-mono font-medium">
                      <Link
                        href={`/inventaris/penyesuaian/${item.id}`}
                        className="text-[#00E5FF] hover:underline"
                      >
                        {item.documentNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-white">
                      {item.gudangNama}
                      <span className="ml-1.5 text-xs text-[#98989D]">
                        ({item.gudangKode})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-white">{item.reasonName}</td>
                    <td className="px-4 py-3 text-white">{item.lineCount}</td>
                    <td className="max-w-xs truncate px-4 py-3 text-[#98989D]">
                      {item.note}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      <div>{formatDateTime(item.createdAt)}</div>
                      <div>oleh {item.createdByUsername}</div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-[#98989D]">
        <span>Total {total} dokumen</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-white disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span>
            Halaman {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-white disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      </div>

      {/* Create Draft Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
            <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-4">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Buat Draft Penyesuaian Stok
                </h2>
                <p className="text-xs text-[#98989D]">
                  Nomor Dokumen ADJ diterbitkan otomatis saat Draft disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg px-2 py-1 text-sm text-[#98989D] hover:bg-[#252525] hover:text-white"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleCreateDraft} className="mt-4 space-y-4">
              {formError && (
                <div className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3 py-2 text-sm text-[#FF453A]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#98989D]">
                    Gudang *
                  </label>
                  <select
                    required
                    value={formGudangId}
                    onChange={(e) => setFormGudangId(e.target.value)}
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
                  <label className="mb-1 block text-xs font-medium text-[#98989D]">
                    Alasan Penyesuaian *
                  </label>
                  <select
                    required
                    value={formReasonId}
                    onChange={(e) => setFormReasonId(e.target.value)}
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  >
                    <option value="">Pilih Alasan</option>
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
                  Catatan Dokumen (Wajib) *
                </label>
                <textarea
                  required
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="Jelaskan alasan dan konteks penyesuaian stok..."
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[#98989D]">
                    Baris Barang (gunakan nilai positif untuk penambahan, negatif untuk pengurangan) *
                  </label>
                  <button
                    type="button"
                    onClick={addLine}
                    className="rounded-lg border border-[#00E5FF]/40 px-2.5 py-1 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10"
                  >
                    + Tambah Baris
                  </button>
                </div>

                {formLines.map((line, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-5">
                      <select
                        required
                        value={line.barangId}
                        onChange={(e) =>
                          updateLine(index, { barangId: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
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
                          updateLine(index, { quantityDelta: e.target.value })
                        }
                        placeholder="Delta (cth: +5 atau -2)"
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        value={line.note}
                        onChange={(e) =>
                          updateLine(index, { note: e.target.value })
                        }
                        placeholder="Catatan baris (opsional)"
                        className="w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-2.5 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-end sm:col-span-1">
                      {formLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeLine(index)}
                          className="rounded px-2 py-1 text-xs text-[#FF453A] hover:bg-[#FF453A]/10"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#2C2C2E] pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:bg-[#252525] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {submitting ? "Menyimpan..." : "Simpan sebagai Draft"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
