"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

interface StoreSettingsClientProps {
  initialBusinessName: string;
  initialLogoPath: string | null;
  initialAddressContact: string;
}

export function StoreSettingsClient({
  initialBusinessName,
  initialLogoPath,
  initialAddressContact,
}: StoreSettingsClientProps) {
  const router = useRouter();
  const [businessName, setBusinessName] = useState(initialBusinessName);
  const [addressContact, setAddressContact] = useState(initialAddressContact);
  const [logoPath, setLogoPath] = useState<string | null>(initialLogoPath);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleDownloadBackup() {
    setError(null);
    setSuccess(null);
    setDownloadingBackup(true);

    try {
      const res = await fetch("/api/admin/backup", { method: "GET" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Gagal mengunduh cadangan database.");
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? "backup-stok.sql.gz";

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setSuccess(`Cadangan database (${filename}) berhasil diunduh.`);
    } catch {
      setError("Gagal mengunduh cadangan database.");
    } finally {
      setDownloadingBackup(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.set("businessName", businessName);
      formData.set("addressContact", addressContact);
      if (logoFile) {
        formData.set("logo", logoFile);
      } else if (removeLogo) {
        formData.set("removeLogo", "true");
      }

      const res = await fetch("/api/admin/store-settings", {
        method: "PATCH",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan toko.");
        return;
      }

      setBusinessName(data.businessName ?? businessName);
      setAddressContact(data.addressContact ?? "");
      setLogoPath(data.logoPath ?? null);
      setLogoFile(null);
      setRemoveLogo(false);
      setSuccess("Pengaturan toko berhasil disimpan.");
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Pengaturan Toko</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Kelola identitas toko (nama usaha, logo, serta alamat dan kontak) untuk tampilan aplikasi dan laporan PDF/Excel.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-800"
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
        className="space-y-5 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 "
      >
        <div>
          <label
            htmlFor="business-name"
            className="block text-sm font-medium text-white"
          >
            Nama Usaha
          </label>
          <input
            id="business-name"
            name="businessName"
            type="text"
            required
            minLength={2}
            maxLength={120}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="address-contact"
            className="block text-sm font-medium text-white"
          >
            Alamat &amp; Kontak
          </label>
          <textarea
            id="address-contact"
            name="addressContact"
            rows={3}
            maxLength={500}
            value={addressContact}
            onChange={(e) => setAddressContact(e.target.value)}
            placeholder="Contoh: Jl. Merdeka No. 10, Bandung | Telp: 0812-3456-7890"
            className="mt-1 w-full rounded-lg border border-[#2C2C2E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div className="space-y-2">
          <label
            htmlFor="store-logo"
            className="block text-sm font-medium text-white"
          >
            Logo Toko (PNG atau JPG — maks. 2 MB)
          </label>

          {logoPath && !removeLogo && (
            <div className="flex items-center gap-4 rounded-lg border border-[#2C2C2E] bg-[#121212] p-3">
              <img
                src={logoPath}
                alt={businessName || "Logo Toko"}
                className="h-14 w-14 rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] object-contain"
              />
              <div className="flex flex-col gap-1">
                <span className="text-xs text-[#98989D]">Logo saat ini</span>
                <button
                  type="button"
                  onClick={() => {
                    setRemoveLogo(true);
                    setLogoFile(null);
                  }}
                  className="w-fit text-xs font-medium text-rose-600 hover:text-rose-800"
                >
                  Hapus logo
                </button>
              </div>
            </div>
          )}

          {removeLogo && (
            <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <span>Logo akan dihapus setelah disimpan.</span>
              <button
                type="button"
                onClick={() => setRemoveLogo(false)}
                className="font-medium underline"
              >
                Batal hapus
              </button>
            </div>
          )}

          <input
            id="store-logo"
            name="logo"
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              setLogoFile(file);
              if (file) setRemoveLogo(false);
            }}
            className="block w-full text-sm text-[#98989D] file:mr-4 file:rounded-lg file:border-0 file:bg-[#252525] file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-slate-200"
          />
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] rounded-lg bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
          >
            {submitting ? "Menyimpan..." : "Simpan Pengaturan"}
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6 ">
        <h2 className="text-lg font-semibold text-white">
          Cadangan Database (Backup)
        </h2>
        <p className="mt-1 text-sm text-[#98989D]">
          Unduh snapshot database PostgreSQL terkompresi (.sql.gz) secara manual
          sebelum melakukan pembaruan aplikasi atau penyimpanan arsip lokal.
        </p>
        <div className="mt-4">
          <button
            type="button"
            onClick={handleDownloadBackup}
            disabled={downloadingBackup}
            className="min-h-[44px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#121212] disabled:opacity-50"
          >
            {downloadingBackup
              ? "Menyiapkan Backup..."
              : "Unduh Backup Database (.sql.gz)"}
          </button>
        </div>
      </section>
    </div>
  );
}
