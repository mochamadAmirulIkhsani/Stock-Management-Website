"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  Database,
  Download,
  History,
  RefreshCw,
  Terminal,
  Upload,
  X,
} from "lucide-react";

export interface BackupHistoryItem {
  id: number;
  action: string;
  actorUsername: string;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface CadanganClientProps {
  initialHistory: BackupHistoryItem[];
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CadanganClient({ initialHistory }: CadanganClientProps) {
  const router = useRouter();
  const [history, setHistory] = useState<BackupHistoryItem[]>(initialHistory);
  const [downloadingFormat, setDownloadingFormat] = useState<
    "sql.gz" | "tar.gz" | null
  >(null);
  const [refreshingHistory, setRefreshingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Multi-step restore dialog state
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreStep, setRestoreStep] = useState<1 | 2>(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [confirmationText, setConfirmationText] = useState("");
  const [password, setPassword] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  async function refreshHistory() {
    setRefreshingHistory(true);
    try {
      const res = await fetch("/api/admin/backup/history", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { items?: BackupHistoryItem[] };
        if (Array.isArray(data.items)) {
          setHistory(data.items);
        }
      }
    } finally {
      setRefreshingHistory(false);
    }
  }

  async function handleDownload(format: "sql.gz" | "tar.gz") {
    setError(null);
    setSuccess(null);
    setDownloadingFormat(format);

    try {
      const res = await fetch(`/api/admin/backup?format=${format}`, {
        method: "GET",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Gagal mengunduh cadangan.");
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? `backup-stok.${format}`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setSuccess(`Cadangan (${filename}) berhasil diunduh.`);
      await refreshHistory();
    } catch {
      setError("Gagal terhubung ke server saat mengunduh cadangan.");
    } finally {
      setDownloadingFormat(null);
    }
  }

  function openRestoreDialog() {
    setRestoreStep(1);
    setSelectedFile(null);
    setConfirmationText("");
    setPassword("");
    setRestoreError(null);
    setRestoreOpen(true);
  }

  function closeRestoreDialog() {
    if (restoring) return;
    setRestoreOpen(false);
  }

  function handleNextStep() {
    setRestoreError(null);
    if (!selectedFile) {
      setRestoreError("Pilih file cadangan (.sql.gz atau .tar.gz) terlebih dahulu.");
      return;
    }
    const lower = selectedFile.name.toLowerCase();
    if (!lower.endsWith(".sql.gz") && !lower.endsWith(".tar.gz")) {
      setRestoreError("Format file harus .sql.gz atau .tar.gz.");
      return;
    }
    setRestoreStep(2);
  }

  async function handleConfirmRestore(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedFile) return;

    setRestoreError(null);
    if (confirmationText.trim() !== "PULIHKAN") {
      setRestoreError('Ketik tepat "PULIHKAN" untuk melanjutkan pemulihan.');
      return;
    }
    if (!password) {
      setRestoreError("Masukkan kata sandi akun Anda saat ini.");
      return;
    }

    setRestoring(true);
    try {
      const form = new FormData();
      form.append("file", selectedFile);
      form.append("confirmationText", confirmationText.trim());
      form.append("password", password);

      const res = await fetch("/api/admin/restore", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setRestoreError(data?.error ?? "Pemulihan cadangan gagal dijalankan.");
        return;
      }

      setRestoreOpen(false);
      setSuccess(
        `Pemulihan berhasil. Snapshot pengaman disimpan sebagai ${data?.safetySnapshotFilename ?? "pre-restore.sql.gz"}. Mengalihkan ke halaman masuk...`
      );
      setTimeout(() => {
        router.push("/login");
        router.refresh();
      }, 1200);
    } catch {
      setRestoreError("Gagal terhubung ke server saat memulihkan cadangan.");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-white">
          Cadangan &amp; Pemulihan
        </h1>
        <p className="text-sm text-[#98989D]">
          Unduh cadangan lokal database maupun arsip lengkap, pantau riwayat dari
          Log Sistem, atau jalankan pemulihan terkawal dengan snapshot pengaman
          otomatis.
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="rounded-lg border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      {/* Download Cards */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-xl border border-[#2C2C2E] bg-[#141414] p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[#00E5FF]">
              <Database className="h-5 w-5" />
              <h2 className="text-base font-semibold text-white">
                Cadangan Database (.sql.gz)
              </h2>
            </div>
            <p className="text-sm text-[#98989D]">
              Dump PostgreSQL terkompresi (kompatibel v1). Cocok untuk cadangan
              cepat data master, Mutasi Stok, dokumen operasional, dan Log
              Aktivitas.
            </p>
          </div>
          <div className="mt-5">
            <button
              type="button"
              onClick={() => handleDownload("sql.gz")}
              disabled={downloadingFormat !== null}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/15 px-4 py-2 text-sm font-medium text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {downloadingFormat === "sql.gz"
                ? "Menyiapkan .sql.gz..."
                : "Unduh Cadangan Database (.sql.gz)"}
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[#2C2C2E] bg-[#141414] p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[#00E5FF]">
              <Archive className="h-5 w-5" />
              <h2 className="text-base font-semibold text-white">
                Arsip Cadangan Lengkap (.tar.gz)
              </h2>
            </div>
            <p className="text-sm text-[#98989D]">
              Menggabungkan dump database (<code>db.sql.gz</code>) dan seluruh
              folder <code>uploads/</code> termasuk logo usaha dalam satu arsip
              siap pulihkan.
            </p>
          </div>
          <div className="mt-5">
            <button
              type="button"
              onClick={() => handleDownload("tar.gz")}
              disabled={downloadingFormat !== null}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#33ECFF] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {downloadingFormat === "tar.gz"
                ? "Menyiapkan .tar.gz..."
                : "Unduh Arsip Lengkap (.tar.gz)"}
            </button>
          </div>
        </div>
      </section>

      {/* Controlled In-App Restore */}
      <section className="rounded-xl border border-[#FF9F0A]/35 bg-[#141414] p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#FF9F0A]">
              <AlertTriangle className="h-5 w-5" />
              <h2 className="text-base font-semibold text-white">
                Pemulihan In-App Terkawal
              </h2>
            </div>
            <p className="text-sm text-[#98989D]">
              Menimpa database saat ini (dan folder <code>uploads/</code> untuk
              arsip <code>.tar.gz</code>). Sistem akan otomatis menyimpan snapshot
              pengaman lokal sebelum menimpa data, lalu memaksa keluar seluruh
              sesi aktif setelah selesai.
            </p>
          </div>
          <button
            type="button"
            onClick={openRestoreDialog}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#FF453A]/50 bg-[#FF453A]/15 px-4 py-2 text-sm font-medium text-[#FF453A] transition-colors hover:bg-[#FF453A]/25"
          >
            <Upload className="h-4 w-4" />
            Pulihkan Cadangan
          </button>
        </div>
      </section>

      {/* History Table from Log Sistem */}
      <section className="rounded-xl border border-[#2C2C2E] bg-[#141414] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#00E5FF]" />
            <h2 className="text-base font-semibold text-white">
              Riwayat Cadangan &amp; Pemulihan (Log Sistem)
            </h2>
          </div>
          <button
            type="button"
            onClick={refreshHistory}
            disabled={refreshingHistory}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-xs font-medium text-[#98989D] hover:bg-[#1E1E1E] hover:text-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingHistory ? "animate-spin" : ""}`}
            />
            Segarkan
          </button>
        </div>

        {history.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#2C2C2E] px-4 py-6 text-center text-sm text-[#98989D]">
            Belum ada catatan unduh cadangan atau pemulihan di Log Sistem.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#2C2C2E] text-xs uppercase tracking-wider text-[#98989D]">
                  <th className="py-2.5 pr-4">Waktu</th>
                  <th className="py-2.5 pr-4">Aksi</th>
                  <th className="py-2.5 pr-4">Pelaku</th>
                  <th className="py-2.5">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C2C2E]/70">
                {history.map((item) => (
                  <tr key={item.id} className="text-[#E5E5EA]">
                    <td className="whitespace-nowrap py-3 pr-4 text-xs text-[#98989D]">
                      {formatDateTime(item.createdAt)}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${
                          item.action === "BACKUP_RESTORE"
                            ? "bg-[#FF9F0A]/15 text-[#FF9F0A]"
                            : "bg-[#00E5FF]/15 text-[#00E5FF]"
                        }`}
                      >
                        {item.action === "BACKUP_RESTORE"
                          ? "Pulihkan Cadangan"
                          : "Unduh Cadangan"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 font-medium">
                      {item.actorUsername}
                    </td>
                    <td className="py-3 text-xs text-[#98989D]">
                      {item.details ?? "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Disaster Recovery CLI Guide */}
      <section className="rounded-xl border border-[#2C2C2E] bg-[#141414] p-5 space-y-3">
        <div className="flex items-center gap-2 text-white">
          <Terminal className="h-5 w-5 text-[#00E5FF]" />
          <h2 className="text-base font-semibold">
            Panduan Pemulihan Darurat (CLI Server)
          </h2>
        </div>
        <p className="text-sm text-[#98989D]">
          Jika kontainer aplikasi web tidak dapat diakses, jalankan skrip{" "}
          <code>scripts/restore.sh</code> langsung di server Client Instance:
        </p>
        <pre className="overflow-x-auto rounded-lg border border-[#2C2C2E] bg-[#0A0A0A] p-3 text-xs text-[#E5E5EA]">
{`# 1. Masuk ke folder instalasi Docker
cd /opt/stock-management

# 2. Jalankan pemulihan dari arsip cadangan (.tar.gz)
bash scripts/restore.sh ./backups/backup-YYYYMMDD-HHMMSS.tar.gz`}
        </pre>
        <p className="text-xs text-[#98989D]">
          Skrip akan menghentikan layanan <code>app</code>, memulihkan database
          PostgreSQL dengan <code>psql -v ON_ERROR_STOP=1</code>, memulihkan
          folder <code>uploads/</code> bila tersedia, lalu menyalakan kembali
          layanan aplikasi.
        </p>
      </section>

      {/* Multi-Step Restore Dialog */}
      {restoreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#2C2C2E] bg-[#141414] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="restore-dialog-title"
                  className="text-lg font-semibold text-white"
                >
                  Pemulihan Cadangan — Langkah {restoreStep} dari 2
                </h3>
                <p className="text-xs text-[#98989D]">
                  {restoreStep === 1
                    ? "Unggah file cadangan .sql.gz atau .tar.gz yang valid."
                    : "Verifikasi kata kunci konfirmasi dan kata sandi akun Anda."}
                </p>
              </div>
              <button
                type="button"
                onClick={closeRestoreDialog}
                disabled={restoring}
                aria-label="Tutup dialog pemulihan"
                className="rounded-lg p-1 text-[#98989D] hover:bg-[#1E1E1E] hover:text-white disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {restoreError && (
              <div
                role="alert"
                className="rounded-lg border border-[#FF453A]/40 bg-[#FF453A]/10 px-3 py-2.5 text-sm text-[#FF453A]"
              >
                {restoreError}
              </div>
            )}

            {restoreStep === 1 ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label
                    htmlFor="restore-file-input"
                    className="block text-sm font-medium text-[#E5E5EA]"
                  >
                    File Cadangan (.sql.gz atau .tar.gz)
                  </label>
                  <input
                    id="restore-file-input"
                    type="file"
                    accept=".sql.gz,.tar.gz,.gz"
                    onChange={(e) => {
                      setSelectedFile(e.target.files?.[0] ?? null);
                      setRestoreError(null);
                    }}
                    className="block w-full rounded-lg border border-[#2C2C2E] bg-[#0A0A0A] px-3 py-2 text-sm text-[#E5E5EA] file:mr-3 file:rounded-md file:border-0 file:bg-[#1E1E1E] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
                  />
                  {selectedFile && (
                    <p className="text-xs text-[#98989D]">
                      Dipilih: <span className="text-white">{selectedFile.name}</span>{" "}
                      ({formatBytes(selectedFile.size)})
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={closeRestoreDialog}
                    className="min-h-[40px] rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:bg-[#1E1E1E] hover:text-white"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="min-h-[40px] rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0A0A0A] hover:bg-[#33ECFF]"
                  >
                    Lanjutkan Konfirmasi
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirmRestore} className="space-y-4">
                <div className="rounded-lg border border-[#FF9F0A]/40 bg-[#FF9F0A]/10 px-3 py-2.5 text-xs text-[#FF9F0A]">
                  File: <strong>{selectedFile?.name}</strong>. Seluruh data saat
                  ini akan ditimpa setelah snapshot pengaman otomatis dibuat, dan
                  semua sesi pengguna akan dicabut.
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="restore-confirm-keyword"
                    className="block text-sm font-medium text-[#E5E5EA]"
                  >
                    Ketik <code>PULIHKAN</code> untuk konfirmasi
                  </label>
                  <input
                    id="restore-confirm-keyword"
                    type="text"
                    value={confirmationText}
                    onChange={(e) => setConfirmationText(e.target.value)}
                    placeholder="PULIHKAN"
                    autoComplete="off"
                    disabled={restoring}
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#0A0A0A] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="restore-password"
                    className="block text-sm font-medium text-[#E5E5EA]"
                  >
                    Kata Sandi Akun Anda
                  </label>
                  <input
                    id="restore-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi saat ini"
                    autoComplete="current-password"
                    disabled={restoring}
                    className="w-full rounded-lg border border-[#2C2C2E] bg-[#0A0A0A] px-3 py-2 text-sm text-white placeholder-[#636366] focus:border-[#00E5FF] focus:outline-none"
                  />
                </div>

                <div className="flex justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreStep(1);
                      setRestoreError(null);
                    }}
                    disabled={restoring}
                    className="min-h-[40px] rounded-lg border border-[#2C2C2E] px-4 py-2 text-sm text-[#98989D] hover:bg-[#1E1E1E] hover:text-white disabled:opacity-50"
                  >
                    Kembali
                  </button>
                  <button
                    type="submit"
                    disabled={restoring}
                    className="min-h-[40px] rounded-lg bg-[#FF453A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#FF6961] disabled:opacity-50"
                  >
                    {restoring ? "Memulihkan Database..." : "Jalankan Pemulihan"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
