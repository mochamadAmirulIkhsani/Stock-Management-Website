"use client";

import { useState, type ReactNode } from "react";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

export function formatUiNumber(
  raw: string | number | null | undefined
): string {
  if (raw === null || raw === undefined || raw === "") return "—";
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return String(raw);
  return num.toLocaleString("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatUiIdr(
  raw: string | number | null | undefined,
  maxFractionDigits = 2
): string {
  return formatIdrCurrency(raw, { minFractionDigits: 0, maxFractionDigits });
}

export interface ReportKpiItem {
  label: string;
  value: string;
  tone?: "default" | "accent" | "positive" | "warning" | "danger";
  hint?: string;
}

const KPI_TONE_CLASSES: Record<NonNullable<ReportKpiItem["tone"]>, string> = {
  default: "text-white",
  accent: "text-[#00E5FF]",
  positive: "text-[#32D74B]",
  warning: "text-amber-300",
  danger: "text-[#FF453A]",
};

export function ReportKpiGrid({ items }: { items: ReportKpiItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4"
        >
          <p className="text-xs font-medium text-[#98989D]">{item.label}</p>
          <p
            className={`mt-1.5 text-2xl font-semibold tracking-tight ${KPI_TONE_CLASSES[item.tone ?? "default"]}`}
          >
            {item.value}
          </p>
          {item.hint ? (
            <p className="mt-1 text-xs text-[#6E6E73]">{item.hint}</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function extractFilenameFromDisposition(
  header: string | null,
  fallback: string
): string {
  if (!header) return fallback;
  const match = header.match(/filename="([^"]+)"/i);
  return match?.[1] || fallback;
}

export function ReportExportButtons({
  canExport,
  buildExportUrl,
  onError,
  size = "md",
}: {
  canExport: boolean;
  buildExportUrl: (format: "csv" | "xlsx" | "pdf") => string;
  onError?: (message: string | null) => void;
  size?: "sm" | "md";
}) {
  const [downloading, setDownloading] = useState<"csv" | "xlsx" | "pdf" | null>(
    null
  );

  if (!canExport) return null;

  const handleDownload = async (format: "csv" | "xlsx" | "pdf") => {
    setDownloading(format);
    onError?.(null);
    try {
      const res = await fetch(buildExportUrl(format), { cache: "no-store" });
      if (!res.ok) {
        let message = `Gagal mengekspor ${format.toUpperCase()} (HTTP ${res.status}).`;
        try {
          const data = await res.json();
          if (typeof data?.error === "string" && data.error) {
            message = data.error;
          }
        } catch {
          // ignore non-JSON body
        }
        onError?.(message);
        return;
      }

      const blob = await res.blob();
      const filename = extractFilenameFromDisposition(
        res.headers.get("content-disposition"),
        `laporan.${format}`
      );
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      onError?.(`Gagal mengunduh berkas ${format.toUpperCase()}. Periksa koneksi Anda.`);
    } finally {
      setDownloading(null);
    }
  };

  const btnClass =
    size === "sm"
      ? "rounded-lg border border-[#2C2C2E] bg-[#252525] px-2.5 py-1.5 text-xs font-medium text-[#E5E5EA] transition hover:border-[#00E5FF]/50 hover:text-white disabled:opacity-50"
      : "rounded-lg border border-[#2C2C2E] bg-[#252525] px-3 py-2 text-xs font-medium text-[#E5E5EA] transition hover:border-[#00E5FF]/50 hover:text-white disabled:opacity-50";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
        <button
          key={fmt}
          type="button"
          onClick={() => handleDownload(fmt)}
          disabled={downloading !== null}
          className={btnClass}
        >
          {downloading === fmt
            ? `Menyiapkan ${fmt.toUpperCase()}...`
            : `Ekspor ${fmt.toUpperCase()}`}
        </button>
      ))}
    </div>
  );
}

export function ReportPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold text-white">{title}</h1>
        <p className="mt-1 text-sm text-[#98989D]">{description}</p>
      </div>
      {actions ? <div className="shrink-0">{actions}</div> : null}
    </div>
  );
}

export function ReportFilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4">
      {children}
    </div>
  );
}

export function ReportErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]"
    >
      {message}
    </div>
  );
}

export function ReportPaginationBar({
  page,
  totalPages,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-[#2C2C2E] px-4 py-3 text-xs text-[#98989D] sm:flex-row sm:items-center sm:justify-between">
      <span>
        Menampilkan halaman <strong className="text-white">{page}</strong> dari{" "}
        <strong className="text-white">{totalPages}</strong> (total{" "}
        <strong className="text-white">{total.toLocaleString("id-ID")}</strong>{" "}
        baris)
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-xs font-medium text-[#E5E5EA] transition hover:border-[#3A3A3C] disabled:opacity-40"
        >
          Sebelumnya
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 py-1.5 text-xs font-medium text-[#E5E5EA] transition hover:border-[#3A3A3C] disabled:opacity-40"
        >
          Berikutnya
        </button>
      </div>
    </div>
  );
}
