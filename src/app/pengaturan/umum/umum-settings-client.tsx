"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_DATE_FORMATS,
  SUPPORTED_TIMEZONES,
  type UmumSettings,
} from "@/lib/system-settings-constants";

interface UmumSettingsClientProps {
  initialSettings: UmumSettings;
  canManage: boolean;
}

const TIMEZONE_LABELS: Record<(typeof SUPPORTED_TIMEZONES)[number], string> = {
  "Asia/Jakarta": "Asia/Jakarta (WIB — UTC+7)",
  "Asia/Makassar": "Asia/Makassar (WITA — UTC+8)",
  "Asia/Jayapura": "Asia/Jayapura (WIT — UTC+9)",
  UTC: "UTC (UTC+0)",
};

export function UmumSettingsClient({
  initialSettings,
  canManage,
}: UmumSettingsClientProps) {
  const router = useRouter();
  const [currency, setCurrency] = useState(initialSettings.currency);
  const [timezone, setTimezone] = useState(initialSettings.timezone);
  const [dateFormat, setDateFormat] = useState(initialSettings.dateFormat);
  const [supportContact, setSupportContact] = useState(
    initialSettings.supportContact ?? ""
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pengaturan/umum", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currency,
          timezone,
          dateFormat,
          supportContact: supportContact.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan umum.");
        return;
      }

      setCurrency(data.currency);
      setTimezone(data.timezone);
      setDateFormat(data.dateFormat);
      setSupportContact(data.supportContact ?? "");
      setSuccess("Pengaturan umum berhasil disimpan.");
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
        <h1 className="text-2xl font-semibold text-white">Pengaturan Umum</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Atur preferensi regional (mata uang, zona waktu, format tanggal) serta
          kontak bantuan untuk seluruh pengguna.
        </p>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Anda hanya memiliki akses lihat. Hubungi Super Admin untuk mengubah
          pengaturan.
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

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
      >
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="umum-currency"
              className="block text-sm font-medium text-white"
            >
              Mata Uang
            </label>
            <select
              id="umum-currency"
              name="currency"
              disabled={!canManage}
              value={currency}
              onChange={(e) =>
                setCurrency(
                  e.target.value as (typeof SUPPORTED_CURRENCIES)[number]
                )
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="umum-date-format"
              className="block text-sm font-medium text-white"
            >
              Format Tanggal
            </label>
            <select
              id="umum-date-format"
              name="dateFormat"
              disabled={!canManage}
              value={dateFormat}
              onChange={(e) =>
                setDateFormat(
                  e.target.value as (typeof SUPPORTED_DATE_FORMATS)[number]
                )
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            >
              {SUPPORTED_DATE_FORMATS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="umum-timezone"
            className="block text-sm font-medium text-white"
          >
            Zona Waktu
          </label>
          <select
            id="umum-timezone"
            name="timezone"
            disabled={!canManage}
            value={timezone}
            onChange={(e) =>
              setTimezone(
                e.target.value as (typeof SUPPORTED_TIMEZONES)[number]
              )
            }
            className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
          >
            {SUPPORTED_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {TIMEZONE_LABELS[tz]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="umum-support-contact"
            className="block text-sm font-medium text-white"
          >
            Kontak Bantuan &amp; Dukungan (Opsional)
          </label>
          <textarea
            id="umum-support-contact"
            name="supportContact"
            rows={3}
            maxLength={300}
            disabled={!canManage}
            value={supportContact}
            onChange={(e) => setSupportContact(e.target.value)}
            placeholder="Contoh: WhatsApp Admin IT 0812-3456-7890 atau support@usaha.id"
            className="mt-1 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
          />
        </div>

        {canManage && (
          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-lg bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {submitting ? "Menyimpan..." : "Simpan Pengaturan Umum"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
