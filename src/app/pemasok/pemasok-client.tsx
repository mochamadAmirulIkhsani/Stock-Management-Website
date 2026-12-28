"use client";

import { useCallback, useEffect, useState } from "react";
import type { PemasokItem } from "@/lib/counterparties-constants";

interface PemasokClientProps {
  initialQuery?: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export function PemasokClient({
  initialQuery = "",
  canCreate,
  canEdit,
  canDelete,
}: PemasokClientProps) {
  const [items, setItems] = useState<PemasokItem[]>([]);
  const [q, setQ] = useState(initialQuery);
  const [archivedFilter, setArchivedFilter] = useState("false");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PemasokItem | null>(null);
  const [kodePemasok, setKodePemasok] = useState("");
  const [namaPemasok, setNamaPemasok] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [npwp, setNpwp] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const loadPemasok = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        archived: archivedFilter,
      });
      if (q.trim()) params.set("q", q.trim());

      const res = await fetch(`/api/pemasok?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat data pemasok.");
        return;
      }
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [page, archivedFilter, q]);

  useEffect(() => {
    void loadPemasok();
  }, [loadPemasok]);

  function openCreateModal() {
    setEditingItem(null);
    setKodePemasok("");
    setNamaPemasok("");
    setContactPerson("");
    setPhone("");
    setEmail("");
    setAddress("");
    setNpwp("");
    setPaymentTermsDays("");
    setNotes("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: PemasokItem) {
    setEditingItem(item);
    setKodePemasok(item.kodePemasok);
    setNamaPemasok(item.namaPemasok);
    setContactPerson(item.contactPerson ?? "");
    setPhone(item.phone ?? "");
    setEmail(item.email ?? "");
    setAddress(item.address ?? "");
    setNpwp(item.npwp ?? "");
    setPaymentTermsDays(
      item.paymentTermsDays !== null ? String(item.paymentTermsDays) : ""
    );
    setNotes(item.notes ?? "");
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        namaPemasok: namaPemasok.trim(),
        contactPerson: contactPerson.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        npwp: npwp.trim() || null,
        paymentTermsDays:
          paymentTermsDays.trim() === "" ? null : Number(paymentTermsDays),
        notes: notes.trim() || null,
      };

      if (editingItem) {
        payload.kodePemasok = kodePemasok.trim();
      } else if (kodePemasok.trim()) {
        payload.kodePemasok = kodePemasok.trim();
      }

      const url = editingItem
        ? `/api/pemasok/${editingItem.id}`
        : "/api/pemasok";
      const method = editingItem ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Gagal menyimpan data pemasok.");
        return;
      }
      setModalOpen(false);
      await loadPemasok();
    } catch {
      setFormError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleArchive(item: PemasokItem) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/pemasok/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: !item.isArchived }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status arsip pemasok.");
        return;
      }
      await loadPemasok();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(item: PemasokItem) {
    if (
      !window.confirm(
        `Hapus permanen pemasok "${item.namaPemasok}" (${item.kodePemasok})?`
      )
    ) {
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/pemasok/${item.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menghapus pemasok.");
        return;
      }
      await loadPemasok();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  const hasActions = canEdit || canDelete;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Daftar Pemasok</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola direktori pemasok, kontak PIC, NPWP, dan termin pembayaran.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            data-testid="add-pemasok-button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF]"
          >
            + Tambah Pemasok
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label
            htmlFor="pemasok-search"
            className="mb-1 block text-xs font-medium text-[#98989D]"
          >
            Cari Pemasok
          </label>
          <input
            id="pemasok-search"
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari kode, nama pemasok, PIC, telepon, atau email..."
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="pemasok-archived-filter"
            className="mb-1 block text-xs font-medium text-[#98989D]"
          >
            Status Arsip
          </label>
          <select
            id="pemasok-archived-filter"
            value={archivedFilter}
            onChange={(e) => {
              setArchivedFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="false">Aktif</option>
            <option value="true">Diarsipkan</option>
            <option value="all">Semua</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-[#FF453A]">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2C2C2E] bg-[#121212] text-xs uppercase text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Kode</th>
                <th className="px-4 py-3">Nama Pemasok</th>
                <th className="px-4 py-3">Kontak (PIC)</th>
                <th className="px-4 py-3">Termin</th>
                <th className="px-4 py-3">Status</th>
                {hasActions && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={hasActions ? 6 : 5}
                    className="px-4 py-10 text-center text-[#98989D]"
                  >
                    Memuat data pemasok...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={hasActions ? 6 : 5}
                    className="px-4 py-10 text-center text-[#98989D]"
                  >
                    Belum ada data pemasok yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[#252525]"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#00E5FF]">
                      {item.kodePemasok}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">
                        {item.namaPemasok}
                      </div>
                      {item.address && (
                        <div className="mt-0.5 line-clamp-1 text-xs text-[#98989D]">
                          {item.address}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#98989D]">
                      {item.contactPerson && (
                        <div className="text-white">{item.contactPerson}</div>
                      )}
                      {item.phone && <div>{item.phone}</div>}
                      {item.email && <div>{item.email}</div>}
                      {!item.contactPerson && !item.phone && !item.email && (
                        <span>—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-white">
                      {item.paymentTermsDays !== null
                        ? `${item.paymentTermsDays} hari`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {item.isArchived ? (
                        <span className="inline-flex rounded-full bg-[#252525] px-2.5 py-0.5 text-xs font-medium text-[#98989D]">
                          Diarsipkan
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-[#32D74B]/15 px-2.5 py-0.5 text-xs font-medium text-[#32D74B]">
                          Aktif
                        </span>
                      )}
                    </td>
                    {hasActions && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => openEditModal(item)}
                                className="rounded-md border border-[#2C2C2E] bg-[#121212] px-2.5 py-1 text-xs font-medium text-white hover:border-[#00E5FF]/50 hover:bg-[#252525]"
                              >
                                Ubah
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleToggleArchive(item)}
                                className="rounded-md border border-[#2C2C2E] bg-[#121212] px-2.5 py-1 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
                              >
                                {item.isArchived ? "Aktifkan" : "Arsipkan"}
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleDelete(item)}
                              className="rounded-md border border-[#FF453A]/30 bg-[#3A1C1C]/40 px-2.5 py-1 text-xs font-medium text-[#FF453A] hover:bg-[#3A1C1C]"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#2C2C2E] bg-[#121212] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Total <strong className="text-white">{total}</strong> pemasok
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-[#2C2C2E] px-2.5 py-1 text-white hover:bg-[#252525] disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <span className="font-mono">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-[#2C2C2E] px-2.5 py-1 text-white hover:bg-[#252525] disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingItem ? "Ubah Pemasok" : "Tambah Pemasok"}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-white">
              {editingItem ? "Ubah Pemasok" : "Tambah Pemasok"}
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              {editingItem
                ? "Perbarui informasi kontak, NPWP, atau termin pembayaran pemasok."
                : "Kosongkan Kode Pemasok untuk penomoran otomatis (SUP) atau masukkan kode kustom."}
            </p>

            <form className="mt-4 space-y-3" onSubmit={handleSave}>
              {formError && (
                <div className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-3 py-2 text-xs text-[#FF453A]">
                  {formError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pemasok-kode"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Kode Pemasok {editingItem ? "*" : "(Opsional)"}
                  </label>
                  <input
                    id="pemasok-kode"
                    type="text"
                    required={Boolean(editingItem)}
                    value={kodePemasok}
                    onChange={(e) => setKodePemasok(e.target.value)}
                    placeholder="Otomatis (SUP-0001)"
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pemasok-terms"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Termin Pembayaran (Hari)
                  </label>
                  <input
                    id="pemasok-terms"
                    type="number"
                    min="0"
                    step="1"
                    value={paymentTermsDays}
                    onChange={(e) => setPaymentTermsDays(e.target.value)}
                    placeholder="Contoh: 30"
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pemasok-nama"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Nama Pemasok <span className="text-[#FF453A]">*</span>
                </label>
                <input
                  id="pemasok-nama"
                  type="text"
                  required
                  value={namaPemasok}
                  onChange={(e) => setNamaPemasok(e.target.value)}
                  placeholder="Contoh: PT Sumber Makmur"
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pemasok-pic"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Nama Kontak (PIC)
                  </label>
                  <input
                    id="pemasok-pic"
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pemasok-phone"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Telepon
                  </label>
                  <input
                    id="pemasok-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pemasok-email"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Email
                  </label>
                  <input
                    id="pemasok-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pemasok-npwp"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    NPWP
                  </label>
                  <input
                    id="pemasok-npwp"
                    type="text"
                    value={npwp}
                    onChange={(e) => setNpwp(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pemasok-address"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Alamat
                </label>
                <textarea
                  id="pemasok-address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="pemasok-notes"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Catatan
                </label>
                <textarea
                  id="pemasok-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-4 py-2 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-xs font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
                >
                  {submitting ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
