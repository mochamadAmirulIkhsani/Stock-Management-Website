"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type {
  CapacityStatus,
  CapacityUtilizationMetric,
  GudangSettings,
} from "@/lib/gudang-constants";

export interface SerializedGudangItem {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  alamat: string | null;
  kapasitasMaksUnit: string | null;
  kapasitasMaksSlot: number | null;
  isDefault: boolean;
  isArchived: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  stockedItemCount: number;
  totalUnits: string;
  occupiedSlots: number;
  registeredSlots: number;
  zonaCount: number;
  lokasiCount: number;
  unitUtilization: CapacityUtilizationMetric;
  slotUtilization: CapacityUtilizationMetric;
  overallCapacityStatus: CapacityStatus;
}

interface GudangClientProps {
  initialItems: SerializedGudangItem[];
  settings: GudangSettings;
  canManage: boolean;
}

function capacityBadge(status: CapacityStatus, pct: number | null) {
  if (status === "UNCONFIGURED" || pct === null) {
    return (
      <span className="inline-flex rounded-full border border-[#2C2C2E] bg-[#121212] px-2.5 py-0.5 text-xs text-[#98989D]">
        Belum diatur
      </span>
    );
  }
  if (status === "RED") {
    return (
      <span className="inline-flex rounded-full border border-[#FF453A]/40 bg-[#FF453A]/15 px-2.5 py-0.5 text-xs font-medium text-[#FF453A]">
        {pct.toFixed(1)}% (Penuh)
      </span>
    );
  }
  if (status === "AMBER") {
    return (
      <span className="inline-flex rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
        {pct.toFixed(1)}% (Hampir Penuh)
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-xs font-medium text-[#32D74B]">
      {pct.toFixed(1)}%
    </span>
  );
}

export function GudangClient({
  initialItems,
  settings,
  canManage,
}: GudangClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<SerializedGudangItem[]>(initialItems);
  const [search, setSearch] = useState("");
  const [archivedFilter, setArchivedFilter] = useState<"false" | "true" | "all">(
    "false"
  );
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SerializedGudangItem | null>(null);
  const [kodeGudang, setKodeGudang] = useState("");
  const [namaGudang, setNamaGudang] = useState("");
  const [alamat, setAlamat] = useState("");
  const [kapasitasMaksUnit, setKapasitasMaksUnit] = useState("");
  const [kapasitasMaksSlot, setKapasitasMaksSlot] = useState("");
  const [notes, setNotes] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function refreshList() {
    const res = await fetch("/api/gudang?archived=all", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setItems(data.items ?? []);
    }
    router.refresh();
  }

  function openCreateModal() {
    setEditing(null);
    setKodeGudang("");
    setNamaGudang("");
    setAlamat("");
    setKapasitasMaksUnit("");
    setKapasitasMaksSlot("");
    setNotes("");
    setIsDefault(false);
    setError(null);
    setModalOpen(true);
  }

  function openEditModal(item: SerializedGudangItem) {
    setEditing(item);
    setKodeGudang(item.kodeGudang);
    setNamaGudang(item.namaGudang);
    setAlamat(item.alamat ?? "");
    setKapasitasMaksUnit(item.kapasitasMaksUnit ?? "");
    setKapasitasMaksSlot(
      item.kapasitasMaksSlot !== null ? String(item.kapasitasMaksSlot) : ""
    );
    setNotes(item.notes ?? "");
    setIsDefault(item.isDefault);
    setError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const payload: Record<string, unknown> = {
        kodeGudang: kodeGudang.trim(),
        namaGudang: namaGudang.trim(),
        alamat: alamat.trim() || null,
        kapasitasMaksUnit: kapasitasMaksUnit.trim() || null,
        kapasitasMaksSlot: kapasitasMaksSlot.trim()
          ? Number(kapasitasMaksSlot.trim())
          : null,
        notes: notes.trim() || null,
      };
      if (!editing || (isDefault && !editing.isDefault)) {
        payload.isDefault = isDefault;
      }

      const url = editing ? `/api/gudang/${editing.id}` : "/api/gudang";
      const method = editing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan data gudang.");
        return;
      }

      setModalOpen(false);
      setSuccess(
        editing
          ? `Gudang ${data.item.namaGudang} berhasil diperbarui.`
          : `Gudang ${data.item.namaGudang} berhasil ditambahkan.`
      );
      await refreshList();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSetDefault(item: SerializedGudangItem) {
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/gudang/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menetapkan gudang default.");
        return;
      }
      setSuccess(`${item.namaGudang} ditetapkan sebagai Gudang default.`);
      await refreshList();
    } catch {
      setError("Gagal terhubung ke server.");
    }
  }

  async function handleToggleArchive(item: SerializedGudangItem) {
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/gudang/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isArchived: !item.isArchived }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status arsip gudang.");
        return;
      }
      setSuccess(
        item.isArchived
          ? `Gudang ${item.namaGudang} berhasil dipulihkan.`
          : `Gudang ${item.namaGudang} berhasil diarsipkan.`
      );
      await refreshList();
    } catch {
      setError("Gagal terhubung ke server.");
    }
  }

  async function handleDelete(item: SerializedGudangItem) {
    if (!window.confirm(`Hapus permanen Gudang "${item.namaGudang}"?`)) {
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/gudang/${item.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menghapus gudang.");
        return;
      }
      setSuccess(`Gudang ${item.namaGudang} berhasil dihapus.`);
      await refreshList();
    } catch {
      setError("Gagal terhubung ke server.");
    }
  }

  const filtered = items.filter((item) => {
    if (archivedFilter === "false" && item.isArchived) return false;
    if (archivedFilter === "true" && !item.isArchived) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      item.kodeGudang.toLowerCase().includes(q) ||
      item.namaGudang.toLowerCase().includes(q) ||
      (item.alamat ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Daftar Gudang</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola fasilitas penyimpanan, gudang default, serta pantau kapasitas
            unit &amp; lokasi (ambang peringatan {settings.capacityWarningAmberPct}
            % / {settings.capacityWarningRedPct}%).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/gudang/zona-lokasi"
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#252525]"
          >
            Zona &amp; Lokasi
          </Link>
          <Link
            href="/gudang/kapasitas"
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#252525]"
          >
            Kapasitas Gudang
          </Link>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[40px] items-center rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF]"
            >
              + Tambah Gudang
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="rounded-lg border border-[#32D74B]/40 bg-[#1E1E1E] px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari kode, nama, atau alamat gudang..."
          className="min-h-[40px] w-full max-w-sm rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
        />
        <select
          aria-label="Filter status gudang"
          value={archivedFilter}
          onChange={(e) =>
            setArchivedFilter(e.target.value as "false" | "true" | "all")
          }
          className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="false">Gudang Aktif</option>
          <option value="true">Gudang Diarsipkan</option>
          <option value="all">Semua Gudang</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
          <thead className="bg-[#181818] text-xs uppercase tracking-wider text-[#98989D]">
            <tr>
              <th className="px-4 py-3">Kode &amp; Nama Gudang</th>
              <th className="px-4 py-3">Alamat</th>
              <th className="px-4 py-3">Stok &amp; Lokasi</th>
              <th className="px-4 py-3">Utilisasi Unit</th>
              <th className="px-4 py-3">Utilisasi Lokasi</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2C2C2E]">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={canManage ? 7 : 6}
                  className="px-4 py-8 text-center text-[#98989D]"
                >
                  Tidak ada data gudang yang cocok.
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr key={item.id} className="hover:bg-[#252525]/60">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#00E5FF]">
                        {item.kodeGudang}
                      </span>
                      {item.isDefault && (
                        <span className="rounded-full bg-[#00E5FF]/15 px-2 py-0.5 text-[11px] font-medium text-[#00E5FF]">
                          Default
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-medium text-white">
                      {item.namaGudang}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[#98989D]">
                    {item.alamat ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#98989D]">
                    <div className="text-white">
                      {item.stockedItemCount} Barang ({item.totalUnits} unit)
                    </div>
                    <div>
                      {item.zonaCount} Zona · {item.occupiedSlots}/
                      {item.registeredSlots} Lokasi terisi
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {capacityBadge(
                      item.unitUtilization.status,
                      item.unitUtilization.pct
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {capacityBadge(
                      item.slotUtilization.status,
                      item.slotUtilization.pct
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {item.isArchived ? (
                      <span className="rounded-full border border-[#2C2C2E] bg-[#121212] px-2.5 py-0.5 text-xs text-[#98989D]">
                        Diarsipkan
                      </span>
                    ) : (
                      <span className="rounded-full border border-[#32D74B]/40 bg-[#32D74B]/10 px-2.5 py-0.5 text-xs text-[#32D74B]">
                        Aktif
                      </span>
                    )}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="rounded-md border border-[#2C2C2E] px-2.5 py-1 text-xs text-white hover:bg-[#252525]"
                        >
                          Ubah
                        </button>
                        {!item.isDefault && !item.isArchived && (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(item)}
                            className="rounded-md border border-[#00E5FF]/40 px-2.5 py-1 text-xs text-[#00E5FF] hover:bg-[#00E5FF]/10"
                          >
                            Jadikan Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleArchive(item)}
                          className="rounded-md border border-amber-400/40 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/10"
                        >
                          {item.isArchived ? "Pulihkan" : "Arsipkan"}
                        </button>
                        {!item.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            className="rounded-md border border-[#FF453A]/40 px-2.5 py-1 text-xs text-[#FF453A] hover:bg-[#FF453A]/10"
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
            <h2 className="text-lg font-semibold text-white">
              {editing ? "Ubah Gudang" : "Tambah Gudang Baru"}
            </h2>
            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#98989D]">
                    Kode Gudang *
                  </label>
                  <input
                    required
                    value={kodeGudang}
                    onChange={(e) => setKodeGudang(e.target.value)}
                    placeholder="GDG-TIMUR"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98989D]">
                    Nama Gudang *
                  </label>
                  <input
                    required
                    value={namaGudang}
                    onChange={(e) => setNamaGudang(e.target.value)}
                    placeholder="Gudang Timur"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#98989D]">
                  Alamat (Opsional)
                </label>
                <input
                  value={alamat}
                  onChange={(e) => setAlamat(e.target.value)}
                  placeholder="Jl. Industri No. 12"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#98989D]">
                    Kapasitas Maks. Unit (Opsional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={kapasitasMaksUnit}
                    onChange={(e) => setKapasitasMaksUnit(e.target.value)}
                    placeholder="Contoh: 5000"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98989D]">
                    Kapasitas Maks. Lokasi (Opsional)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={kapasitasMaksSlot}
                    onChange={(e) => setKapasitasMaksSlot(e.target.value)}
                    placeholder="Contoh: 50"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#98989D]">
                  Catatan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              {(!editing || (!editing.isDefault && !editing.isArchived)) && (
                <label className="flex items-center gap-2 text-sm text-white">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-[#2C2C2E] bg-[#121212]"
                  />
                  Tetapkan sebagai Gudang default
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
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
