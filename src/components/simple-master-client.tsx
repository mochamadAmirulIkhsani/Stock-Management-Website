"use client";

import { useCallback, useEffect, useState } from "react";

interface MasterItem {
  id: number;
  name: string;
  barangCount: number;
}

interface SimpleMasterClientProps {
  title: string;
  description: string;
  singularLabel: string;
  endpoint: "/api/kategori" | "/api/satuan" | "/api/merek";
  placeholder: string;
  emptyMessage: string;
  isAdmin: boolean;
}

export function SimpleMasterClient({
  title,
  description,
  singularLabel,
  endpoint,
  placeholder,
  emptyMessage,
  isAdmin,
}: SimpleMasterClientProps) {
  const [items, setItems] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Gagal memuat data ${singularLabel.toLowerCase()}.`);
        return;
      }
      setItems(data.items ?? []);
    } catch {
      setError(`Gagal terhubung ke server saat memuat ${singularLabel.toLowerCase()}.`);
    } finally {
      setLoading(false);
    }
  }, [endpoint, singularLabel]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Gagal menambah ${singularLabel.toLowerCase()}.`);
        return;
      }
      setNewName("");
      await loadItems();
    } catch {
      setError(`Gagal terhubung ke server.`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(id: number) {
    if (!editingName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${endpoint}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editingName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Gagal memperbarui ${singularLabel.toLowerCase()}.`);
        return;
      }
      setEditingId(null);
      setEditingName("");
      await loadItems();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(item: MasterItem) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${endpoint}/${item.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Gagal menghapus ${singularLabel.toLowerCase()}.`);
        return;
      }
      await loadItems();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">{title}</h1>
        <p className="mt-1 text-sm text-[#98989D]">{description}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {isAdmin && (
        <form
          onSubmit={handleCreate}
          className="flex flex-col gap-3 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4  sm:flex-row"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={placeholder}
            aria-label={`Nama ${singularLabel} baru`}
            className="flex-1 rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            required
          />
          <button
            type="submit"
            disabled={submitting || !newName.trim()}
            className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            + Tambah {singularLabel}
          </button>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] ">
        {loading ? (
          <div className="p-6 text-center text-sm text-[#98989D]">Memuat data...</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#98989D]">{emptyMessage}</div>
        ) : (
          <ul className="divide-y divide-[#2C2C2E]">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center"
              >
                {editingId === item.id ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="flex-1 rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                      aria-label={`Edit nama ${singularLabel}`}
                    />
                    <button
                      type="button"
                      disabled={submitting || !editingName.trim()}
                      onClick={() => handleSaveEdit(item.id)}
                      className="rounded-lg bg-[#00E5FF] px-3 py-1.5 text-xs font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
                    >
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setEditingName("");
                      }}
                      className="rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#121212]"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <>
                    <div>
                      <p className="text-sm font-medium text-white">{item.name}</p>
                      <p className="text-xs text-[#98989D]">
                        Digunakan oleh {item.barangCount} barang
                      </p>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditingName(item.name);
                          }}
                          className="rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#121212]"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          disabled={submitting || item.barangCount > 0}
                          title={
                            item.barangCount > 0
                              ? `${singularLabel} masih digunakan oleh barang`
                              : `Hapus ${singularLabel.toLowerCase()}`
                          }
                          onClick={() => handleDelete(item)}
                          className="rounded-lg border border-[#FF453A]/40 px-3 py-1.5 text-xs font-medium text-[#FF453A] hover:bg-[#3A1C1C] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Hapus
                        </button>
                      </div>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
