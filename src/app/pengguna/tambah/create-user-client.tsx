"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeft, UserPlus } from "lucide-react";

interface AssignableRole {
  id: number;
  slug: string;
  name: string;
  description: string | null;
}

interface CreateUserClientProps {
  roles: AssignableRole[];
}

export function CreateUserClient({ roles }: CreateUserClientProps) {
  const router = useRouter();
  const defaultRoleId =
    roles.find((r) => r.slug === "warehouse_staff")?.id ?? roles[0]?.id ?? 1;

  const [namaLengkap, setNamaLengkap] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState<number>(defaultRoleId);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedRole = roles.find((r) => r.id === roleId);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          namaLengkap,
          username,
          email,
          roleId,
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal membuat pengguna baru.");
        return;
      }

      router.push("/pengguna");
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 space-y-6">
      <header className="flex items-center justify-between gap-4 border-b border-[#2C2C2E] pb-4">
        <div>
          <Link
            href="/pengguna"
            className="inline-flex items-center gap-1.5 text-xs text-[#98989D] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Daftar Pengguna
          </Link>
          <h1 className="mt-2 text-2xl font-semibold text-white">
            Tambah Pengguna Baru
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Buat akun staf atau administrator baru dengan Peran yang sesuai.
          </p>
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

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
      >
        <div>
          <label
            htmlFor="create-nama-lengkap"
            className="block text-xs font-medium text-[#98989D]"
          >
            Nama Lengkap
          </label>
          <input
            id="create-nama-lengkap"
            type="text"
            maxLength={120}
            value={namaLengkap}
            onChange={(e) => setNamaLengkap(e.target.value)}
            placeholder="mis. Andi Wijaya"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-username"
              className="block text-xs font-medium text-[#98989D]"
            >
              Username <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="create-username"
              type="text"
              required
              minLength={3}
              maxLength={50}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="mis. staf_gudang"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="create-email"
              className="block text-xs font-medium text-[#98989D]"
            >
              Email <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="create-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staf@toko.id"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="create-role"
            className="block text-xs font-medium text-[#98989D]"
          >
            Peran <span className="text-[#FF453A]">*</span>
          </label>
          <select
            id="create-role"
            value={roleId}
            onChange={(e) => setRoleId(Number(e.target.value))}
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          {selectedRole?.description && (
            <p className="mt-1.5 text-xs text-[#98989D]">
              {selectedRole.description}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-password"
              className="block text-xs font-medium text-[#98989D]"
            >
              Kata Sandi <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="create-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 8 karakter"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="create-confirm-password"
              className="block text-xs font-medium text-[#98989D]"
            >
              Konfirmasi Kata Sandi <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="create-confirm-password"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Ulangi kata sandi"
              className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[#2C2C2E] pt-4">
          <Link
            href="/pengguna"
            className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#252525]"
          >
            Batal
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" />
            {submitting ? "Menyimpan..." : "Simpan Pengguna"}
          </button>
        </div>
      </form>
    </div>
  );
}
