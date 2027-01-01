export const NOTIFICATION_GROUPS = [
  "LOW_STOCK",
  "APPROVAL",
  "OPERATIONAL",
  "SECURITY",
] as const;

export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export const NOTIFICATION_GROUP_LABELS: Record<NotificationGroup, string> = {
  LOW_STOCK: "Stok Menipis & Habis",
  APPROVAL: "Siklus Persetujuan",
  OPERATIONAL: "Tonggak Operasional",
  SECURITY: "Keamanan Akun Pribadi",
};

export const NOTIFICATION_GROUP_DESCRIPTIONS: Record<NotificationGroup, string> = {
  LOW_STOCK:
    "Peringatan saat Sisa Stok turun mencapai atau di bawah stok minimum maupun habis (per Gudang dan global).",
  APPROVAL:
    "Pemberitahuan pengajuan Persetujuan baru bagi penyetuju serta keputusan Disetujui atau Ditolak bagi pengaju.",
  OPERATIONAL:
    "Pemberitahuan Transfer Stok berstatus Dalam Perjalanan dan Pesanan Pembelian yang melewati batas tanggal kedatangan.",
  SECURITY:
    "Pemberitahuan pribadi saat kata sandi direset atau Peran akun diubah oleh administrator.",
};

export type NotifikasiSettings = {
  lowStock: boolean;
  approval: boolean;
  operational: boolean;
  security: boolean;
};

export const DEFAULT_NOTIFIKASI_SETTINGS: NotifikasiSettings = {
  lowStock: true,
  approval: true,
  operational: true,
  security: true,
};

export type UserNotificationPreferencesView = {
  lowStockEnabled: boolean;
  approvalEnabled: true;
  operationalEnabled: boolean;
  securityEnabled: boolean;
  approvalMandatory: true;
};

export const DEFAULT_USER_NOTIFICATION_PREFERENCES: UserNotificationPreferencesView =
  {
    lowStockEnabled: true,
    approvalEnabled: true,
    operationalEnabled: true,
    securityEnabled: true,
    approvalMandatory: true,
  };

export type NotificationEventType =
  | "LOW_STOCK"
  | "OUT_OF_STOCK"
  | "APPROVAL_SUBMITTED"
  | "APPROVAL_APPROVED"
  | "APPROVAL_REJECTED"
  | "TRANSFER_IN_TRANSIT"
  | "PO_OVERDUE"
  | "SECURITY_PASSWORD_RESET"
  | "SECURITY_ROLE_CHANGED";

export interface NotificationItemView {
  id: number;
  groupCode: NotificationGroup;
  eventType: string;
  title: string;
  message: string;
  documentType: string | null;
  documentId: number | null;
  documentNumber: string | null;
  href: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export const NOTIFICATION_POLL_INTERVAL_MS = 30_000;
export const NOTIFICATION_READ_RETENTION_DAYS = 90;
