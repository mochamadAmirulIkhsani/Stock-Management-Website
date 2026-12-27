"use client";

import {
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { RoleSummary } from "@/lib/roles";

interface RolesListClientProps {
  initialRoles: RoleSummary[];
  totalPermissions: number;
  canManage: boolean;
}

export function RolesListClient({
  initialRoles,
  totalPermissions,
  canManage,
}: RolesListClientProps) {
  const [roleList, setRoleList] = useState<RoleSummary[]>(initialRoles);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Edit custom role metadata modal
  const [editingRole, setEditingRole] = useState<RoleSummary | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  async function refreshRoles() {
    const res = await fetch("/api/roles");
    if (res.ok) {
      const data = (await res.json()) as { roles: RoleSummary[] };
      setRoleList(data.roles);
    }
  }

  function openEditModal(role: RoleSummary) {
    setError(null);
    setSuccess(null);
    setEditingRole(role);
    setEditName(role.name);
    setEditDescription(role.description ?? "");
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingRole) return;
    setError(null);
    setSuccess(null);
    setSavingEdit(true);

    try {
      const res = await fetch(`/api/roles/${editingRole.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          description: editDescription,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        role?: RoleSummary;
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui peran.");
        return;
      }
      setEditingRole(null);
      setSuccess(`Peran '${data.role?.name ?? editName}' berhasil diperbarui.`);
      await refreshRoles();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleResetRole(role: RoleSummary) {
    if (
      !window.confirm(
        `Reset hak akses peran sistem '${role.name}' ke pengaturan bawaan?`
      )
    ) {
      return;
    }

    setError(null);
    setSuccess(null);
    setBusyId(role.id);
    try {
      const res = await fetch(`/api/roles/${role.id}/reset`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        role?: RoleSummary;
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal mereset peran ke pengaturan bawaan.");
        return;
      }
      setSuccess(
        `Hak akses peran '${role.name}' telah dikembalikan ke pengaturan bawaan.`
      );
      await refreshRoles();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteRole(role: RoleSummary) {
    if (
      !window.confirm(
        `Hapus peran kustom '${role.name}'? Tindakan ini tidak dapat dibatalkan.`
      )
    ) {
      return;
    }

    setError(null);
    setSuccess(null);
    setBusyId(role.id);
    try {
      const res = await fetch(`/api/roles/${role.id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal menghapus peran.");
        return;
      }
      setSuccess(`Peran '${role.name}' berhasil dihapus.`);
      await refreshRoles();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setBusyId(null);
    }
  }

  const systemRoles = roleList.filter((r) => r.isSystem);
  const customRoles = roleList.filter((r) => !r.isSystem);

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="rounded-xl border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      {/* Summary Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4 text-sm text-[#98989D]">
          <span>
            Total Peran:{" "}
            <strong className="font-mono text-white">{roleList.length}</strong>
          </span>
          <span>
            Peran Sistem:{" "}
            <strong className="font-mono text-white">
              {systemRoles.length}
            </strong>
          </span>
          <span>
            Peran Kustom:{" "}
            <strong className="font-mono text-white">
              {customRoles.length}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/peran/hak-akses"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2C2C2E] bg-[#252525] px-3.5 text-sm font-medium text-white transition-colors hover:border-[#00E5FF]/40 hover:text-[#00E5FF]"
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
            <span>Matriks Hak Akses</span>
          </Link>
          {canManage && (
            <Link
              href="/peran/buat"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#00E5FF] px-3.5 text-sm font-semibold text-[#121212] transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              <span>Buat Peran Baru</span>
            </Link>
          )}
        </div>
      </div>

      {/* Roles Grid / Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#2C2C2E] bg-[#18181A] text-xs font-medium uppercase tracking-wider text-[#98989D]">
                <th className="px-4 py-3">Peran</th>
                <th className="px-4 py-3">Tipe</th>
                <th className="px-4 py-3">Pengguna</th>
                <th className="px-4 py-3">Hak Akses</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {roleList.map((role) => {
                const isBusy = busyId === role.id;
                return (
                  <tr
                    key={role.id}
                    data-role-slug={role.slug}
                    className="transition-colors hover:bg-[#252525]/60"
                  >
                    <td className="px-4 py-3.5 align-top">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          {role.name}
                        </span>
                        <span className="rounded bg-[#252525] px-1.5 py-0.5 font-mono text-xs text-[#98989D]">
                          {role.slug}
                        </span>
                      </div>
                      {role.description && (
                        <p className="mt-1 max-w-md text-xs leading-relaxed text-[#98989D]">
                          {role.description}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {role.isWildcard ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2.5 py-0.5 text-xs font-medium text-[#00E5FF]">
                          <Lock className="h-3 w-3" strokeWidth={2} />
                          Sistem · Wildcard
                        </span>
                      ) : role.isSystem ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                          <Shield className="h-3 w-3" strokeWidth={2} />
                          Peran Sistem
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#32D74B]/30 bg-[#32D74B]/10 px-2.5 py-0.5 text-xs font-medium text-[#32D74B]">
                          Kustom
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <span className="inline-flex items-center gap-1.5 font-mono text-sm text-white tabular-nums">
                        <Users
                          className="h-3.5 w-3.5 text-[#98989D]"
                          strokeWidth={1.75}
                        />
                        {role.userCount}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {role.isWildcard ? (
                        <span className="font-mono text-xs text-[#00E5FF]">
                          Semua ({totalPermissions}) · Terkunci
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-[#98989D] tabular-nums">
                          <strong className="text-white">
                            {role.permissions.length}
                          </strong>{" "}
                          / {totalPermissions}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Link
                          href={`/peran/hak-akses?role=${encodeURIComponent(role.slug)}`}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2C2C2E] bg-[#252525] px-2.5 text-xs font-medium text-white transition-colors hover:border-[#00E5FF]/40 hover:text-[#00E5FF]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          <span>{role.isWildcard ? "Lihat" : "Hak Akses"}</span>
                        </Link>

                        {canManage && role.isSystem && !role.isWildcard && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResetRole(role)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-400/20 disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset Default</span>
                          </button>
                        )}

                        {canManage && !role.isSystem && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditModal(role)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2C2C2E] bg-[#252525] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[#303033] disabled:opacity-50"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteRole(role)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 px-2.5 text-xs font-medium text-[#FF453A] transition-colors hover:bg-[#FF453A]/20 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Hapus</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Custom Role Metadata Modal */}
      {editingRole && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-role-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-3">
              <h2
                id="edit-role-title"
                className="text-base font-semibold text-white"
              >
                Ubah Peran Kustom
              </h2>
              <button
                type="button"
                onClick={() => setEditingRole(null)}
                aria-label="Tutup"
                className="rounded-lg p-1 text-[#98989D] hover:bg-[#252525] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="edit-role-name"
                  className="mb-1.5 block text-xs font-medium text-[#98989D]"
                >
                  Nama Peran
                </label>
                <input
                  id="edit-role-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 text-sm text-white outline-none focus:border-[#00E5FF]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-role-desc"
                  className="mb-1.5 block text-xs font-medium text-[#98989D]"
                >
                  Deskripsi
                </label>
                <textarea
                  id="edit-role-desc"
                  rows={3}
                  maxLength={300}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 text-sm text-white outline-none focus:border-[#00E5FF]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRole(null)}
                  className="h-9 rounded-lg border border-[#2C2C2E] bg-[#252525] px-4 text-sm font-medium text-[#98989D] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 rounded-lg bg-[#00E5FF] px-4 text-sm font-semibold text-[#121212] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {savingEdit ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
