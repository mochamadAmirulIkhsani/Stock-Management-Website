export const OPERATIONAL_DOC_TYPES = [
  "INB",
  "OUT",
  "ADJ",
  "TRF",
  "OPN",
  "PR",
  "PO",
  "RET",
] as const;

export const MASTER_CODE_DOC_TYPES = ["SUP", "CUS"] as const;

export const ALL_DOC_TYPES = [
  ...OPERATIONAL_DOC_TYPES,
  ...MASTER_CODE_DOC_TYPES,
] as const;

export type OperationalDocType = (typeof OPERATIONAL_DOC_TYPES)[number];
export type MasterCodeDocType = (typeof MASTER_CODE_DOC_TYPES)[number];
export type DocumentNumberingType = (typeof ALL_DOC_TYPES)[number];

export const NUMBERING_SEPARATORS = ["-", "/"] as const;
export type NumberingSeparator = (typeof NUMBERING_SEPARATORS)[number];

export const NUMBERING_DATE_TOKENS = [
  "YYYY",
  "YYYYMM",
  "YYYYMMDD",
  "NONE",
] as const;
export type NumberingDateToken = (typeof NUMBERING_DATE_TOKENS)[number];

export const NUMBERING_RESET_CADENCES = [
  "MONTHLY",
  "YEARLY",
  "NEVER",
] as const;
export type NumberingResetCadence = (typeof NUMBERING_RESET_CADENCES)[number];

export interface DocumentNumberingRule {
  docType: DocumentNumberingType;
  prefix: string;
  separator: NumberingSeparator;
  dateToken: NumberingDateToken;
  seqPadding: number;
  resetCadence: NumberingResetCadence;
  allowManual: boolean;
}

export interface DocumentNumberingConfigView extends DocumentNumberingRule {
  label: string;
  category: "Dokumen Operasional" | "Kode Master";
  preview: string;
  updatedAt: string | null;
}

export const DOC_TYPE_METADATA: Record<
  DocumentNumberingType,
  {
    label: string;
    category: "Dokumen Operasional" | "Kode Master";
    allowManual: boolean;
  }
> = {
  INB: {
    label: "Barang Masuk",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  OUT: {
    label: "Barang Keluar",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  ADJ: {
    label: "Penyesuaian Stok",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  TRF: {
    label: "Transfer Stok",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  OPN: {
    label: "Stok Opname",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  PR: {
    label: "Permintaan Pembelian",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  PO: {
    label: "Pesanan Pembelian",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  RET: {
    label: "Retur Pembelian",
    category: "Dokumen Operasional",
    allowManual: false,
  },
  SUP: {
    label: "Kode Pemasok",
    category: "Kode Master",
    allowManual: true,
  },
  CUS: {
    label: "Kode Pelanggan",
    category: "Kode Master",
    allowManual: true,
  },
};

export const DEFAULT_DOCUMENT_NUMBERING_CONFIGS: readonly DocumentNumberingRule[] =
  [
    {
      docType: "INB",
      prefix: "INB",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "OUT",
      prefix: "OUT",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "ADJ",
      prefix: "ADJ",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "TRF",
      prefix: "TRF",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "OPN",
      prefix: "OPN",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "PR",
      prefix: "PR",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "PO",
      prefix: "PO",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "RET",
      prefix: "RET",
      separator: "-",
      dateToken: "YYYYMM",
      seqPadding: 4,
      resetCadence: "MONTHLY",
      allowManual: false,
    },
    {
      docType: "SUP",
      prefix: "SUP",
      separator: "-",
      dateToken: "NONE",
      seqPadding: 4,
      resetCadence: "NEVER",
      allowManual: true,
    },
    {
      docType: "CUS",
      prefix: "CUS",
      separator: "-",
      dateToken: "NONE",
      seqPadding: 4,
      resetCadence: "NEVER",
      allowManual: true,
    },
  ];

export const DEFAULT_ADJUSTMENT_REASONS = [
  { code: "RUSAK", name: "Rusak", isSystem: true, isActive: true },
  { code: "KEDALUWARSA", name: "Kedaluwarsa", isSystem: true, isActive: true },
  {
    code: "HILANG_SUSUT",
    name: "Hilang / Susut",
    isSystem: true,
    isActive: true,
  },
  { code: "TEMUAN_STOK", name: "Temuan Stok", isSystem: true, isActive: true },
  {
    code: "KOREKSI_PENCATATAN",
    name: "Koreksi Pencatatan",
    isSystem: true,
    isActive: true,
  },
  { code: "LAINNYA", name: "Lainnya", isSystem: true, isActive: true },
] as const;

export const DEFAULT_GUDANG_UTAMA = {
  kodeGudang: "GDG-UTAMA",
  namaGudang: "Gudang Utama",
} as const;

export function getDatePartsInTimezone(
  date: Date,
  timezone = "Asia/Jakarta"
): { year: string; month: string; day: string } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return { year, month, day };
}

export function computePeriodKey(
  resetCadence: NumberingResetCadence,
  date: Date,
  timezone = "Asia/Jakarta"
): string {
  if (resetCadence === "NEVER") {
    return "GLOBAL";
  }
  const { year, month } = getDatePartsInTimezone(date, timezone);
  if (resetCadence === "YEARLY") {
    return year;
  }
  return `${year}-${month}`;
}

export function formatDocumentNumber(
  rule: Pick<
    DocumentNumberingRule,
    "prefix" | "separator" | "dateToken" | "seqPadding"
  >,
  seq: number,
  date = new Date(),
  timezone = "Asia/Jakarta"
): string {
  const { year, month, day } = getDatePartsInTimezone(date, timezone);
  let dateSegment = "";
  if (rule.dateToken === "YYYY") {
    dateSegment = year;
  } else if (rule.dateToken === "YYYYMM") {
    dateSegment = `${year}${month}`;
  } else if (rule.dateToken === "YYYYMMDD") {
    dateSegment = `${year}${month}${day}`;
  }

  const seqSegment = String(seq).padStart(rule.seqPadding, "0");
  const segments = [rule.prefix.trim().toUpperCase()];
  if (dateSegment) {
    segments.push(dateSegment);
  }
  segments.push(seqSegment);
  return segments.join(rule.separator);
}

export function validateDateTokenResetCadence(
  dateToken: NumberingDateToken,
  resetCadence: NumberingResetCadence
): string | null {
  if (dateToken === "NONE" && resetCadence !== "NEVER") {
    return "Token tanggal NONE wajib menggunakan reset NEVER agar nomor tidak bertabrakan.";
  }
  if (
    resetCadence === "MONTHLY" &&
    dateToken !== "YYYYMM" &&
    dateToken !== "YYYYMMDD"
  ) {
    return "Reset MONTHLY wajib menggunakan token tanggal YYYYMM atau YYYYMMDD.";
  }
  if (resetCadence === "YEARLY" && dateToken === "NONE") {
    return "Reset YEARLY wajib menyertakan token tanggal (YYYY, YYYYMM, atau YYYYMMDD).";
  }
  return null;
}

export function isOperationalDocType(
  docType: string
): docType is OperationalDocType {
  return (OPERATIONAL_DOC_TYPES as readonly string[]).includes(docType);
}
