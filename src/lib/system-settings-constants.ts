export const SUPPORTED_CURRENCIES = ["IDR"] as const;
export const SUPPORTED_TIMEZONES = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
  "UTC",
] as const;
export const SUPPORTED_DATE_FORMATS = [
  "DD/MM/YYYY",
  "YYYY-MM-DD",
  "DD MMM YYYY",
] as const;

export const AUDIT_RETENTION_VALUES = [
  "PERMANENT",
  "1_YEAR",
  "2_YEARS",
  "5_YEARS",
] as const;

export type AuditRetention = (typeof AUDIT_RETENTION_VALUES)[number];

export const AUDIT_RETENTION_LABELS: Record<AuditRetention, string> = {
  PERMANENT: "Permanen",
  "1_YEAR": "1 Tahun",
  "2_YEARS": "2 Tahun",
  "5_YEARS": "5 Tahun",
};

export type UmumSettings = {
  currency: (typeof SUPPORTED_CURRENCIES)[number];
  timezone: (typeof SUPPORTED_TIMEZONES)[number];
  dateFormat: (typeof SUPPORTED_DATE_FORMATS)[number];
  supportContact: string | null;
};

export type PembelianSettings = {
  defaultPpnPercent: number;
  defaultPaymentTermsDays: number;
  requirePrApproval: boolean;
  requirePoApproval: boolean;
  poApprovalThresholdIdr: number;
  overduePoGraceDays: number;
};

export type InventarisApprovalSettings = {
  requireAdjApproval: boolean;
  requireOpnameApproval: boolean;
  requireTransferApproval: boolean;
  requireOutboundApproval: boolean;
  outboundApprovalThresholdIdr: number;
};

export const DEFAULT_PEMBELIAN_SETTINGS: PembelianSettings = {
  defaultPpnPercent: 11,
  defaultPaymentTermsDays: 30,
  requirePrApproval: true,
  requirePoApproval: true,
  poApprovalThresholdIdr: 0,
  overduePoGraceDays: 0,
};

export const DEFAULT_INVENTARIS_APPROVAL_SETTINGS: InventarisApprovalSettings = {
  requireAdjApproval: true,
  requireOpnameApproval: true,
  requireTransferApproval: false,
  requireOutboundApproval: false,
  outboundApprovalThresholdIdr: 0,
};
