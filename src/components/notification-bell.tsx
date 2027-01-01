"use client";

import { Bell, CheckCheck, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  NOTIFICATION_GROUP_LABELS,
  NOTIFICATION_POLL_INTERVAL_MS,
  type NotificationItemView,
} from "@/lib/notifications-constants";

function formatWibShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [items, setItems] = useState<NotificationItemView[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await fetch("/api/notifikasi/unread-count", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { unreadCount?: number };
      if (typeof data.unreadCount === "number") {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // Ignore transient network errors during background polling
    }
  }, []);

  const fetchRecentList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/notifikasi?pageSize=6", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items?: NotificationItemView[];
        unreadCount?: number;
      };
      if (Array.isArray(data.items)) {
        setItems(data.items);
      }
      if (typeof data.unreadCount === "number") {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoadingList(false);
    }
  }, []);

  // 30-second visibility-aware adaptive polling + refresh on focus/navigation
  useEffect(() => {
    let intervalId: number | null = null;

    const startPolling = () => {
      if (intervalId !== null) return;
      intervalId = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          void fetchUnreadCount();
        }
      }, NOTIFICATION_POLL_INTERVAL_MS);
    };

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchUnreadCount();
        startPolling();
      } else {
        stopPolling();
      }
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchUnreadCount();
      }
    };

    if (document.visibilityState === "visible") {
      void fetchUnreadCount();
      startPolling();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [fetchUnreadCount, pathname]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  function handleToggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      void fetchRecentList();
    }
  }

  async function handleItemClick(item: NotificationItemView) {
    if (!item.isRead) {
      try {
        const res = await fetch(`/api/notifikasi/${item.id}/read`, {
          method: "PATCH",
        });
        if (res.ok) {
          const data = (await res.json()) as { unreadCount?: number };
          setItems((prev) =>
            prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
          );
          if (typeof data.unreadCount === "number") {
            setUnreadCount(data.unreadCount);
          }
        }
      } catch {
        // Proceed with navigation even if mark-read fails transiently
      }
    }
    setOpen(false);
    if (item.href) {
      router.push(item.href);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifikasi/read-all", { method: "POST" });
      if (res.ok) {
        setUnreadCount(0);
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      }
    } finally {
      setMarkingAll(false);
    }
  }

  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid="notification-bell-trigger"
        aria-label={
          unreadCount > 0
            ? `Notifikasi (${unreadCount} belum dibaca)`
            : "Notifikasi"
        }
        aria-expanded={open}
        title="Notifikasi"
        onClick={handleToggle}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#2C2C2E] bg-[#121212] text-[#98989D] transition-colors hover:border-[#00E5FF]/50 hover:bg-[#252525] hover:text-white"
      >
        <Bell className="h-4 w-4" strokeWidth={1.6} />
        {unreadCount > 0 && (
          <span
            data-testid="notification-bell-badge"
            className="absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-full bg-[#FF453A] px-1 py-0.5 font-mono text-[10px] font-bold leading-none text-white"
          >
            {badgeLabel}
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="notification-bell-popover"
          className="absolute right-0 top-11 z-50 w-80 sm:w-96 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-[#2C2C2E] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">
                Notifikasi
              </span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#00E5FF]/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#00E5FF]">
                  {unreadCount} baru
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={markingAll}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#00E5FF] hover:text-[#33ECFF] disabled:opacity-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Tandai Semua Dibaca
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#2C2C2E]">
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#98989D]">
                <Loader2 className="h-4 w-4 animate-spin text-[#00E5FF]" />
                Memuat notifikasi...
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#98989D]">
                Belum ada notifikasi.
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItemClick(item)}
                  className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-[#252525] ${
                    item.isRead ? "opacity-75" : "bg-[#00E5FF]/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      {!item.isRead && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00E5FF]" />
                      )}
                      {item.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#98989D]">
                      {formatWibShort(item.createdAt)}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-xs text-[#98989D]">
                    {item.message}
                  </p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="rounded bg-[#252525] px-1.5 py-0.5 text-[10px] text-[#98989D]">
                      {NOTIFICATION_GROUP_LABELS[item.groupCode] ??
                        item.groupCode}
                    </span>
                    {item.documentNumber && (
                      <span className="font-mono text-[10px] text-[#00E5FF]">
                        {item.documentNumber}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-[#2C2C2E] px-4 py-2.5">
            <Link
              href="/notifikasi"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 text-xs font-medium text-[#00E5FF] hover:text-[#33ECFF]"
            >
              Lihat Semua Notifikasi
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
