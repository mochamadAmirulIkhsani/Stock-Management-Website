"use client";

import { useCallback, useEffect, useState } from "react";
import {
  TIPE_PELANGGAN_LABELS,
  TIPE_PELANGGAN_VALUES,
  type PelangganItem,
} from "@/lib/counterparties-constants";
import { PelangganRiwayatDrawer } from "./pelanggan-riwayat-drawer";

interface PelangganClientProps {
  initialQuery?: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export function PelangganClient({
  initialQuery = "",
  canCreate,
  canEdit,
  canDelete,
}: PelangganClientProps) {
  const [items, setItems] = useState<PelangganItem[]>([]);
  const [q, setQ] = useState(initialQuery);
  const [tipeFilter, setTipeFilter] = useState("");
  const [archivedFilter, setArchivedFilter] = useState("false");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PelangganItem | null>(null);
  const [kodePelanggan, setKodePelanggan] = useState("");
  const [namaPelanggan, setNamaPelanggan] = useState("");
  const [tipePelanggan, setTipePelanggan] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [npwp, setNpwp] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [riwayatPelanggan, setRiwayatPelanggan] =
    useState<PelangganItem | null>(null);

  const loadPelanggan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        archived: archivedFilter,
      });
      if (q.trim()) params.set("q", q.trim());
      if (tipeFilter) params.set("tipePelanggan", tipeFilter);

      const res = await fetch(`/api/pelanggan?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat data pelanggan.");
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
  }, [page, tipeFilter, archivedFilter, q]);

  useEffect(() => {
    void loadPelanggan();
  }, [loadPelanggan]);

  function openCreateModal() {
    setEditingItem(null);
    setKodePelanggan("");
    setNamaPelanggan("");
    setTipePelanggan("");
    setContactPerson("");
    setPhone("");
    setEmail("");
    setAddress("");
    setNpwp("");
    setNotes("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: PelangganItem) {
    setEditingItem(item);
    setKodePelanggan(item.kodePelanggan);
    setNamaPelanggan(item.namaPelanggan);
    setTipePelanggan(item.tipePelanggan ?? "");
    setContactPerson(item.contactPerson ?? "");
    setPhone(item.phone ?? "");
    setEmail(item.email ?? "");
    setAddress(item.address ?? "");
    setNpwp(item.npwp ?? "");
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
        namaPelanggan: namaPelanggan.trim(),
        tipePelanggan: tipePelanggan || null,
        contactPerson: contactPerson.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        npwp: npwp.trim() || null,
        notes: notes.trim() || null,
      };

      if (editingItem) {
        payload.kodePelanggan = kodePelanggan.trim();
      } else if (kodePelanggan.trim()) {
        payload.kodePelanggan = kodePelanggan.trim();
      }

      const url = editingItem
        ? `/api/pelanggan/${editingItem.id}`
        : "/api/pelanggan";
      const method = editingItem ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Gagal menyimpan data pelanggan.");
        return;
      }
      setModalOpen(false);
      await loadPelanggan();
    } catch {
      setFormError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleArchive(item: PelangganItem) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/pelanggan/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: !item.isArchived }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status arsip pelanggan.");
        return;
      }
      await loadPelanggan();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(item: PelangganItem) {
    if (
      !window.confirm(
        `Hapus permanen pelanggan "${item.namaPelanggan}" (${item.kodePelanggan})?`
      )
    ) {
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/pelanggan/${item.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menghapus pelanggan.");
        return;
      }
      await loadPelanggan();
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
          <h1 className="text-2xl font-bold text-white">Daftar Pelanggan</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola direktori pelanggan, tipe pelanggan, kontak PIC, dan alamat pengiriman.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            data-testid="add-pelanggan-button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF]"
          >
            + Tambah Pelanggan
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label
            htmlFor="pelanggan-search"
            className="mb-1 block text-xs font-medium text-[#98989D]"
          >
            Cari Pelanggan
          </label>
          <input
            id="pelanggan-search"
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari kode, nama pelanggan, PIC, telepon, atau email..."
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="pelanggan-tipe-filter"
            className="mb-1 block text-xs font-medium text-[#98989D]"
          >
            Tipe Pelanggan
          </label>
          <select
            id="pelanggan-tipe-filter"
            value={tipeFilter}
            onChange={(e) => {
              setTipeFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Tipe</option>
            {TIPE_PELANGGAN_VALUES.map((tipe) => (
              <option key={tipe} value={tipe}>
                {TIPE_PELANGGAN_LABELS[tipe]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="pelanggan-archived-filter"
            className="mb-1 block text-xs font-medium text-[#98989D]"
          >
            Status Arsip
          </label>
          <select
            id="pelanggan-archived-filter"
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
                <th className="px-4 py-3">Nama Pelanggan</th>
                <th className="px-4 py-3">Tipe</th>
                <th className="px-4 py-3">Kontak (PIC)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-[#98989D]"
                  >
                    Memuat data pelanggan...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-[#98989D]"
                  >
                    Belum ada data pelanggan yang sesuai filter.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[#252525]"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#00E5FF]">
                      {item.kodePelanggan}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">
                        {item.namaPelanggan}
                      </div>
                      {item.address && (
                        <div className="mt-0.5 line-clamp-1 text-xs text-[#98989D]">
                          {item.address}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {item.tipePelanggan ? (
                        <span className="inline-flex rounded-full border border-[#2C2C2E] bg-[#121212] px-2.5 py-0.5 text-xs font-medium text-[#00E5FF]">
                          {TIPE_PELANGGAN_LABELS[item.tipePelanggan]}
                        </span>
                      ) : (
                        <span className="text-xs text-[#98989D]">—</span>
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
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setRiwayatPelanggan(item)}
                          className="rounded-md border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2.5 py-1 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
                        >
                          Riwayat
                        </button>
                        {hasActions && canEdit && (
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
                        {hasActions && canDelete && (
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
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#2C2C2E] bg-[#121212] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Total <strong className="text-white">{total}</strong> pelanggan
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
          aria-label={editingItem ? "Ubah Pelanggan" : "Tambah Pelanggan"}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-white">
              {editingItem ? "Ubah Pelanggan" : "Tambah Pelanggan"}
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              {editingItem
                ? "Perbarui informasi kontak, tipe pelanggan, atau alamat."
                : "Kosongkan Kode Pelanggan untuk penomoran otomatis (CUS) atau masukkan kode kustom."}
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
                    htmlFor="pelanggan-kode"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Kode Pelanggan {editingItem ? "*" : "(Opsional)"}
                  </label>
                  <input
                    id="pelanggan-kode"
                    type="text"
                    required={Boolean(editingItem)}
                    value={kodePelanggan}
                    onChange={(e) => setKodePelanggan(e.target.value)}
                    placeholder="Otomatis (CUS-0001)"
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pelanggan-tipe"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Tipe Pelanggan
                  </label>
                  <select
                    id="pelanggan-tipe"
                    value={tipePelanggan}
                    onChange={(e) => setTipePelanggan(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  >
                    <option value="">Tanpa Tipe</option>
                    {TIPE_PELANGGAN_VALUES.map((tipe) => (
                      <option key={tipe} value={tipe}>
                        {TIPE_PELANGGAN_LABELS[tipe]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="pelanggan-nama"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Nama Pelanggan <span className="text-[#FF453A]">*</span>
                </label>
                <input
                  id="pelanggan-nama"
                  type="text"
                  required
                  value={namaPelanggan}
                  onChange={(e) => setNamaPelanggan(e.target.value)}
                  placeholder="Contoh: Toko Sinar Terang"
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pelanggan-pic"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Nama Kontak (PIC)
                  </label>
                  <input
                    id="pelanggan-pic"
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pelanggan-phone"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Telepon
                  </label>
                  <input
                    id="pelanggan-phone"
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
                    htmlFor="pelanggan-email"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    Email
                  </label>
                  <input
                    id="pelanggan-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pelanggan-npwp"
                    className="block text-xs font-medium text-[#98989D]"
                  >
                    NPWP
                  </label>
                  <input
                    id="pelanggan-npwp"
                    type="text"
                    value={npwp}
                    onChange={(e) => setNpwp(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pelanggan-address"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Alamat
                </label>
                <textarea
                  id="pelanggan-address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="pelanggan-notes"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Catatan
                </label>
                <textarea
                  id="pelanggan-notes"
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

      {riwayatPelanggan && (
        <PelangganRiwayatDrawer
          pelangganId={riwayatPelanggan.id}
          pelangganKode={riwayatPelanggan.kodePelanggan}
          pelangganNama={riwayatPelanggan.namaPelanggan}
          onClose={() => setRiwayatPelanggan(null)}
        />
      )}
    </div>
  );
}
