export const TRANSFER_MODES = ["DUA_TAHAP", "TERIMA_LANGSUNG"] as const;
export type TransferMode = (typeof TRANSFER_MODES)[number];

export const TRANSFER_MODE_LABELS: Record<TransferMode, string> = {
  DUA_TAHAP: "Dua Tahap — Dalam Perjalanan",
  TERIMA_LANGSUNG: "Terima Langsung",
};

export interface GudangSettings {
  defaultGudangId: number | null;
  capacityWarningAmberPct: number;
  capacityWarningRedPct: number;
  defaultTransferMode: TransferMode;
}

export const DEFAULT_GUDANG_SETTINGS: GudangSettings = {
  defaultGudangId: null,
  capacityWarningAmberPct: 80,
  capacityWarningRedPct: 100,
  defaultTransferMode: "DUA_TAHAP",
};

export type CapacityStatus = "NORMAL" | "AMBER" | "RED" | "UNCONFIGURED";

export interface CapacityUtilizationMetric {
  used: number;
  max: number | null;
  pct: number | null;
  status: CapacityStatus;
}

export function computeCapacityUtilization(
  used: number,
  max: number | null,
  amberPct: number,
  redPct: number
): CapacityUtilizationMetric {
  if (max === null || max <= 0) {
    return {
      used,
      max,
      pct: null,
      status: "UNCONFIGURED",
    };
  }

  const pct = Math.round((used / max) * 10000) / 100;
  let status: CapacityStatus = "NORMAL";
  if (pct >= redPct) {
    status = "RED";
  } else if (pct >= amberPct) {
    status = "AMBER";
  }

  return {
    used,
    max,
    pct,
    status,
  };
}

const STATUS_RANK: Record<CapacityStatus, number> = {
  UNCONFIGURED: 0,
  NORMAL: 1,
  AMBER: 2,
  RED: 3,
};

export function worstCapacityStatus(
  ...statuses: CapacityStatus[]
): CapacityStatus {
  let worst: CapacityStatus = "UNCONFIGURED";
  for (const s of statuses) {
    if (STATUS_RANK[s] > STATUS_RANK[worst]) {
      worst = s;
    }
  }
  return worst;
}
