"use client";

import { Bell, Save } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  NOTIFICATION_GROUP_DESCRIPTIONS,
  NOTIFICATION_GROUP_LABELS,
  type NotificationGroup,
  type NotifikasiSettings,
} from "@/lib/notifications-constants";

interface NotifikasiSettingsClientProps {
  initialSettings: NotifikasiSettings;
  canManage: boolean;
}

const GROUP_FIELD_MAP: readonly {
  group: NotificationGroup;
  field: keyof NotifikasiSettings;
}[] = [
  { group: "LOW_STOCK", field: "lowStock" },
  { group: "APPROVAL", field: "approval" },
  { group: "OPERATIONAL", field: "operational" },
  { group: "SECURITY", field: "security" },
];

export function NotifikasiSettingsClient({
  initialSettings,
  canManage,
}: NotifikasiSettingsClientProps) {
  const [settings, setSettings] = useState<NotifikasiSettings>(initialSettings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/pengaturan/notifikasi", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = (await res.json().catch(() => ({}))) as NotifikasiSettings & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan notifikasi.");
        return;
      }
      setSettings({
        lowStock: Boolean(data.lowStock),
        approval: Boolean(data.approval),
        operational: Boolean(data.operational),
        security: Boolean(data.security),
      });
      setSuccess(
        "Pengaturan Notifikasi berhasil disimpan dan dicatat ke Log Sistem."
      );
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-6 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
    >
      <header className="border-b border-[#2C2C2E] pb-4">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-[#00E5FF]" strokeWidth={1.7} />
          <h1 className="text-xl font-semibold text-white">
            Pengaturan Notifikasi Global
          </h1>
        </div>
        <p className="mt-1 text-sm text-[#98989D]">
          Aktifkan atau nonaktifkan 4 kelompok pemicu notifikasi in-app untuk
          seluruh pengguna. Notifikasi hanya dikirim ke pengguna aktif yang
          memiliki Hak Akses terkait.
        </p>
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

      <div className="space-y-3">
        {GROUP_FIELD_MAP.map(({ group, field }) => (
          <label
            key={group}
            className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4"
          >
            <div className="space-y-1">
              <div className="text-sm font-medium text-white">
                {NOTIFICATION_GROUP_LABELS[group]}
              </div>
              <p className="text-xs text-[#98989D]">
                {NOTIFICATION_GROUP_DESCRIPTIONS[group]}
              </p>
            </div>
            <input
              type="checkbox"
              data-testid={`global-notif-toggle-${field}`}
              checked={settings[field]}
              disabled={!canManage || saving}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, [field]: e.target.checked }))
              }
              className="mt-1 h-4 w-4 shrink-0 accent-[#00E5FF]"
            />
          </label>
        ))}
      </div>

      {canManage && (
        <div className="flex justify-end border-t border-[#2C2C2E] pt-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? "Menyimpan..." : "Simpan Pengaturan"}
          </button>
        </div>
      )}
    </form>
  );
}
