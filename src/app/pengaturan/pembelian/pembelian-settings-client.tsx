"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { PembelianSettings } from "@/lib/system-settings-constants";

interface PembelianSettingsClientProps {
  initialSettings: PembelianSettings;
  canManage: boolean;
}

export function PembelianSettingsClient({
  initialSettings,
  canManage,
}: PembelianSettingsClientProps) {
  const router = useRouter();
  const [defaultPpnPercent, setDefaultPpnPercent] = useState(
    String(initialSettings.defaultPpnPercent)
  );
  const [defaultPaymentTermsDays, setDefaultPaymentTermsDays] = useState(
    String(initialSettings.defaultPaymentTermsDays)
  );
  const [overduePoGraceDays, setOverduePoGraceDays] = useState(
    String(initialSettings.overduePoGraceDays)
  );
  const [requirePrApproval, setRequirePrApproval] = useState(
    initialSettings.requirePrApproval
  );
  const [requirePoApproval, setRequirePoApproval] = useState(
    initialSettings.requirePoApproval
  );
  const [poApprovalThresholdIdr, setPoApprovalThresholdIdr] = useState(
    String(initialSettings.poApprovalThresholdIdr)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;
    setError(null);
    setSuccess(null);
    setSaving(true);

    try {
      const res = await fetch("/api/pengaturan/pembelian", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          defaultPpnPercent: Number(defaultPpnPercent),
          defaultPaymentTermsDays: Number(defaultPaymentTermsDays),
          overduePoGraceDays: Number(overduePoGraceDays),
          requirePrApproval,
          requirePoApproval,
          poApprovalThresholdIdr: Number(poApprovalThresholdIdr || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan pembelian.");
        return;
      }
      setSuccess(
        "Pengaturan Pembelian berhasil disimpan dan berlaku untuk dokumen baru."
      );
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          Pengaturan Pembelian
        </h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Atur nilai bawaan PPN, termin pembayaran, masa tenggang keterlambatan
          PO, serta kebijakan persetujuan Permintaan Pembelian (PR) dan Pesanan
          Pembelian (PO). Perubahan berlaku prospektif tanpa mengubah dokumen
          lama.
        </p>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Anda hanya memiliki akses lihat. Hubungi administrator yang memiliki
          hak akses pengaturan untuk mengubah kebijakan pembelian.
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
        className="space-y-6 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-6"
      >
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-white">
            Nilai Bawaan Dokumen Pembelian
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="default-ppn"
                className="block text-xs font-medium text-[#98989D]"
              >
                PPN Bawaan (%)
              </label>
              <input
                id="default-ppn"
                type="number"
                step="0.01"
                min={0}
                max={100}
                required
                disabled={!canManage}
                value={defaultPpnPercent}
                onChange={(e) => setDefaultPpnPercent(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="default-terms"
                className="block text-xs font-medium text-[#98989D]"
              >
                Termin Pembayaran (Hari)
              </label>
              <input
                id="default-terms"
                type="number"
                step="1"
                min={0}
                max={365}
                required
                disabled={!canManage}
                value={defaultPaymentTermsDays}
                onChange={(e) => setDefaultPaymentTermsDays(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="overdue-grace"
                className="block text-xs font-medium text-[#98989D]"
              >
                Toleransi Terlambat PO (Hari)
              </label>
              <input
                id="overdue-grace"
                type="number"
                step="1"
                min={0}
                max={90}
                required
                disabled={!canManage}
                value={overduePoGraceDays}
                onChange={(e) => setOverduePoGraceDays(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        <hr className="border-[#2C2C2E]" />

        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-white">
            Kebijakan Persetujuan Pembelian
          </h2>

          <label className="flex items-start gap-3 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={requirePrApproval}
              onChange={(e) => setRequirePrApproval(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#2C2C2E] accent-[#00E5FF]"
            />
            <div>
              <span className="block text-sm font-medium text-white">
                Wajib Persetujuan untuk Permintaan Pembelian (PR)
              </span>
              <span className="block text-xs text-[#98989D]">
                Jika aktif, PR yang diajukan masuk ke antrean Persetujuan
                sebelum berstatus Disetujui.
              </span>
            </div>
          </label>

          <div className="space-y-3 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={requirePoApproval}
                onChange={(e) => setRequirePoApproval(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-[#2C2C2E] accent-[#00E5FF]"
              />
              <div>
                <span className="block text-sm font-medium text-white">
                  Wajib Persetujuan untuk Pesanan Pembelian (PO)
                </span>
                <span className="block text-xs text-[#98989D]">
                  Jika aktif, PO dengan total nilai &ge; ambang batas wajib
                  disetujui sebelum berstatus Diterbitkan.
                </span>
              </div>
            </label>

            {requirePoApproval && (
              <div className="pl-7">
                <label
                  htmlFor="po-threshold"
                  className="block text-xs font-medium text-[#98989D]"
                >
                  Ambang Batas Nilai PO (IDR) — 0 berarti semua PO wajib
                  disetujui
                </label>
                <input
                  id="po-threshold"
                  type="number"
                  step="1"
                  min={0}
                  disabled={!canManage}
                  value={poApprovalThresholdIdr}
                  onChange={(e) => setPoApprovalThresholdIdr(e.target.value)}
                  className="mt-1.5 min-h-[40px] w-full max-w-xs rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
                />
              </div>
            )}
          </div>
        </div>

        {canManage && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-lg bg-[#00E5FF] px-5 py-2 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {saving ? "Menyimpan..." : "Simpan Pengaturan"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
