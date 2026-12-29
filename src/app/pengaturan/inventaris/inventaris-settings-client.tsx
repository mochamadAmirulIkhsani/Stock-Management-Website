"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

interface ReasonItem {
  id: number;
  code: string;
  name: string;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
}

interface InventarisSettingsClientProps {
  initialReasons: ReasonItem[];
  canManage: boolean;
}

export function InventarisSettingsClient({
  initialReasons,
  canManage,
}: InventarisSettingsClientProps) {
  const router = useRouter();
  const [reasons, setReasons] = useState<ReasonItem[]>(initialReasons);
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function reloadReasons() {
    const res = await fetch("/api/pengaturan/inventaris", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setReasons(data.items ?? []);
    }
    router.refresh();
  }

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pengaturan/inventaris", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          code: newCode.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menambah alasan penyesuaian.");
        return;
      }
      setNewName("");
      setNewCode("");
      setSuccess(`Alasan "${data.item.name}" berhasil ditambahkan.`);
      await reloadReasons();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRename(id: number) {
    setError(null);
    setSuccess(null);
    const res = await fetch(`/api/pengaturan/inventaris/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: editingName.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal mengubah alasan penyesuaian.");
      return;
    }
    setEditingId(null);
    setEditingName("");
    setSuccess("Nama alasan berhasil diperbarui.");
    await reloadReasons();
  }

  async function handleToggleActive(reason: ReasonItem) {
    setError(null);
    setSuccess(null);
    const res = await fetch(`/api/pengaturan/inventaris/${reason.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: !reason.isActive }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal mengubah status alasan.");
      return;
    }
    setSuccess(
      reason.isActive
        ? `Alasan "${reason.name}" dinonaktifkan.`
        : `Alasan "${reason.name}" diaktifkan.`
    );
    await reloadReasons();
  }

  async function handleDelete(reason: ReasonItem) {
    if (!window.confirm(`Hapus alasan kustom "${reason.name}"?`)) return;
    setError(null);
    setSuccess(null);
    const res = await fetch(`/api/pengaturan/inventaris/${reason.id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menghapus alasan.");
      return;
    }
    setSuccess(`Alasan "${reason.name}" berhasil dihapus.`);
    await reloadReasons();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          Pengaturan Inventaris
        </h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Kelola katalog alasan Penyesuaian Stok. Enam alasan bawaan sistem
          terkunci dan selalu aktif; Anda dapat menambah, mengubah nama, atau
          menonaktifkan alasan kustom sesuai kebutuhan operasional.
        </p>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Anda hanya memiliki akses lihat. Hubungi administrator yang memiliki
          hak akses pengaturan untuk mengubah katalog alasan penyesuaian.
        </div>
      )}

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
          className="rounded-lg border border-[#32D74B]/40 bg-[#121212] px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      {canManage && (
        <form
          onSubmit={handleAdd}
          className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5"
        >
          <h2 className="text-sm font-semibold text-white">
            Tambah Alasan Penyesuaian Kustom
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama alasan (cth: Sampel Promosi)"
              className="min-h-[42px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none sm:col-span-2"
            />
            <input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="Kode (opsional)"
              className="min-h-[42px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[40px] rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
          >
            {submitting ? "Menambahkan..." : "+ Tambah Alasan"}
          </button>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <ul className="divide-y divide-[#2C2C2E]">
          {reasons.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                {editingId === r.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRename(r.id)}
                      className="rounded-lg bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#121212]"
                    >
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg border border-[#2C2C2E] px-2.5 py-1.5 text-xs text-[#98989D]"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-white">{r.name}</span>
                    <span className="font-mono text-xs text-[#98989D]">
                      {r.code}
                    </span>
                    {r.isSystem ? (
                      <span className="rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2 py-0.5 text-[11px] text-[#00E5FF]">
                        Bawaan Sistem (Terkunci)
                      </span>
                    ) : r.isActive ? (
                      <span className="rounded-full border border-[#32D74B]/40 bg-[#32D74B]/10 px-2 py-0.5 text-[11px] text-[#32D74B]">
                        Aktif
                      </span>
                    ) : (
                      <span className="rounded-full border border-[#2C2C2E] bg-[#121212] px-2 py-0.5 text-[11px] text-[#98989D]">
                        Nonaktif
                      </span>
                    )}
                  </div>
                )}
              </div>

              {canManage && !r.isSystem && editingId !== r.id && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(r.id);
                      setEditingName(r.name);
                    }}
                    className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs text-white hover:bg-[#252525]"
                  >
                    Ubah Nama
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(r)}
                    className="rounded border border-amber-400/40 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/10"
                  >
                    {r.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(r)}
                    className="rounded border border-[#FF453A]/40 px-2.5 py-1 text-xs text-[#FF453A] hover:bg-[#FF453A]/10"
                  >
                    Hapus
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
