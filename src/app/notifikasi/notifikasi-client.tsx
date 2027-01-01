"use client";

import {
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import {
  NOTIFICATION_GROUPS,
  NOTIFICATION_GROUP_LABELS,
  type NotificationItemView,
} from "@/lib/notifications-constants";

interface NotifikasiListData {
  items: NotificationItemView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  unreadCount: number;
}

function formatWibDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date) + " WIB"
  );
}

export function NotifikasiClient({
  initialData,
}: {
  initialData: NotifikasiListData;
}) {
  const router = useRouter();
  const [data, setData] = useState<NotifikasiListData>(initialData);
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const [group, setGroup] = useState<string>("ALL");
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(
    async (nextFilter: "all" | "unread" | "read", nextGroup: string, page: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          filter: nextFilter,
          page: String(page),
          pageSize: "20",
        });
        if (nextGroup !== "ALL") {
          params.set("group", nextGroup);
        }
        const res = await fetch(`/api/notifikasi?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as NotifikasiListData;
        setData(json);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  async function handleMarkRead(item: NotificationItemView, navigate: boolean) {
    if (!item.isRead) {
      const res = await fetch(`/api/notifikasi/${item.id}/read`, {
        method: "PATCH",
      });
      if (res.ok) {
        const json = (await res.json()) as { unreadCount?: number };
        setData((prev) => ({
          ...prev,
          unreadCount:
            typeof json.unreadCount === "number"
              ? json.unreadCount
              : Math.max(0, prev.unreadCount - 1),
          items: prev.items.map((n) =>
            n.id === item.id
              ? { ...n, isRead: true, readAt: new Date().toISOString() }
              : n
          ),
        }));
      }
    }
    if (navigate && item.href) {
      router.push(item.href);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || data.unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifikasi/read-all", { method: "POST" });
      if (res.ok) {
        await loadNotifications(filter, group, 1);
      }
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-[#2C2C2E] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <Bell className="h-5 w-5 text-[#00E5FF]" strokeWidth={1.7} />
            <h1 className="text-2xl font-semibold text-white">Notifikasi</h1>
            {data.unreadCount > 0 && (
              <span
                data-testid="inbox-unread-badge"
                className="rounded-full bg-[#00E5FF]/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#00E5FF]"
              >
                {data.unreadCount} belum dibaca
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-[#98989D]">
            Notifikasi yang sudah dibaca akan dibersihkan otomatis setelah 90
            hari.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/akun/pengaturan"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#252525]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#00E5FF]" />
            Preferensi Pribadi
          </Link>
          <button
            type="button"
            data-testid="mark-all-read-btn"
            onClick={handleMarkAllRead}
            disabled={markingAll || data.unreadCount === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#00E5FF] px-3.5 py-2 text-xs font-semibold text-[#121212] transition-colors hover:bg-[#33ECFF] disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" />
            {markingAll ? "Memproses..." : "Tandai Semua Dibaca"}
          </button>
        </div>
      </header>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "all", label: "Semua" },
              { id: "unread", label: "Belum Dibaca" },
              { id: "read", label: "Sudah Dibaca" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                void loadNotifications(tab.id, group, 1);
              }}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                filter === tab.id
                  ? "border border-[#00E5FF]/40 bg-[#00E5FF]/15 text-[#00E5FF]"
                  : "border border-[#2C2C2E] bg-[#1E1E1E] text-[#98989D] hover:bg-[#252525] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter kategori notifikasi"
          value={group}
          onChange={(e) => {
            const nextGroup = e.target.value;
            setGroup(nextGroup);
            void loadNotifications(filter, nextGroup, 1);
          }}
          className="min-h-[38px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
        >
          <option value="ALL">Semua Kategori</option>
          {NOTIFICATION_GROUPS.map((g) => (
            <option key={g} value={g}>
              {NOTIFICATION_GROUP_LABELS[g]}
            </option>
          ))}
        </select>
      </div>

      {/* Notification List */}
      <div className="overflow-hidden rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#98989D]">
            <Loader2 className="h-4 w-4 animate-spin text-[#00E5FF]" />
            Memuat notifikasi...
          </div>
        ) : data.items.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#98989D]">
            Tidak ada notifikasi yang sesuai dengan filter.
          </div>
        ) : (
          <ul className="divide-y divide-[#2C2C2E]">
            {data.items.map((item) => (
              <li
                key={item.id}
                data-testid={`notification-item-${item.id}`}
                className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-start sm:justify-between ${
                  item.isRead ? "opacity-80" : "bg-[#00E5FF]/[0.04]"
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {!item.isRead && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#00E5FF]" />
                    )}
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(item, true)}
                      className="text-left text-sm font-semibold text-white hover:text-[#00E5FF]"
                    >
                      {item.title}
                    </button>
                    <span className="rounded bg-[#252525] px-2 py-0.5 text-[11px] text-[#98989D]">
                      {NOTIFICATION_GROUP_LABELS[item.groupCode] ??
                        item.groupCode}
                    </span>
                    {item.documentNumber && (
                      <span className="rounded border border-[#00E5FF]/30 bg-[#00E5FF]/10 px-2 py-0.5 font-mono text-[11px] text-[#00E5FF]">
                        {item.documentNumber}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#98989D]">{item.message}</p>
                  <p className="font-mono text-xs text-[#98989D]/80">
                    {formatWibDateTime(item.createdAt)}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {item.href && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(item, true)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-xs font-medium text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
                    >
                      Buka
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {!item.isRead && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(item, false)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-xs font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Tandai Dibaca
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {data.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[#98989D]">
          <span>
            Halaman {data.page} dari {data.totalPages} ({data.total} notifikasi)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={data.page <= 1 || loading}
              onClick={() => void loadNotifications(filter, group, data.page - 1)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-white hover:bg-[#252525] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={data.page >= data.totalPages || loading}
              onClick={() => void loadNotifications(filter, group, data.page + 1)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-1.5 text-white hover:bg-[#252525] disabled:opacity-40"
            >
              Berikutnya
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
