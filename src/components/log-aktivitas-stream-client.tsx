"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_STREAM_TABS,
  type ActivityLogItem,
  type AuditStream,
  type AuditStreamMeta,
} from "@/lib/audit-constants";

interface ActorOption {
  id: number;
  username: string;
  namaLengkap: string | null;
}

interface PaginationState {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface LogAktivitasStreamClientProps {
  streamMeta: AuditStreamMeta;
  initialItems: ActivityLogItem[];
  initialPagination: PaginationState;
  actorOptions: ActorOption[];
  actionOptions: string[];
}

function formatWibDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function buildQueryParams(params: {
  stream: AuditStream;
  from: string;
  to: string;
  actorUserId: string;
  action: string;
  q: string;
  page?: number;
  pageSize?: number;
  format?: "csv" | "xlsx";
}): URLSearchParams {
  const sp = new URLSearchParams();
  sp.set("stream", params.stream);
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.actorUserId) sp.set("actorUserId", params.actorUserId);
  if (params.action) sp.set("action", params.action);
  if (params.q.trim()) sp.set("q", params.q.trim());
  if (params.page) sp.set("page", String(params.page));
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  if (params.format) sp.set("format", params.format);
  return sp;
}

export function LogAktivitasStreamClient({
  streamMeta,
  initialItems,
  initialPagination,
  actorOptions,
  actionOptions,
}: LogAktivitasStreamClientProps) {
  const [items, setItems] = useState<ActivityLogItem[]>(initialItems);
  const [pagination, setPagination] = useState<PaginationState>(initialPagination);

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [actorUserId, setActorUserId] = useState("");
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  async function fetchLogs(nextPage = 1, overrides?: {
    from?: string;
    to?: string;
    actorUserId?: string;
    action?: string;
    q?: string;
  }) {
    setLoading(true);
    setError(null);
    try {
      const sp = buildQueryParams({
        stream: streamMeta.stream,
        from: overrides?.from ?? from,
        to: overrides?.to ?? to,
        actorUserId: overrides?.actorUserId ?? actorUserId,
        action: overrides?.action ?? action,
        q: overrides?.q ?? q,
        page: nextPage,
        pageSize: pagination.pageSize,
      });

      const res = await fetch(`/api/log-aktivitas?${sp.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error ?? "Gagal memuat Log Aktivitas.");
        return;
      }

      const data = (await res.json()) as {
        items: ActivityLogItem[];
        pagination: PaginationState;
      };
      setItems(data.items);
      setPagination(data.pagination);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }

  function handleFilterSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void fetchLogs(1);
  }

  function handleReset() {
    setFrom("");
    setTo("");
    setActorUserId("");
    setAction("");
    setQ("");
    void fetchLogs(1, {
      from: "",
      to: "",
      actorUserId: "",
      action: "",
      q: "",
    });
  }

  const csvExportHref = `/api/log-aktivitas/export?${buildQueryParams({
    stream: streamMeta.stream,
    from,
    to,
    actorUserId,
    action,
    q,
    format: "csv",
  }).toString()}`;

  const xlsxExportHref = `/api/log-aktivitas/export?${buildQueryParams({
    stream: streamMeta.stream,
    from,
    to,
    actorUserId,
    action,
    q,
    format: "xlsx",
  }).toString()}`;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-[#2C2C2E] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            {streamMeta.label}
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">{streamMeta.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={csvExportHref}
            download
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-xs font-medium text-white hover:border-[#00E5FF] hover:text-[#00E5FF]"
          >
            Ekspor CSV
          </a>
          <a
            href={xlsxExportHref}
            download
            className="inline-flex min-h-[40px] items-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-xs font-medium text-white hover:border-[#00E5FF] hover:text-[#00E5FF]"
          >
            Ekspor XLSX
          </a>
        </div>
      </header>

      {/* 4-Stream Navigation Tabs */}
      <nav
        aria-label="Aliran Log Aktivitas"
        className="flex flex-wrap gap-2 border-b border-[#2C2C2E] pb-3"
      >
        {AUDIT_STREAM_TABS.map((tab) => {
          const active = tab.stream === streamMeta.stream;
          return (
            <Link
              key={tab.stream}
              href={tab.href}
              className={`inline-flex min-h-[40px] items-center rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-[#00E5FF] text-[#121212]"
                  : "border border-[#2C2C2E] bg-[#1E1E1E] text-[#98989D] hover:text-white"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {/* Filter Bar */}
      <form
        onSubmit={handleFilterSubmit}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:grid-cols-2 lg:grid-cols-6"
      >
        <div>
          <label htmlFor="log-from" className="block text-xs text-[#98989D]">
            Dari Tanggal (WIB)
          </label>
          <input
            id="log-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="log-to" className="block text-xs text-[#98989D]">
            Sampai Tanggal (WIB)
          </label>
          <input
            id="log-to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="log-actor" className="block text-xs text-[#98989D]">
            Pengguna
          </label>
          <select
            id="log-actor"
            value={actorUserId}
            onChange={(e) => setActorUserId(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Pengguna</option>
            {actorOptions.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.username}
                {u.namaLengkap ? ` (${u.namaLengkap})` : ""}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="log-action" className="block text-xs text-[#98989D]">
            Aksi
          </label>
          <select
            id="log-action"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          >
            <option value="">Semua Aksi</option>
            {actionOptions.map((code) => (
              <option key={code} value={code}>
                {AUDIT_ACTION_LABELS[code] ?? code}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="log-search" className="block text-xs text-[#98989D]">
            Cari (Nomor Dokumen / Kode SKU / Detail)
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input
              id="log-search"
              type="search"
              placeholder="Contoh: INB-2026, SKU-001..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="min-h-[40px] rounded-lg bg-[#00E5FF] px-4 py-1.5 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              Terapkan
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleReset}
              className="min-h-[40px] rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-sm text-[#98989D] hover:text-white disabled:opacity-50"
            >
              Reset
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Read-Only Append-Only Table */}
      <section className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="flex items-center justify-between border-b border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Menampilkan {items.length} dari {pagination.total} catatan (hanya
            baca — catatan log tidak dapat diubah atau dihapus)
          </span>
          {loading && <span>Memuat...</span>}
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-sm">
            <thead className="bg-[#121212] text-left text-xs font-medium text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Waktu (WIB)</th>
                <th className="px-4 py-3">Aksi</th>
                <th className="px-4 py-3">Aktor</th>
                <th className="px-4 py-3">Nomor Dokumen / Entitas</th>
                <th className="px-4 py-3">Detail</th>
                <th className="px-4 py-3">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-[#98989D]"
                  >
                    Belum ada catatan pada aliran ini.
                  </td>
                </tr>
              ) : (
                items.map((log) => {
                  const hasMetadata =
                    log.metadata !== null &&
                    Object.keys(log.metadata).length > 0;
                  const isExpanded = expandedId === log.id;
                  return (
                    <tr key={log.id} className="align-top hover:bg-[#252525]/60">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#98989D]">
                        {formatWibDateTime(log.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex rounded bg-[#252525] px-2 py-0.5 text-xs font-medium text-white">
                          {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">
                          {log.actorUsername}
                        </div>
                        {log.targetUsername && (
                          <div className="text-xs text-[#98989D]">
                            Target: {log.targetUsername}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-white">
                        {log.documentNumber ? (
                          <span className="font-mono text-[#00E5FF]">
                            {log.documentNumber}
                          </span>
                        ) : log.entityType ? (
                          <span className="text-[#98989D]">
                            {log.entityType}
                            {log.entityId ? ` #${log.entityId}` : ""}
                          </span>
                        ) : (
                          <span className="text-[#636366]">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#98989D]">
                        <div>{log.details ?? "-"}</div>
                        {hasMetadata && (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId(isExpanded ? null : log.id)
                              }
                              className="text-xs text-[#00E5FF] hover:underline"
                            >
                              {isExpanded
                                ? "Sembunyikan metadata"
                                : "Lihat metadata"}
                            </button>
                            {isExpanded && (
                              <pre className="mt-2 max-w-md overflow-x-auto rounded-lg border border-[#2C2C2E] bg-[#121212] p-2.5 font-mono text-xs text-[#E5E5EA]">
                                {JSON.stringify(log.metadata, null, 2)}
                              </pre>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#98989D]">
                        {log.ipAddress ?? "-"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D]">
          <span>
            Halaman {pagination.page} dari {pagination.totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || pagination.page <= 1}
              onClick={() => void fetchLogs(pagination.page - 1)}
              className="min-h-[36px] rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-white hover:border-[#00E5FF] disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={loading || pagination.page >= pagination.totalPages}
              onClick={() => void fetchLogs(pagination.page + 1)}
              className="min-h-[36px] rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-white hover:border-[#00E5FF] disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
