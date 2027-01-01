"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AUDIT_RETENTION_LABELS,
  AUDIT_RETENTION_VALUES,
  type AuditRetention,
} from "@/lib/system-settings-constants";
import type { KeamananSettings } from "@/lib/system-settings";

interface KeamananSettingsClientProps {
  initialSettings: KeamananSettings;
  canManage: boolean;
  isSuperAdmin: boolean;
}

export function KeamananSettingsClient({
  initialSettings,
  canManage,
  isSuperAdmin,
}: KeamananSettingsClientProps) {
  const router = useRouter();
  const [passwordMinLength, setPasswordMinLength] = useState(
    initialSettings.passwordMinLength
  );
  const [passwordRequireAlphanumeric, setPasswordRequireAlphanumeric] =
    useState(initialSettings.passwordRequireAlphanumeric);
  const [passwordRequireSymbols, setPasswordRequireSymbols] = useState(
    initialSettings.passwordRequireSymbols
  );
  const [lockoutMaxAttempts, setLockoutMaxAttempts] = useState(
    initialSettings.lockoutMaxAttempts
  );
  const [lockoutWindowMinutes, setLockoutWindowMinutes] = useState(
    initialSettings.lockoutWindowMinutes
  );
  const [lockoutDurationMinutes, setLockoutDurationMinutes] = useState(
    initialSettings.lockoutDurationMinutes
  );
  const [sessionTtlDays, setSessionTtlDays] = useState(
    initialSettings.sessionTtlDays
  );
  const [idleTimeoutMinutes, setIdleTimeoutMinutes] = useState(
    initialSettings.idleTimeoutMinutes
  );
  const [auditRetention, setAuditRetention] = useState<AuditRetention>(
    initialSettings.auditRetention ?? "PERMANENT"
  );

  const [submitting, setSubmitting] = useState(false);
  const [confirmMassLogout, setConfirmMassLogout] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/pengaturan/keamanan", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          passwordMinLength: Number(passwordMinLength),
          passwordRequireAlphanumeric,
          passwordRequireSymbols,
          lockoutMaxAttempts: Number(lockoutMaxAttempts),
          lockoutWindowMinutes: Number(lockoutWindowMinutes),
          lockoutDurationMinutes: Number(lockoutDurationMinutes),
          sessionTtlDays: Number(sessionTtlDays),
          idleTimeoutMinutes: Number(idleTimeoutMinutes),
          auditRetention,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan keamanan.");
        return;
      }

      setPasswordMinLength(data.passwordMinLength);
      setPasswordRequireAlphanumeric(data.passwordRequireAlphanumeric);
      setPasswordRequireSymbols(data.passwordRequireSymbols);
      setLockoutMaxAttempts(data.lockoutMaxAttempts);
      setLockoutWindowMinutes(data.lockoutWindowMinutes);
      setLockoutDurationMinutes(data.lockoutDurationMinutes);
      setSessionTtlDays(data.sessionTtlDays);
      setIdleTimeoutMinutes(data.idleTimeoutMinutes);
      setAuditRetention(data.auditRetention ?? "PERMANENT");
      setSuccess("Pengaturan keamanan berhasil disimpan.");
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMassLogout() {
    if (!canManage || !isSuperAdmin) return;
    setError(null);
    setSuccess(null);
    setRevokingAll(true);

    try {
      const res = await fetch("/api/pengaturan/keamanan/paksa-keluar", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal memaksa keluar semua pengguna.");
        return;
      }

      setConfirmMassLogout(false);
      setSuccess(
        `Semua sesi pengguna lain telah dicabut (${data.revokedCount ?? 0} akun terdampak). Sesi Anda tetap aktif.`
      );
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setRevokingAll(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          Pengaturan Keamanan
        </h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Kelola kebijakan kata sandi prospektif, perlindungan brute-force, masa
          berlaku sesi, dan pencabutan sesi massal.
        </p>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Anda hanya memiliki akses lihat. Hubungi Super Admin untuk mengubah
          kebijakan keamanan.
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

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Kebijakan Kata Sandi (Prospektif)
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Berlaku untuk akun baru, penggantian kata sandi, dan reset kata
              sandi. Pengguna lama tidak dipaksa mereset kata sandi saat login.
            </p>
          </div>

          <div>
            <label
              htmlFor="password-min-length"
              className="block text-sm font-medium text-white"
            >
              Panjang Minimal Kata Sandi (8–16 karakter)
            </label>
            <input
              id="password-min-length"
              name="passwordMinLength"
              type="number"
              min={8}
              max={16}
              required
              disabled={!canManage}
              value={passwordMinLength}
              onChange={(e) => setPasswordMinLength(Number(e.target.value))}
              className="mt-1 min-h-[44px] w-full max-w-xs rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-center gap-3 text-sm text-white">
              <input
                id="password-require-alphanumeric"
                type="checkbox"
                disabled={!canManage}
                checked={passwordRequireAlphanumeric}
                onChange={(e) =>
                  setPasswordRequireAlphanumeric(e.target.checked)
                }
                className="h-4 w-4 rounded border-[#2C2C2E] bg-[#121212] accent-[#00E5FF]"
              />
              <span>Wajib mengandung kombinasi huruf dan angka</span>
            </label>

            <label className="flex items-center gap-3 text-sm text-white">
              <input
                id="password-require-symbols"
                type="checkbox"
                disabled={!canManage}
                checked={passwordRequireSymbols}
                onChange={(e) => setPasswordRequireSymbols(e.target.checked)}
                className="h-4 w-4 rounded border-[#2C2C2E] bg-[#121212] accent-[#00E5FF]"
              />
              <span>Wajib mengandung simbol khusus (contoh: !@#$%^&amp;*)</span>
            </label>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Perlindungan Brute-Force (Kunci Akun)
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Akun yang terkunci dapat dibuka lebih awal oleh Super Admin melalui
              halaman Manajemen Pengguna.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="lockout-max-attempts"
                className="block text-sm font-medium text-white"
              >
                Maks. Gagal Login
              </label>
              <input
                id="lockout-max-attempts"
                name="lockoutMaxAttempts"
                type="number"
                min={3}
                max={20}
                required
                disabled={!canManage}
                value={lockoutMaxAttempts}
                onChange={(e) => setLockoutMaxAttempts(Number(e.target.value))}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="lockout-window-minutes"
                className="block text-sm font-medium text-white"
              >
                Jendela Waktu (menit)
              </label>
              <input
                id="lockout-window-minutes"
                name="lockoutWindowMinutes"
                type="number"
                min={1}
                max={120}
                required
                disabled={!canManage}
                value={lockoutWindowMinutes}
                onChange={(e) =>
                  setLockoutWindowMinutes(Number(e.target.value))
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="lockout-duration-minutes"
                className="block text-sm font-medium text-white"
              >
                Durasi Kunci (menit)
              </label>
              <input
                id="lockout-duration-minutes"
                name="lockoutDurationMinutes"
                type="number"
                min={1}
                max={1440}
                required
                disabled={!canManage}
                value={lockoutDurationMinutes}
                onChange={(e) =>
                  setLockoutDurationMinutes(Number(e.target.value))
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Masa Berlaku Sesi &amp; Batas Diam
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Sesi akan kedaluwarsa secara otomatis setelah mencapai batas masa
              berlaku atau tidak ada aktivitas selama batas diam.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="session-ttl-days"
                className="block text-sm font-medium text-white"
              >
                Masa Berlaku Sesi (hari, 1–30)
              </label>
              <input
                id="session-ttl-days"
                name="sessionTtlDays"
                type="number"
                min={1}
                max={30}
                required
                disabled={!canManage}
                value={sessionTtlDays}
                onChange={(e) => setSessionTtlDays(Number(e.target.value))}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="idle-timeout-minutes"
                className="block text-sm font-medium text-white"
              >
                Batas Waktu Diam / Idle Timeout (menit, 5–1440)
              </label>
              <input
                id="idle-timeout-minutes"
                name="idleTimeoutMinutes"
                type="number"
                min={5}
                max={1440}
                required
                disabled={!canManage}
                value={idleTimeoutMinutes}
                onChange={(e) => setIdleTimeoutMinutes(Number(e.target.value))}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
              <p className="mt-1 text-xs text-[#98989D]">
                Default 480 menit (8 jam).
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Retensi Log Aktivitas
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Tentukan berapa lama catatan Log Aktivitas disimpan sebelum
              dibersihkan otomatis. Pilihan Permanen tidak pernah menghapus log.
            </p>
          </div>

          <div>
            <label
              htmlFor="audit-retention"
              className="block text-sm font-medium text-white"
            >
              Periode Retensi
            </label>
            <select
              id="audit-retention"
              name="auditRetention"
              disabled={!canManage}
              value={auditRetention}
              onChange={(e) =>
                setAuditRetention(e.target.value as AuditRetention)
              }
              className="mt-1 min-h-[44px] w-full max-w-xs rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            >
              {AUDIT_RETENTION_VALUES.map((val) => (
                <option key={val} value={val}>
                  {AUDIT_RETENTION_LABELS[val]}
                </option>
              ))}
            </select>
          </div>

          {canManage && (
            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] rounded-lg bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
              >
                {submitting ? "Menyimpan..." : "Simpan Pengaturan Keamanan"}
              </button>
            </div>
          )}
        </section>
      </form>

      {canManage && isSuperAdmin && (
        <section className="rounded-2xl border border-[#FF453A]/40 bg-[#1E1E1E] p-6">
          <h2 className="text-lg font-semibold text-white">
            Paksa Keluar Semua Pengguna
          </h2>
          <p className="mt-1 text-sm text-[#98989D]">
            Mencabut seluruh sesi aktif pengguna lain secara instan. Akun Super
            Admin yang sedang Anda gunakan tetap masuk.
          </p>

          {!confirmMassLogout ? (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setConfirmMassLogout(true)}
                className="min-h-[44px] rounded-lg border border-[#FF453A]/60 bg-[#3A1C1C] px-4 py-2.5 text-sm font-semibold text-rose-200 hover:bg-[#4A2222]"
              >
                Paksa Keluar Semua Pengguna
              </button>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-[#FF453A]/40 bg-[#121212] p-4">
              <p className="w-full text-sm text-rose-200">
                Yakin ingin memaksa keluar seluruh pengguna lain sekarang?
              </p>
              <button
                type="button"
                disabled={revokingAll}
                onClick={handleMassLogout}
                className="min-h-[40px] rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-50"
              >
                {revokingAll ? "Memproses..." : "Ya, Paksa Keluar Semua"}
              </button>
              <button
                type="button"
                disabled={revokingAll}
                onClick={() => setConfirmMassLogout(false)}
                className="min-h-[40px] rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm font-medium text-[#98989D] hover:text-white"
              >
                Batal
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
