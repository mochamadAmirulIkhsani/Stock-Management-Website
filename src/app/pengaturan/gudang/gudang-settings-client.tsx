"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  TRANSFER_MODES,
  TRANSFER_MODE_LABELS,
  type GudangSettings,
  type TransferMode,
} from "@/lib/gudang-constants";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
}

interface GudangSettingsClientProps {
  initialSettings: GudangSettings;
  warehouses: WarehouseOption[];
  canManage: boolean;
}

export function GudangSettingsClient({
  initialSettings,
  warehouses,
  canManage,
}: GudangSettingsClientProps) {
  const router = useRouter();
  const [defaultGudangId, setDefaultGudangId] = useState<string>(
    initialSettings.defaultGudangId ? String(initialSettings.defaultGudangId) : ""
  );
  const [amberPct, setAmberPct] = useState<string>(
    String(initialSettings.capacityWarningAmberPct)
  );
  const [redPct, setRedPct] = useState<string>(
    String(initialSettings.capacityWarningRedPct)
  );
  const [defaultTransferMode, setDefaultTransferMode] = useState<TransferMode>(
    initialSettings.defaultTransferMode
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
      const res = await fetch("/api/pengaturan/gudang", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          defaultGudangId: defaultGudangId ? Number(defaultGudangId) : null,
          capacityWarningAmberPct: Number(amberPct),
          capacityWarningRedPct: Number(redPct),
          defaultTransferMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan gudang.");
        return;
      }

      setDefaultGudangId(
        data.defaultGudangId ? String(data.defaultGudangId) : ""
      );
      setAmberPct(String(data.capacityWarningAmberPct));
      setRedPct(String(data.capacityWarningRedPct));
      setDefaultTransferMode(data.defaultTransferMode);
      setSuccess("Pengaturan gudang berhasil disimpan.");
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
        <h1 className="text-2xl font-semibold text-white">Pengaturan Gudang</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Atur Gudang default aktif, ambang peringatan lunak kapasitas gudang,
          serta mode default untuk dokumen Transfer Stok.
        </p>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Anda hanya memiliki akses lihat. Hubungi administrator yang memiliki
          hak akses pengaturan untuk mengubah pengaturan.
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
        <div>
          <label
            htmlFor="gudang-default"
            className="block text-sm font-medium text-white"
          >
            Gudang Default Aktif
          </label>
          <select
            id="gudang-default"
            disabled={!canManage}
            value={defaultGudangId}
            onChange={(e) => setDefaultGudangId(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={String(w.id)}>
                {w.kodeGudang} — {w.namaGudang}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="gudang-amber-pct"
              className="block text-sm font-medium text-white"
            >
              Ambang Peringatan Kuning / Amber (%)
            </label>
            <input
              id="gudang-amber-pct"
              type="number"
              min="1"
              max="1000"
              step="1"
              disabled={!canManage}
              value={amberPct}
              onChange={(e) => setAmberPct(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            />
          </div>
          <div>
            <label
              htmlFor="gudang-red-pct"
              className="block text-sm font-medium text-white"
            >
              Ambang Peringatan Merah (%)
            </label>
            <input
              id="gudang-red-pct"
              type="number"
              min="1"
              max="1000"
              step="1"
              disabled={!canManage}
              value={redPct}
              onChange={(e) => setRedPct(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="gudang-transfer-mode"
            className="block text-sm font-medium text-white"
          >
            Mode Default Transfer Stok
          </label>
          <select
            id="gudang-transfer-mode"
            disabled={!canManage}
            value={defaultTransferMode}
            onChange={(e) =>
              setDefaultTransferMode(e.target.value as TransferMode)
            }
            className="mt-1 min-h-[44px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
          >
            {TRANSFER_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {TRANSFER_MODE_LABELS[mode]}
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
              {submitting ? "Menyimpan..." : "Simpan Pengaturan Gudang"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
