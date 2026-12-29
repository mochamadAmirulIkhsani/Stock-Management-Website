"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function SetupWizardForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const form = e.currentTarget;
    const formData = new FormData(form);
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    if (password !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    formData.delete("confirmPassword");
    setSubmitting(true);

    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        body: formData,
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan awal.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan. Silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-[#98989D]">
          Identitas Usaha
        </h2>

        <div>
          <label htmlFor="businessName" className="block text-sm font-medium text-white">
            Nama Usaha / Toko <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="businessName"
            name="businessName"
            type="text"
            required
            placeholder="Contoh: Toko Berkah Jaya"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm  focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="addressContact" className="block text-sm font-medium text-white">
            Alamat &amp; Kontak (Opsional)
          </label>
          <textarea
            id="addressContact"
            name="addressContact"
            rows={2}
            placeholder="Contoh: Jl. Merdeka No. 10, Bandung — 0812-3456-7890"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm  focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="logo" className="block text-sm font-medium text-white">
            Logo Toko (Opsional)
          </label>
          <input
            id="logo"
            name="logo"
            type="file"
            accept="image/png,image/jpeg"
            className="mt-1 block w-full text-sm text-[#98989D] file:mr-4 file:rounded-lg file:border-0 file:bg-[#252525] file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-slate-200"
          />
          <p className="mt-1 text-xs text-[#98989D]">
            Format PNG atau JPG. Maksimal 2 MB.
          </p>
        </div>
      </section>

      <hr className="border-[#2C2C2E]" />

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-[#98989D]">
          Akun Admin Pertama
        </h2>

        <div>
          <label htmlFor="username" className="block text-sm font-medium text-white">
            Username <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="username"
            name="username"
            type="text"
            required
            minLength={3}
            placeholder="admin"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm  focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-white">
            Email <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            placeholder="admin@tokoanda.id"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm  focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-white">
            Kata Sandi <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            placeholder="Minimal 8 karakter"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm  focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="confirmPassword" className="block text-sm font-medium text-white">
            Konfirmasi Kata Sandi <span className="text-[#FF453A]">*</span>
          </label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            required
            minLength={8}
            placeholder="Ulangi kata sandi"
            className="mt-1 block w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm  focus:border-[#00E5FF] focus:outline-none"
          />
        </div>
      </section>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-lg bg-[#00E5FF] px-4 py-2.5 text-sm font-medium text-[#121212]  hover:bg-[#33ECFF] disabled:opacity-50"
      >
        {submitting ? "Menyimpan..." : "Simpan & Mulai Aplikasi"}
      </button>
    </form>
  );
}
