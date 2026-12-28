"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  formatDocumentNumber,
  isOperationalDocType,
  NUMBERING_DATE_TOKENS,
  NUMBERING_RESET_CADENCES,
  NUMBERING_SEPARATORS,
  validateDateTokenResetCadence,
  type DocumentNumberingConfigView,
  type NumberingDateToken,
  type NumberingResetCadence,
  type NumberingSeparator,
} from "@/lib/document-numbering-constants";

interface PenomoranDokumenClientProps {
  initialItems: DocumentNumberingConfigView[];
  timezone: string;
  canManage: boolean;
}

const PADDING_OPTIONS = [3, 4, 5, 6] as const;

const RESET_LABELS: Record<NumberingResetCadence, string> = {
  MONTHLY: "Bulanan (MONTHLY)",
  YEARLY: "Tahunan (YEARLY)",
  NEVER: "Tidak Pernah (NEVER)",
};

export function PenomoranDokumenClient({
  initialItems,
  timezone,
  canManage,
}: PenomoranDokumenClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<DocumentNumberingConfigView[]>(initialItems);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const previewDate = useMemo(() => new Date(), []);

  const validationIssues = useMemo(() => {
    const issues = new Map<string, string>();
    const opPrefixes = new Map<string, string>();

    for (const item of items) {
      const cleanPrefix = item.prefix.trim().toUpperCase();
      if (!/^[A-Z0-9]{2,12}$/.test(cleanPrefix)) {
        issues.set(
          item.docType,
          "Prefix harus 2–12 karakter huruf kapital/angka (A-Z, 0-9)."
        );
        continue;
      }

      const pairErr = validateDateTokenResetCadence(
        item.dateToken,
        item.resetCadence
      );
      if (pairErr) {
        issues.set(item.docType, pairErr);
        continue;
      }

      if (isOperationalDocType(item.docType)) {
        const existingDoc = opPrefixes.get(cleanPrefix);
        if (existingDoc) {
          issues.set(
            item.docType,
            `Prefix '${cleanPrefix}' duplikat dengan ${existingDoc}.`
          );
          if (!issues.has(existingDoc)) {
            issues.set(
              existingDoc,
              `Prefix '${cleanPrefix}' duplikat dengan ${item.docType}.`
            );
          }
        } else {
          opPrefixes.set(cleanPrefix, item.docType);
        }
      }
    }

    return issues;
  }, [items]);

  function updateField<K extends keyof DocumentNumberingConfigView>(
    docType: string,
    field: K,
    value: DocumentNumberingConfigView[K]
  ) {
    setItems((prev) =>
      prev.map((row) =>
        row.docType === docType ? { ...row, [field]: value } : row
      )
    );
    setError(null);
    setSuccess(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage) return;

    if (validationIssues.size > 0) {
      setError(Array.from(validationIssues.values())[0] ?? "Periksa kembali format penomoran.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/pengaturan/penomoran-dokumen", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: items.map((item) => ({
            docType: item.docType,
            prefix: item.prefix.trim().toUpperCase(),
            separator: item.separator,
            dateToken: item.dateToken,
            seqPadding: Number(item.seqPadding),
            resetCadence: item.resetCadence,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Gagal menyimpan pengaturan penomoran dokumen.");
        return;
      }

      setItems(data.items ?? items);
      setSuccess(
        "Pengaturan penomoran dokumen berhasil disimpan. Perubahan berlaku prospektif untuk dokumen baru."
      );
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  }

  const operationalItems = items.filter(
    (i) => i.category === "Dokumen Operasional"
  );
  const masterItems = items.filter((i) => i.category === "Kode Master");

  function renderTable(
    title: string,
    description: string,
    rows: DocumentNumberingConfigView[]
  ) {
    return (
      <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="border-b border-[#2C2C2E] px-5 py-4">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <p className="mt-0.5 text-xs text-[#98989D]">{description}</p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-[#2C2C2E] text-left text-sm">
            <thead className="bg-[#121212] text-xs font-medium text-[#98989D]">
              <tr>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Prefix</th>
                <th className="px-4 py-3">Pemisah</th>
                <th className="px-4 py-3">Token Tanggal</th>
                <th className="px-4 py-3">Digit</th>
                <th className="px-4 py-3">Reset</th>
                <th className="px-4 py-3">Pratinjau Nomor Dokumen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2E]">
              {rows.map((row) => {
                const rowIssue = validationIssues.get(row.docType);
                const livePreview = formatDocumentNumber(
                  {
                    prefix: row.prefix || row.docType,
                    separator: row.separator,
                    dateToken: row.dateToken,
                    seqPadding: row.seqPadding,
                  },
                  1,
                  previewDate,
                  timezone
                );

                return (
                  <tr key={row.docType} className="align-top hover:bg-[#252525]/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">{row.label}</div>
                      <div className="font-mono text-xs text-[#98989D]">
                        {row.docType}
                      </div>
                      {rowIssue && (
                        <p className="mt-1 text-xs text-[#FF453A]">{rowIssue}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="text"
                        aria-label={`Prefix ${row.docType}`}
                        disabled={!canManage}
                        maxLength={12}
                        value={row.prefix}
                        onChange={(e) =>
                          updateField(
                            row.docType,
                            "prefix",
                            e.target.value.toUpperCase()
                          )
                        }
                        className="min-h-[40px] w-28 rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Pemisah ${row.docType}`}
                        disabled={!canManage}
                        value={row.separator}
                        onChange={(e) =>
                          updateField(
                            row.docType,
                            "separator",
                            e.target.value as NumberingSeparator
                          )
                        }
                        className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
                      >
                        {NUMBERING_SEPARATORS.map((sep) => (
                          <option key={sep} value={sep}>
                            {sep}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Token Tanggal ${row.docType}`}
                        disabled={!canManage}
                        value={row.dateToken}
                        onChange={(e) =>
                          updateField(
                            row.docType,
                            "dateToken",
                            e.target.value as NumberingDateToken
                          )
                        }
                        className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
                      >
                        {NUMBERING_DATE_TOKENS.map((tok) => (
                          <option key={tok} value={tok}>
                            {tok}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Digit Urutan ${row.docType}`}
                        disabled={!canManage}
                        value={row.seqPadding}
                        onChange={(e) =>
                          updateField(
                            row.docType,
                            "seqPadding",
                            Number(e.target.value)
                          )
                        }
                        className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 font-mono text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
                      >
                        {PADDING_OPTIONS.map((pad) => (
                          <option key={pad} value={pad}>
                            {pad} digit
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Reset ${row.docType}`}
                        disabled={!canManage}
                        value={row.resetCadence}
                        onChange={(e) =>
                          updateField(
                            row.docType,
                            "resetCadence",
                            e.target.value as NumberingResetCadence
                          )
                        }
                        className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#121212] px-2.5 py-1.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none disabled:opacity-60"
                      >
                        {NUMBERING_RESET_CADENCES.map((cad) => (
                          <option key={cad} value={cad}>
                            {RESET_LABELS[cad]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="inline-flex rounded-md border border-[#00E5FF]/30 bg-[#00E5FF]/10 px-2.5 py-1 font-mono text-xs font-semibold text-[#00E5FF]">
                        {livePreview}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Penomoran Dokumen</h1>
        <p className="mt-1 text-sm text-[#98989D]">
          Atur format Nomor Dokumen otomatis untuk seluruh dokumen operasional dan
          kode master. Zona waktu aktif:{" "}
          <span className="font-mono text-white">{timezone}</span>. Perubahan
          hanya berlaku prospektif untuk dokumen baru.
        </p>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          Anda hanya memiliki akses lihat. Hubungi administrator yang memiliki
          hak akses pengaturan untuk mengubah aturan penomoran dokumen.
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

      <form onSubmit={handleSubmit} className="space-y-6">
        {renderTable(
          "Dokumen Operasional",
          "Setiap jenis dokumen operasional wajib memiliki prefix unik. Nomor yang sudah terbit bersifat permanen dan tidak pernah dipakai ulang saat VOID/dibatalkan.",
          operationalItems
        )}

        {renderTable(
          "Kode Master",
          "Urutan kode otomatis untuk Pemasok dan Pelanggan (dapat juga diisi manual saat pembuatan jika diperlukan).",
          masterItems
        )}

        {canManage && (
          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={submitting || validationIssues.size > 0}
              className="min-h-[44px] rounded-lg bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#121212] hover:bg-[#33ECFF] disabled:opacity-50"
            >
              {submitting ? "Menyimpan..." : "Simpan Penomoran Dokumen"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
