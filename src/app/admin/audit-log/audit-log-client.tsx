"use client";

import Link from "next/link";
import { useState } from "react";
import { SignOutButton } from "@/components/sign-out-button";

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
  SETTINGS_UPDATE: "Perbarui Pengaturan Toko",
};

export function AuditLogClient({ initialLogs }: { initialLogs: AuditLogRow[] }) {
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
    <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Audit Log</h1>
          <p className="text-sm text-slate-600">
            Catatan aktivitas administratif sensitif dan pemulihan kata sandi.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Beranda
          </Link>
          <Link
            href="/admin/users"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Manajemen Pengguna
          </Link>
          <SignOutButton />
        </div>
      </header>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <label htmlFor="action-filter" className="text-sm font-medium text-slate-700">
            Filter Aksi:
          </label>
          <select
            id="action-filter"
            value={actionFilter}
            onChange={(e) => handleFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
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
        {loading && <span className="text-xs text-slate-500">Memuat...</span>}
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Aksi</th>
                <th className="px-4 py-3">Aktor</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Belum ada catatan audit log.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                      {new Date(log.createdAt).toLocaleString("id-ID")}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                        {ACTION_LABELS[log.action] ?? log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {log.actorUsername}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {log.targetUsername ?? "-"}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{log.details ?? "-"}</td>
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
