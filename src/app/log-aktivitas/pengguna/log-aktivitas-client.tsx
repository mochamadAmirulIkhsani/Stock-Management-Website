"use client";

import { useState } from "react";

export interface AuditLogRow {
  id: number;
  actorUserId: number | null;
  actorUsername: string;
  action: string;
  targetUserId: number | null;
  targetUsername: string | null;
  details: string | null;
  createdAt: string;
}

const ACTION_LABELS: Record<string, string> = {
  USER_CREATE: "Buat Pengguna",
  USER_UPDATE: "Perbarui Pengguna",
  USER_DEACTIVATE: "Nonaktifkan Pengguna",
  USER_REACTIVATE: "Aktifkan Pengguna",
  PASSWORD_RESET: "Reset Kata Sandi",
  STOK_OPNAME: "Stok Opname",
  MUTASI_VOID: "Void Mutasi",
  SETTINGS_UPDATE: "Perbarui Pengaturan",
  ROLE_CREATE: "Buat Peran",
  ROLE_UPDATE: "Perbarui Peran",
  ROLE_DELETE: "Hapus Peran",
};

export function LogAktivitasClient({
  initialLogs,
}: {
  initialLogs: AuditLogRow[];
}) {
  const [logs, setLogs] = useState<AuditLogRow[]>(initialLogs);
  const [actionFilter, setActionFilter] = useState<string>("");
  const [loading, setLoading] = useState(false);

  async function handleFilterChange(nextAction: string) {
    setActionFilter(nextAction);
    setLoading(true);
    try {
      const url = nextAction
        ? `/api/admin/audit-logs?action=${encodeURIComponent(nextAction)}`
        : "/api/admin/audit-logs";
      const res = await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as { logs: AuditLogRow[] };
        setLogs(data.logs);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header className="border-b border-[#2C2C2E] pb-4">
        <h1 className="text-2xl font-semibold text-white">
          Log Aktivitas Pengguna
        </h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Catatan aktivitas administratif sensitif, perubahan peran, pengaturan,
          dan pemulihan kata sandi.
        </p>
      </header>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <label
            htmlFor="action-filter"
            className="text-sm font-medium text-white"
          >
            Filter Aksi:
          </label>
          <select
            id="action-filter"
            value={actionFilter}
            onChange={(e) => handleFilterChange(e.target.value)}
            className="rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Aksi</option>
            <option value="USER_CREATE">USER_CREATE</option>
            <option value="USER_UPDATE">USER_UPDATE</option>
            <option value="USER_DEACTIVATE">USER_DEACTIVATE</option>
            <option value="USER_REACTIVATE">USER_REACTIVATE</option>
            <option value="PASSWORD_RESET">PASSWORD_RESET</option>
            <option value="STOK_OPNAME">STOK_OPNAME</option>
            <option value="MUTASI_VOID">MUTASI_VOID</option>
            <option value="SETTINGS_UPDATE">SETTINGS_UPDATE</option>
          </select>
        </div>
        {loading && <span className="text-xs text-[#98989D]">Memuat...</span>}
      </div>

      <section className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
            <thead className="bg-[#121212] text-left text-xs font-medium text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Aksi</th>
                <th className="px-4 py-3">Aktor</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {logs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-[#98989D]"
                  >
                    Belum ada catatan aktivitas.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#252525]/60">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[#98989D]">
                      {new Date(log.createdAt).toLocaleString("id-ID")}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="inline-flex rounded bg-[#252525] px-2 py-0.5 text-xs font-medium text-white">
                        {ACTION_LABELS[log.action] ?? log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      {log.actorUsername}
                    </td>
                    <td className="px-4 py-3 text-white">
                      {log.targetUsername ?? "-"}
                    </td>
                    <td className="px-4 py-3 text-[#98989D]">
                      {log.details ?? "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
