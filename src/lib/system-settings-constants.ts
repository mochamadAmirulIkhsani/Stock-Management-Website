export const SUPPORTED_CURRENCIES = ["IDR", "USD", "SGD", "MYR"] as const;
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

export type UmumSettings = {
  currency: (typeof SUPPORTED_CURRENCIES)[number];
  timezone: (typeof SUPPORTED_TIMEZONES)[number];
  dateFormat: (typeof SUPPORTED_DATE_FORMATS)[number];
  supportContact: string | null;
};
