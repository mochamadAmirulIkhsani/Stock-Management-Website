"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, ArrowLeft, Clock, Filter, User } from "lucide-react";
import type {
  UserActivityHistoryItem,
  UserActivitySummary,
} from "@/lib/user-activity";

interface UserActivityClientProps {
  initialSummaries: UserActivitySummary[];
  initialSelectedUserId: number | null;
  initialHistory: UserActivityHistoryItem[];
}

const ACTION_OPTIONS = [
  { value: "", label: "Semua Aksi" },
  { value: "USER_CREATE", label: "USER_CREATE" },
  { value: "USER_UPDATE", label: "USER_UPDATE" },
  { value: "USER_DEACTIVATE", label: "USER_DEACTIVATE" },
  { value: "USER_REACTIVATE", label: "USER_REACTIVATE" },
  { value: "PASSWORD_RESET", label: "PASSWORD_RESET" },
  { value: "PASSWORD_CHANGE", label: "PASSWORD_CHANGE" },
  { value: "STOK_OPNAME", label: "STOK_OPNAME" },
  { value: "MUTASI_VOID", label: "MUTASI_VOID" },
  { value: "SETTINGS_UPDATE", label: "SETTINGS_UPDATE" },
  { value: "BACKUP_DOWNLOAD", label: "BACKUP_DOWNLOAD" },
];

function formatDateTime(value: string | null): string {
  if (!value) return "Belum pernah";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export function UserActivityClient({
  initialSummaries,
  initialSelectedUserId,
  initialHistory,
}: UserActivityClientProps) {
  const [summaries, setSummaries] =
    useState<UserActivitySummary[]>(initialSummaries);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(
    initialSelectedUserId
  );
  const [actionFilter, setActionFilter] = useState<string>("");
  const [history, setHistory] =
    useState<UserActivityHistoryItem[]>(initialHistory);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedUser =
    selectedUserId !== null
      ? summaries.find((s) => s.id === selectedUserId) ?? null
      : null;

  async function fetchActivity(nextUserId: number | null, nextAction: string) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (nextUserId !== null) qs.set("userId", String(nextUserId));
      if (nextAction) qs.set("action", nextAction);

      const res = await fetch(`/api/admin/users/activity?${qs.toString()}`);
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        summaries?: UserActivitySummary[];
        history?: UserActivityHistoryItem[];
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal memuat aktivitas pengguna.");
        return;
      }

      if (data.summaries) setSummaries(data.summaries);
      if (data.history) setHistory(data.history);
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setLoading(false);
    }
  }

  function handleSelectUser(userId: number | null) {
    setSelectedUserId(userId);
    void fetchActivity(userId, actionFilter);
  }

  function handleActionChange(nextAction: string) {
    setActionFilter(nextAction);
    void fetchActivity(selectedUserId, nextAction);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C2C2E] pb-4">
        <div>
          <Link
            href="/pengguna"
            className="inline-flex items-center gap-1.5 text-xs text-[#98989D] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Daftar Pengguna
          </Link>
          <h1 className="mt-2 text-2xl font-semibold text-white">
            Aktivitas Pengguna
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Ringkasan waktu login terakhir dan riwayat aktivitas per akun pengguna.
          </p>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-5 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#2C2C2E] px-4 py-3">
            <h2 className="text-sm font-semibold text-white">
              Ringkasan Per Akun ({summaries.length})
            </h2>
            {selectedUserId !== null && (
              <button
                type="button"
                onClick={() => handleSelectUser(null)}
                className="text-xs text-[#00E5FF] hover:underline"
              >
                Tampilkan Semua
              </button>
            )}
          </div>
          <div className="divide-y divide-[#2C2C2E] max-h-[640px] overflow-y-auto">
            {summaries.map((u) => {
              const isSelected = u.id === selectedUserId;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleSelectUser(u.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors hover:bg-[#252525] ${
                    isSelected
                      ? "bg-[#252525] border-l-2 border-l-[#00E5FF]"
                      : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-white">
                        {u.namaLengkap || u.username}
                      </div>
                      <div className="truncate font-mono text-xs text-[#98989D]">
                        @{u.username} · {u.roleName}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        u.isActive
                          ? "bg-[#32D74B]/10 text-[#32D74B]"
                          : "bg-[#3A1C1C] text-[#FF453A]"
                      }`}
                    >
                      {u.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#98989D]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3.5 w-3.5" />
                      Login: {formatDateTime(u.lastLoginAt)}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums text-white">
                      <Activity className="h-3.5 w-3.5 text-[#00E5FF]" />
                      {u.totalActions} aktivitas
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-7 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C2C2E] px-4 py-3">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#00E5FF]" />
              <h2 className="text-sm font-semibold text-white">
                {selectedUser
                  ? `Riwayat Akun: ${selectedUser.namaLengkap || selectedUser.username} (@${selectedUser.username})`
                  : "Riwayat Aktivitas Seluruh Akun"}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-[#98989D]" />
              <select
                value={actionFilter}
                onChange={(e) => handleActionChange(e.target.value)}
                aria-label="Filter jenis aksi"
                className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
              >
                {ACTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedUser && (
            <div className="grid grid-cols-2 gap-3 border-b border-[#2C2C2E] bg-[#121212] px-4 py-3 text-xs sm:grid-cols-3">
              <div>
                <p className="text-[#98989D]">Login Terakhir</p>
                <p className="mt-0.5 font-medium text-white tabular-nums">
                  {formatDateTime(selectedUser.lastLoginAt)}
                </p>
              </div>
              <div>
                <p className="text-[#98989D]">Aktivitas Terakhir</p>
                <p className="mt-0.5 font-medium text-white tabular-nums">
                  {formatDateTime(selectedUser.lastActivityAt)}
                </p>
              </div>
              <div>
                <p className="text-[#98989D]">Total Catatan Audit</p>
                <p className="mt-0.5 font-medium text-[#00E5FF] tabular-nums">
                  {selectedUser.totalActions}
                </p>
              </div>
            </div>
          )}

          <div className="divide-y divide-[#2C2C2E] max-h-[560px] overflow-y-auto">
            {loading ? (
              <div className="px-4 py-8 text-center text-sm text-[#98989D]">
                Memuat riwayat aktivitas...
              </div>
            ) : history.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-[#98989D]">
                Belum ada catatan aktivitas yang cocok.
              </div>
            ) : (
              history.map((item) => {
                const isActor =
                  selectedUserId !== null && item.actorUserId === selectedUserId;
                const isTarget =
                  selectedUserId !== null &&
                  item.targetUserId === selectedUserId;
                return (
                  <div key={item.id} className="px-4 py-3.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#252525] px-2 py-0.5 font-mono text-xs font-medium text-[#00E5FF]">
                          {item.action}
                        </span>
                        {isActor && (
                          <span className="rounded bg-[#32D74B]/10 px-1.5 py-0.5 text-[11px] text-[#32D74B]">
                            Sebagai Pelaku
                          </span>
                        )}
                        {isTarget && !isActor && (
                          <span className="rounded bg-[#FF453A]/10 px-1.5 py-0.5 text-[11px] text-[#FF453A]">
                            Sebagai Target
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-[#98989D] tabular-nums">
                        {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-white">
                      {item.details || "-"}
                    </p>
                    <p className="mt-1 text-xs text-[#98989D]">
                      Pelaku:{" "}
                      <span className="font-mono text-white">
                        @{item.actorUsername}
                      </span>
                      {item.targetUsername && (
                        <>
                          {" "}
                          · Target:{" "}
                          <span className="font-mono text-white">
                            @{item.targetUsername}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
