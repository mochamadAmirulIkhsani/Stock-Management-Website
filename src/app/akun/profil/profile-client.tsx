"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Calendar, Clock, KeyRound, Save, Shield, User } from "lucide-react";

export interface AccountProfileView {
  id: number;
  username: string;
  email: string;
  namaLengkap: string | null;
  roleId: number;
  roleSlug: string;
  roleName: string;
  roleDescription: string | null;
  isActive: boolean;
  isSuperAdmin: boolean;
  permissionsCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

interface ProfileClientProps {
  initialProfile: AccountProfileView;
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

export function ProfileClient({ initialProfile }: ProfileClientProps) {
  const [profile, setProfile] = useState<AccountProfileView>(initialProfile);
  const [namaLengkap, setNamaLengkap] = useState(
    initialProfile.namaLengkap ?? ""
  );
  const [email, setEmail] = useState(initialProfile.email);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const initials = (profile.namaLengkap || profile.username)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);

    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          namaLengkap,
          email,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        user?: { namaLengkap: string | null; email: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal memperbarui profil.");
        return;
      }

      setProfile((prev) => ({
        ...prev,
        namaLengkap: data.user?.namaLengkap ?? prev.namaLengkap,
        email: data.user?.email ?? prev.email,
      }));
      setSuccess("Profil akun berhasil diperbarui.");
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C2C2E] pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Profil Saya</h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Informasi akun pribadi, Peran aktif, dan ringkasan Hak Akses Anda.
          </p>
        </div>
        <Link
          href="/akun/pengaturan"
          className="inline-flex items-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2 text-sm font-medium text-white hover:bg-[#252525]"
        >
          <KeyRound className="h-4 w-4 text-[#00E5FF]" />
          Ubah Kata Sandi
        </Link>
      </header>

      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/10 text-lg font-semibold text-[#00E5FF]">
            {initials || <User className="h-6 w-6" />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-white">
              {profile.namaLengkap || profile.username}
            </h2>
            <p className="font-mono text-xs text-[#98989D]">
              @{profile.username} · {profile.email}
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              profile.isSuperAdmin
                ? "border border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]"
                : "bg-[#252525] text-white"
            }`}
          >
            {profile.roleName}
          </span>
        </div>

        <div className="mt-6 grid gap-4 border-t border-[#2C2C2E] pt-5 sm:grid-cols-3 text-xs">
          <div className="flex items-start gap-2.5">
            <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
            <div>
              <p className="text-[#98989D]">Peran & Hak Akses</p>
              <p className="mt-0.5 font-medium text-white">
                {profile.roleName} ({profile.permissionsCount} hak akses)
              </p>
              {profile.roleDescription && (
                <p className="mt-0.5 text-[#98989D]">
                  {profile.roleDescription}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
            <div>
              <p className="text-[#98989D]">Login Terakhir</p>
              <p className="mt-0.5 font-medium text-white tabular-nums">
                {formatDateTime(profile.lastLoginAt)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
            <div>
              <p className="text-[#98989D]">Akun Dibuat</p>
              <p className="mt-0.5 font-medium text-white tabular-nums">
                {formatDateTime(profile.createdAt)}
              </p>
            </div>
          </div>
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

      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
      >
        <h2 className="text-base font-semibold text-white">
          Perbarui Informasi Profil
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="profile-username"
              className="block text-xs font-medium text-[#98989D]"
            >
              Username
            </label>
            <input
              id="profile-username"
              type="text"
              value={profile.username}
              disabled
              className="mt-1 block w-full cursor-not-allowed rounded-lg border border-[#2C2C2E] bg-[#121212]/60 px-3 py-2 text-sm text-[#98989D]"
            />
          </div>

          <div>
            <label
              htmlFor="profile-nama-lengkap"
              className="block text-xs font-medium text-[#98989D]"
            >
              Nama Lengkap
            </label>
            <input
              id="profile-nama-lengkap"
              type="text"
              maxLength={120}
              value={namaLengkap}
              onChange={(e) => setNamaLengkap(e.target.value)}
              placeholder="Masukkan nama lengkap"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="profile-email"
            className="block text-xs font-medium text-[#98989D]"
          >
            Email
          </label>
          <input
            id="profile-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div className="flex justify-end border-t border-[#2C2C2E] pt-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? "Menyimpan..." : "Simpan Profil"}
          </button>
        </div>
      </form>
    </div>
  );
}
