/**
 * DB-free constants, labels, and TypeScript interfaces for the centralized
 * Single-Step Approval Engine (Persetujuan).
 */

export const APPROVAL_DOCUMENT_TYPES = [
  "PR",
  "PO",
  "ADJ",
  "OPN",
  "TRF",
  "OUT",
] as const;

export type ApprovalDocumentType = (typeof APPROVAL_DOCUMENT_TYPES)[number];

export const APPROVAL_DOMAINS = ["PEMBELIAN", "INVENTARIS"] as const;
export type ApprovalDomain = (typeof APPROVAL_DOMAINS)[number];

export const APPROVAL_STATUSES = [
  "MENUNGGU",
  "DISETUJUI",
  "DITOLAK",
  "DITARIK_KEMBALI",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_HISTORY_ACTIONS = [
  "DIAJUKAN",
  "DITARIK_KEMBALI",
  "DISETUJUI",
  "DITOLAK",
  "DIAJUKAN_ULANG",
] as const;
export type ApprovalHistoryAction = (typeof APPROVAL_HISTORY_ACTIONS)[number];

export const APPROVAL_TABS = [
  "menunggu",
  "disetujui",
  "ditolak",
  "riwayat",
] as const;
export type ApprovalTab = (typeof APPROVAL_TABS)[number];

export const APPROVAL_DOC_TYPE_LABELS: Record<ApprovalDocumentType, string> = {
  PR: "Permintaan Pembelian",
  PO: "Pesanan Pembelian",
  ADJ: "Penyesuaian Stok",
  OPN: "Stok Opname",
  TRF: "Transfer Stok",
  OUT: "Barang Keluar",
};

export const APPROVAL_DOMAIN_LABELS: Record<ApprovalDomain, string> = {
  PEMBELIAN: "Pembelian",
  INVENTARIS: "Inventaris",
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  MENUNGGU: "Menunggu Persetujuan",
  DISETUJUI: "Disetujui",
  DITOLAK: "Ditolak",
  DITARIK_KEMBALI: "Ditarik Kembali",
};

export const APPROVAL_STATUS_BADGE_CLASSES: Record<ApprovalStatus, string> = {
  MENUNGGU: "border-[#00E5FF]/40 bg-[#00E5FF]/15 text-[#00E5FF]",
  DISETUJUI: "border-[#32D74B]/40 bg-[#32D74B]/15 text-[#32D74B]",
  DITOLAK: "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]",
  DITARIK_KEMBALI: "border-[#98989D]/40 bg-[#252525] text-[#98989D]",
};

export const APPROVAL_ACTION_LABELS: Record<ApprovalHistoryAction, string> = {
  DIAJUKAN: "Diajukan",
  DITARIK_KEMBALI: "Ditarik Kembali",
  DISETUJUI: "Disetujui",
  DITOLAK: "Ditolak",
  DIAJUKAN_ULANG: "Diajukan Ulang",
};

export function getApprovalDomain(docType: ApprovalDocumentType): ApprovalDomain {
  return docType === "PR" || docType === "PO" ? "PEMBELIAN" : "INVENTARIS";
}

export function getApprovalDocumentHref(
  docType: ApprovalDocumentType,
  documentId: number
): string {
  switch (docType) {
    case "PR":
      return `/pembelian/permintaan/${documentId}`;
    case "PO":
      return `/pembelian/pesanan/${documentId}`;
    case "ADJ":
      return `/inventaris/penyesuaian/${documentId}`;
    case "OPN":
      return `/inventaris/opname/${documentId}`;
    case "TRF":
      return `/inventaris/transfer/${documentId}`;
    case "OUT":
      return `/barang-keluar/${documentId}`;
  }
}

export interface PersetujuanRequestListItem {
  id: number;
  documentType: ApprovalDocumentType;
  documentId: number;
  documentNumber: string;
  domain: ApprovalDomain;
  status: ApprovalStatus;
  cycleNumber: number;
  submittedBy: number;
  submittedByUsername: string;
  submittedByName: string;
  submittedAt: string;
  decidedBy: number | null;
  decidedByUsername: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  summaryAmountIdr: string | null;
  gudangId: number | null;
  gudangKode: string | null;
  gudangNama: string | null;
}

export interface PersetujuanHistoryItemView {
  id: number;
  requestId: number;
  documentType: ApprovalDocumentType;
  documentId: number;
  documentNumber: string;
  domain: ApprovalDomain;
  cycleNumber: number;
  action: ApprovalHistoryAction;
  actorId: number;
  actorUsername: string;
  actorName: string;
  note: string | null;
  createdAt: string;
}

export interface PersetujuanPreviewLine {
  kodeSku: string;
  namaBarang: string;
  satuanName: string;
  quantityLabel: string;
  amountLabel?: string | null;
  note?: string | null;
}

export interface PersetujuanDocumentPreview {
  title: string;
  documentNumber: string;
  documentHref: string;
  gudangLabel: string;
  subtitle?: string | null;
  notes?: string | null;
  totalLabel?: string | null;
  lines: PersetujuanPreviewLine[];
}

export interface PersetujuanDetailView {
  request: PersetujuanRequestListItem;
  preview: PersetujuanDocumentPreview | null;
  history: PersetujuanHistoryItemView[];
  permissions: {
    canApprove: boolean;
    canReject: boolean;
    canWithdraw: boolean;
    isSelfSubmission: boolean;
    selfApprovalBlockedReason: string | null;
  };
}
