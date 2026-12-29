"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import {
  Activity,
  KeyRound,
  Lock,
  Pencil,
  Search,
  ShieldAlert,
  Unlock,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";

export interface ManagedUserRow {
  id: number;
  username: string;
  email: string;
  namaLengkap: string | null;
  roleId: number;
  roleSlug: string;
  roleName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
}

export interface RoleOption {
  id: number;
  slug: string;
  name: string;
  isSystem: boolean;
}

interface UsersListClientProps {
  initialUsers: ManagedUserRow[];
  roles: RoleOption[];
  currentUserId: number;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canViewActivity: boolean;
}

function formatDateTime(value: string | null): string {
  if (!value) return "Belum pernah";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function isUserLocked(lockedUntil: string | null): boolean {
  if (!lockedUntil) return false;
  const ts = new Date(lockedUntil).getTime();
  return !Number.isNaN(ts) && ts > Date.now();
}

export function UsersListClient({
  initialUsers,
  roles,
  currentUserId,
  isSuperAdmin,
  canCreate,
  canEdit,
  canViewActivity,
}: UsersListClientProps) {
  const [userList, setUserList] = useState<ManagedUserRow[]>(initialUsers);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Edit modal state
  const [editingUser, setEditingUser] = useState<ManagedUserRow | null>(null);
  const [editNamaLengkap, setEditNamaLengkap] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRoleId, setEditRoleId] = useState<number>(roles[0]?.id ?? 1);
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset password modal state
  const [resettingUser, setResettingUser] = useState<ManagedUserRow | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [savingReset, setSavingReset] = useState(false);
  const [unlockingUserId, setUnlockingUserId] = useState<number | null>(null);

  const assignableRoles = useMemo(
    () =>
      isSuperAdmin
        ? roles
        : roles.filter((r) => r.slug !== SYSTEM_ROLE_SLUGS.SUPER_ADMIN),
    [isSuperAdmin, roles]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return userList.filter((u) => {
      if (roleFilter !== "all" && String(u.roleId) !== roleFilter) {
        return false;
      }
      if (statusFilter === "active" && !u.isActive) return false;
      if (statusFilter === "inactive" && u.isActive) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.namaLengkap ?? "").toLowerCase().includes(q) ||
        u.roleName.toLowerCase().includes(q)
      );
    });
  }, [userList, search, roleFilter, statusFilter]);

  async function refreshUsers() {
    const res = await fetch("/api/admin/users");
    if (res.ok) {
      const data = (await res.json()) as { users: ManagedUserRow[] };
      setUserList(data.users);
    }
  }

  function canManageRow(u: ManagedUserRow): boolean {
    if (!canEdit) return false;
    if (u.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN && !isSuperAdmin) return false;
    return true;
  }

  function openEditModal(user: ManagedUserRow) {
    setError(null);
    setSuccess(null);
    setEditingUser(user);
    setEditNamaLengkap(user.namaLengkap ?? "");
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
          namaLengkap: editNamaLengkap,
          username: editUsername,
          email: editEmail,
          roleId: editRoleId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui data pengguna.");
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

  async function handleToggleActive(user: ManagedUserRow) {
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
          ? `Akun '${user.username}' berhasil dinonaktifkan dan seluruh sesinya dicabut.`
          : `Akun '${user.username}' berhasil diaktifkan kembali.`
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
      const res = await fetch(
        `/api/admin/users/${resettingUser.id}/reset-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: resetPasswordValue }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal mereset kata sandi.");
        return;
      }

      const targetName = resettingUser.username;
      setResettingUser(null);
      setResetPasswordValue("");
      setSuccess(
        `Kata sandi '${targetName}' berhasil direset dan seluruh sesi aktifnya telah dicabut.`
      );
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSavingReset(false);
    }
  }

  async function handleUnlockUser(user: ManagedUserRow) {
    setError(null);
    setSuccess(null);
    setUnlockingUserId(user.id);

    try {
      const res = await fetch(`/api/admin/users/${user.id}/unlock`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal membuka kunci akun pengguna.");
        return;
      }

      setSuccess(`Akun '${user.username}' berhasil dibuka kuncinya.`);
      await refreshUsers();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setUnlockingUserId(null);
    }
  }

  const activeCount = userList.filter((u) => u.isActive).length;
  const inactiveCount = userList.length - activeCount;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C2C2E] pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Manajemen Pengguna
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola akun pengguna, penugasan Peran, status aktif, dan reset kata sandi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canViewActivity && (
            <Link
              href="/pengguna/aktivitas"
              className="inline-flex items-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#252525]"
            >
              <Activity className="h-4 w-4 text-[#00E5FF]" />
              Aktivitas Pengguna
            </Link>
          )}
          {canCreate && (
            <Link
              href="/pengguna/tambah"
              className="inline-flex items-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF]"
            >
              <UserPlus className="h-4 w-4" />
              Tambah Pengguna
            </Link>
          )}
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <p className="text-xs text-[#98989D]">Total Akun</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-white">
            {userList.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <p className="text-xs text-[#98989D]">Akun Aktif</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[#32D74B]">
            {activeCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
          <p className="text-xs text-[#98989D]">Akun Nonaktif</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[#FF453A]">
            {inactiveCount}
          </p>
        </div>
      </section>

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

      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98989D]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama lengkap, username, atau email..."
            aria-label="Cari pengguna"
            className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] py-2 pl-9 pr-3 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label="Filter Peran"
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="all">Semua Peran</option>
          {roles.map((r) => (
            <option key={r.id} value={String(r.id)}>
              {r.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "all" | "active" | "inactive")
          }
          aria-label="Filter Status"
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="all">Semua Status</option>
          <option value="active">Aktif</option>
          <option value="inactive">Nonaktif</option>
        </select>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
            <thead className="bg-[#121212] text-left text-xs font-medium text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Pengguna</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Peran</th>
                <th className="px-4 py-3">Login Terakhir</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-sm text-[#98989D]"
                  >
                    Tidak ada pengguna yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const rowEditable = canManageRow(u);
                  const locked = isUserLocked(u.lockedUntil);
                  return (
                    <tr
                      key={u.id}
                      className={
                        !u.isActive ? "bg-[#252525]/60 text-[#98989D]" : ""
                      }
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">
                          {u.namaLengkap || u.username}
                          {u.id === currentUserId && (
                            <span className="ml-2 rounded bg-[#252525] px-1.5 py-0.5 text-xs text-[#00E5FF]">
                              Anda
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-[#98989D]">
                          @{u.username}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#98989D]">{u.email}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            u.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN
                              ? "border border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]"
                              : "bg-[#252525] text-white"
                          }`}
                        >
                          {u.roleName}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#98989D] tabular-nums">
                        {formatDateTime(u.lastLoginAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              u.isActive
                                ? "bg-[#32D74B]/10 text-[#32D74B]"
                                : "bg-[#3A1C1C] text-[#FF453A]"
                            }`}
                          >
                            {u.isActive ? "Aktif" : "Nonaktif"}
                          </span>
                          {locked && (
                            <span
                              title={`Terkunci hingga ${formatDateTime(u.lockedUntil)}`}
                              className="inline-flex items-center gap-1 rounded-full border border-[#FF9F0A]/40 bg-[#FF9F0A]/10 px-2.5 py-0.5 text-xs font-medium text-[#FF9F0A]"
                            >
                              <Lock className="h-3 w-3" />
                              Terkunci
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canViewActivity && (
                            <Link
                              href={`/pengguna/aktivitas?userId=${u.id}`}
                              className="inline-flex items-center gap-1 rounded border border-[#2C2C2E] px-2 py-1 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
                              title="Lihat Aktivitas"
                            >
                              <Activity className="h-3.5 w-3.5" />
                              Aktivitas
                            </Link>
                          )}
                          {locked && isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => handleUnlockUser(u)}
                              disabled={unlockingUserId === u.id}
                              className="inline-flex items-center gap-1 rounded border border-[#FF9F0A]/40 px-2 py-1 text-xs font-medium text-[#FF9F0A] hover:bg-[#FF9F0A]/10 disabled:opacity-60"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              {unlockingUserId === u.id ? "Membuka..." : "Buka Kunci"}
                            </button>
                          )}
                          {rowEditable && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                className="inline-flex items-center gap-1 rounded border border-[#2C2C2E] px-2 py-1 text-xs font-medium text-white hover:bg-[#252525]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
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
                                className="inline-flex items-center gap-1 rounded border border-[#2C2C2E] px-2 py-1 text-xs font-medium text-white hover:bg-[#252525]"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                Reset Sandi
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(u)}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium ${
                                  u.isActive
                                    ? "border-[#FF453A]/40 text-[#FF453A] hover:bg-[#3A1C1C]"
                                    : "border-[#32D74B]/40 text-[#32D74B] hover:bg-[#121212]"
                                }`}
                              >
                                {u.isActive ? (
                                  <>
                                    <UserX className="h-3.5 w-3.5" />
                                    Nonaktifkan
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" />
                                    Aktifkan
                                  </>
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-xl">
            <h3 id="edit-user-title" className="text-lg font-semibold text-white">
              Edit Pengguna: {editingUser.username}
            </h3>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="edit-nama-lengkap"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Nama Lengkap
                </label>
                <input
                  id="edit-nama-lengkap"
                  type="text"
                  maxLength={120}
                  value={editNamaLengkap}
                  onChange={(e) => setEditNamaLengkap(e.target.value)}
                  placeholder="mis. Budi Santoso"
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-username"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Username
                </label>
                <input
                  id="edit-username"
                  type="text"
                  required
                  minLength={3}
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-email"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Email
                </label>
                <input
                  id="edit-email"
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-role"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Peran
                </label>
                <select
                  id="edit-role"
                  value={editRoleId}
                  onChange={(e) => setEditRoleId(Number(e.target.value))}
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                >
                  {assignableRoles.map((r) => (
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
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#252525]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
                >
                  {savingEdit ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resettingUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-password-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 shadow-xl">
            <h3
              id="reset-password-title"
              className="text-lg font-semibold text-white"
            >
              Reset Kata Sandi: {resettingUser.username}
            </h3>
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 text-xs text-[#98989D]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
              <span>
                Mereset kata sandi akan langsung mencabut seluruh sesi aktif milik{" "}
                <strong className="text-white">{resettingUser.username}</strong>.
              </span>
            </div>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="reset-password-input"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Kata Sandi Baru
                </label>
                <input
                  id="reset-password-input"
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordValue}
                  onChange={(e) => setResetPasswordValue(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResettingUser(null)}
                  className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#252525]"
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
