"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, KeyRound, ShieldCheck } from "lucide-react";

interface AccountSettingsClientProps {
  username: string;
  namaLengkap: string | null;
}

export function AccountSettingsClient({
  username,
  namaLengkap,
}: AccountSettingsClientProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/account/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal mengubah kata sandi.");
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess(
        data.message ??
          "Kata sandi berhasil diperbarui. Seluruh sesi di perangkat lain telah dicabut."
      );
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 space-y-6">
      <header className="border-b border-[#2C2C2E] pb-4">
        <Link
          href="/akun/profil"
          className="inline-flex items-center gap-1.5 text-xs text-[#98989D] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke Profil Saya
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-white">
          Pengaturan Akun
        </h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Ubah kata sandi akun{" "}
          <span className="font-medium text-white">
            {namaLengkap || username}
          </span>{" "}
          (<span className="font-mono">@{username}</span>).
        </p>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 text-xs text-[#98989D]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
        <p>
          Demi keamanan, mengubah kata sandi akan langsung mencabut seluruh sesi
          aktif Anda di perangkat atau browser lain. Sesi di perangkat ini akan
          tetap masuk secara otomatis.
        </p>
      </div>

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
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
      >
        <h2 className="text-base font-semibold text-white">Ubah Kata Sandi</h2>

        <div>
          <label
            htmlFor="current-password"
            className="block text-xs font-medium text-[#98989D]"
          >
            Kata Sandi Saat Ini <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="current-password"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Masukkan kata sandi saat ini"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="new-password"
            className="block text-xs font-medium text-[#98989D]"
          >
            Kata Sandi Baru <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="new-password"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimal 8 karakter"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="confirm-new-password"
            className="block text-xs font-medium text-[#98989D]"
          >
            Konfirmasi Kata Sandi Baru <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="confirm-new-password"
            type="password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Ulangi kata sandi baru"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#98989D] focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[#2C2C2E] pt-4">
          <Link
            href="/akun/profil"
            className="rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-white hover:bg-[#252525]"
          >
            Batal
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-medium text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
          >
            <KeyRound className="h-4 w-4" />
            {submitting ? "Menyimpan..." : "Simpan Kata Sandi"}
          </button>
        </div>
      </form>
    </div>
  );
}
