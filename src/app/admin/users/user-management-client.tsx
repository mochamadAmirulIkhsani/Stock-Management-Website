"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { SignOutButton } from "@/components/sign-out-button";

export interface PublicUserRow {
  id: number;
  username: string;
  email: string;
  namaLengkap?: string | null;
  roleId: number;
  roleSlug: string;
  roleName: string;
  isActive: boolean;
  createdAt: string;
}

export interface RoleOption {
  id: number;
  slug: string;
  name: string;
}

interface UserManagementClientProps {
  initialUsers: PublicUserRow[];
  roles: RoleOption[];
  currentUserId: number;
}

export function UserManagementClient({
  initialUsers,
  roles,
  currentUserId,
}: UserManagementClientProps) {
  const defaultRoleId =
    roles.find((r) => r.slug === "warehouse_staff")?.id ?? roles[0]?.id ?? 1;
  const [userList, setUserList] = useState<PublicUserRow[]>(initialUsers);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create form state
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRoleId, setNewRoleId] = useState<number>(defaultRoleId);
  const [creating, setCreating] = useState(false);

  // Edit modal state
  const [editingUser, setEditingUser] = useState<PublicUserRow | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRoleId, setEditRoleId] = useState<number>(defaultRoleId);
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset password modal state
  const [resettingUser, setResettingUser] = useState<PublicUserRow | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [savingReset, setSavingReset] = useState(false);

  async function refreshUsers() {
    const res = await fetch("/api/admin/users");
    if (res.ok) {
      const data = (await res.json()) as { users: PublicUserRow[] };
      setUserList(data.users);
    }
  }

  async function handleCreateUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setCreating(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          email: newEmail,
          password: newPassword,
          roleId: newRoleId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        user?: PublicUserRow;
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal membuat pengguna.");
        return;
      }

      setNewUsername("");
      setNewEmail("");
      setNewPassword("");
      setNewRoleId(defaultRoleId);
      setSuccess(`Pengguna '${data.user?.username ?? ""}' berhasil dibuat.`);
      await refreshUsers();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setCreating(false);
    }
  }

  function openEditModal(user: PublicUserRow) {
    setError(null);
    setSuccess(null);
    setEditingUser(user);
    setEditUsername(user.username);
    setEditEmail(user.email);
    setEditRoleId(user.roleId);
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingUser) return;
    setError(null);
    setSuccess(null);
    setSavingEdit(true);

    try {
      const res = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: editUsername,
          email: editEmail,
          roleId: editRoleId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui pengguna.");
        return;
      }

      setEditingUser(null);
      setSuccess("Data pengguna berhasil diperbarui.");
      await refreshUsers();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleActive(user: PublicUserRow) {
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah status pengguna.");
        return;
      }

      setSuccess(
        user.isActive
          ? `Pengguna '${user.username}' dinonaktifkan.`
          : `Pengguna '${user.username}' diaktifkan kembali.`
      );
      await refreshUsers();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    }
  }

  async function handleResetPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!resettingUser) return;
    setError(null);
    setSuccess(null);
    setSavingReset(true);

    try {
      const res = await fetch(`/api/admin/users/${resettingUser.id}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: resetPasswordValue }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal mereset kata sandi.");
        return;
      }

      const targetName = resettingUser.username;
      setResettingUser(null);
      setResetPasswordValue("");
      setSuccess(`Kata sandi untuk '${targetName}' berhasil direset.`);
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSavingReset(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C2C2E] pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Manajemen Pengguna</h1>
          <p className="text-sm text-[#98989D]">
            Kelola akun Admin dan Staf, status aktif, serta reset kata sandi.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#121212]"
          >
            Beranda
          </Link>
          <Link
            href="/admin/audit-log"
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#121212]"
          >
            Audit Log
          </Link>
          <SignOutButton />
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-[#FF453A]"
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

      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 ">
        <h2 className="text-lg font-medium text-white">Tambah Pengguna Baru</h2>
        <form onSubmit={handleCreateUser} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="new-username" className="block text-xs font-medium text-white">
              Username
            </label>
            <input
              id="new-username"
              type="text"
              required
              minLength={3}
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="mis. staf_gudang"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="new-email" className="block text-xs font-medium text-white">
              Email
            </label>
            <input
              id="new-email"
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="staf@toko.id"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="new-password" className="block text-xs font-medium text-white">
              Kata Sandi
            </label>
            <input
              id="new-password"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min. 8 karakter"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="new-role" className="block text-xs font-medium text-white">
              Peran
            </label>
            <select
              id="new-role"
              value={newRoleId}
              onChange={(e) => setNewRoleId(Number(e.target.value))}
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm focus:border-[#00E5FF] focus:outline-none"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
            >
              {creating ? "Menyimpan..." : "Tambah Pengguna"}
            </button>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
            <thead className="bg-[#121212] text-left text-xs font-medium text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Username</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Peran</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {userList.map((u) => (
                <tr key={u.id} className={!u.isActive ? "bg-[#252525] text-[#98989D]" : ""}>
                  <td className="px-4 py-3 font-medium text-white">
                    {u.username}
                    {u.id === currentUserId && (
                      <span className="ml-2 rounded bg-[#252525] px-1.5 py-0.5 text-xs text-[#98989D]">
                        Anda
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        u.roleSlug === "super_admin"
                          ? "bg-indigo-50 text-indigo-700"
                          : "bg-[#252525] text-white"
                      }`}
                    >
                      {u.roleName}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        u.isActive
                          ? "bg-[#121212] text-[#32D74B]"
                          : "bg-[#3A1C1C] text-[#FF453A]"
                      }`}
                    >
                      {u.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(u)}
                      className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#121212]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSuccess(null);
                        setResettingUser(u);
                        setResetPasswordValue("");
                      }}
                      className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#121212]"
                    >
                      Reset Sandi
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(u)}
                      className={`rounded border px-2.5 py-1 text-xs font-medium ${
                        u.isActive
                          ? "border-[#FF453A]/40 text-[#FF453A] hover:bg-[#3A1C1C]"
                          : "border-[#32D74B]/40 text-[#32D74B] hover:bg-[#121212]"
                      }`}
                    >
                      {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#00E5FF]/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#1E1E1E] p-6 shadow-lg">
            <h3 className="text-lg font-semibold text-white">
              Edit Pengguna: {editingUser.username}
            </h3>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-white">Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Email</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Peran</label>
                <select
                  value={editRoleId}
                  onChange={(e) => setEditRoleId(Number(e.target.value))}
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#121212]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
                >
                  {savingEdit ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resettingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#00E5FF]/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#1E1E1E] p-6 shadow-lg">
            <h3 className="text-lg font-semibold text-white">
              Reset Kata Sandi: {resettingUser.username}
            </h3>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-white">
                  Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordValue}
                  onChange={(e) => setResetPasswordValue(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResettingUser(null)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#121212]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingReset}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
                >
                  {savingReset ? "Menyimpan..." : "Reset Kata Sandi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
