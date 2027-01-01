import { and, asc, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  adjustmentReasons,
  gudang,
  lokasiGudang,
  mutasiStok,
  stokGudang,
  systemSettings,
  zonaGudang,
  type AdjustmentReason,
  type Gudang,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  computeCapacityUtilization,
  DEFAULT_GUDANG_SETTINGS,
  TRANSFER_MODES,
  worstCapacityStatus,
  type CapacityStatus,
  type CapacityUtilizationMetric,
  type GudangSettings,
  type TransferMode,
} from "@/lib/gudang-constants";
import { escapeIlike } from "@/lib/sql-utils";
import {
  buildSettingsDiffMetadata,
  formatSettingsDiff,
} from "@/lib/system-settings";

export {
  computeCapacityUtilization,
  DEFAULT_GUDANG_SETTINGS,
  TRANSFER_MODES,
  worstCapacityStatus,
  type CapacityStatus,
  type CapacityUtilizationMetric,
  type GudangSettings,
  type TransferMode,
};

export type GudangDbExecutor = Pick<
  AppDatabase,
  "select" | "insert" | "update" | "delete" | "execute"
>;

export class GudangDomainError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GudangDomainError";
    this.status = status;
  }
}

const optionalNullableNonNegDecimal = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const str = typeof val === "number" ? String(val) : val.trim();
    if (str === "") return null;
    return str;
  })
  .refine(
    (val) =>
      val === undefined || val === null || /^\d+(\.\d{1,2})?$/.test(val),
    {
      message:
        "Nilai kapasitas unit harus berupa angka non-negatif (maksimal 2 angka desimal).",
    }
  )
  .transform((val) => {
    if (val === undefined || val === null) return val;
    return Number(val).toFixed(2);
  })
  .refine(
    (val) =>
      val === undefined || val === null || Number(val) <= 9999999999.99,
    {
      message: "Nilai kapasitas unit melebihi batas maksimum.",
    }
  );

const optionalNullableNonNegInt = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === "number") return val;
    const trimmed = val.trim();
    if (trimmed === "") return null;
    if (!/^\d+$/.test(trimmed)) return NaN;
    return Number(trimmed);
  })
  .refine(
    (val) =>
      val === undefined ||
      val === null ||
      (Number.isSafeInteger(val) && val >= 0 && val <= 10000000),
    {
      message: "Nilai kapasitas lokasi harus berupa bilangan bulat non-negatif.",
    }
  );

const optionalNullableText = (maxLen: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === undefined || val === null || val.length <= maxLen, {
      message: `${label} maksimal ${maxLen} karakter.`,
    });

export const gudangCreateSchema = z.object({
  kodeGudang: z
    .string({ required_error: "Kode gudang wajib diisi." })
    .trim()
    .min(1, "Kode gudang tidak boleh kosong.")
    .max(50, "Kode gudang maksimal 50 karakter."),
  namaGudang: z
    .string({ required_error: "Nama gudang wajib diisi." })
    .trim()
    .min(1, "Nama gudang tidak boleh kosong.")
    .max(150, "Nama gudang maksimal 150 karakter."),
  alamat: optionalNullableText(500, "Alamat"),
  kapasitasMaksUnit: optionalNullableNonNegDecimal,
  kapasitasMaksSlot: optionalNullableNonNegInt,
  notes: optionalNullableText(500, "Catatan"),
  isDefault: z.boolean().optional().default(false),
});

export const gudangUpdateSchema = z
  .object({
    kodeGudang: z
      .string()
      .trim()
      .min(1, "Kode gudang tidak boleh kosong.")
      .max(50, "Kode gudang maksimal 50 karakter.")
      .optional(),
    namaGudang: z
      .string()
      .trim()
      .min(1, "Nama gudang tidak boleh kosong.")
      .max(150, "Nama gudang maksimal 150 karakter.")
      .optional(),
    alamat: optionalNullableText(500, "Alamat"),
    kapasitasMaksUnit: optionalNullableNonNegDecimal,
    kapasitasMaksSlot: optionalNullableNonNegInt,
    notes: optionalNullableText(500, "Catatan"),
    isDefault: z.boolean().optional(),
    isArchived: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export const zonaCreateSchema = z.object({
  kodeZona: z
    .string({ required_error: "Kode zona wajib diisi." })
    .trim()
    .min(1, "Kode zona tidak boleh kosong.")
    .max(50, "Kode zona maksimal 50 karakter."),
  namaZona: z
    .string({ required_error: "Nama zona wajib diisi." })
    .trim()
    .min(1, "Nama zona tidak boleh kosong.")
    .max(150, "Nama zona maksimal 150 karakter."),
  kapasitasMaksUnit: optionalNullableNonNegDecimal,
  kapasitasMaksSlot: optionalNullableNonNegInt,
  notes: optionalNullableText(500, "Catatan"),
});

export const zonaUpdateSchema = z
  .object({
    kodeZona: z
      .string()
      .trim()
      .min(1, "Kode zona tidak boleh kosong.")
      .max(50, "Kode zona maksimal 50 karakter.")
      .optional(),
    namaZona: z
      .string()
      .trim()
      .min(1, "Nama zona tidak boleh kosong.")
      .max(150, "Nama zona maksimal 150 karakter.")
      .optional(),
    kapasitasMaksUnit: optionalNullableNonNegDecimal,
    kapasitasMaksSlot: optionalNullableNonNegInt,
    notes: optionalNullableText(500, "Catatan"),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export const lokasiCreateSchema = z.object({
  zonaId: z
    .union([z.number().int().positive(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  kodeLokasi: z
    .string({ required_error: "Kode lokasi wajib diisi." })
    .trim()
    .min(1, "Kode lokasi tidak boleh kosong.")
    .max(50, "Kode lokasi maksimal 50 karakter."),
  namaLokasi: z
    .string({ required_error: "Nama lokasi wajib diisi." })
    .trim()
    .min(1, "Nama lokasi tidak boleh kosong.")
    .max(150, "Nama lokasi maksimal 150 karakter."),
  kapasitasMaksUnit: optionalNullableNonNegDecimal,
  notes: optionalNullableText(500, "Catatan"),
});

export const lokasiUpdateSchema = z
  .object({
    zonaId: z.union([z.number().int().positive(), z.null()]).optional(),
    kodeLokasi: z
      .string()
      .trim()
      .min(1, "Kode lokasi tidak boleh kosong.")
      .max(50, "Kode lokasi maksimal 50 karakter.")
      .optional(),
    namaLokasi: z
      .string()
      .trim()
      .min(1, "Nama lokasi tidak boleh kosong.")
      .max(150, "Nama lokasi maksimal 150 karakter.")
      .optional(),
    kapasitasMaksUnit: optionalNullableNonNegDecimal,
    notes: optionalNullableText(500, "Catatan"),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export const stokGudangUpdateSchema = z
  .object({
    lokasiId: z.union([z.number().int().positive(), z.null()]).optional(),
    stokMinimum: optionalNullableNonNegDecimal,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

export const gudangSettingsSchema = z
  .object({
    defaultGudangId: z
      .number({ invalid_type_error: "Gudang default wajib dipilih." })
      .int("ID gudang default tidak valid.")
      .positive("ID gudang default tidak valid.")
      .nullable(),
    capacityWarningAmberPct: z
      .number({ invalid_type_error: "Ambang peringatan kuning harus berupa angka." })
      .min(1, "Ambang peringatan kuning harus lebih besar dari 0%.")
      .max(1000, "Ambang peringatan kuning maksimal 1000%."),
    capacityWarningRedPct: z
      .number({ invalid_type_error: "Ambang peringatan merah harus berupa angka." })
      .min(1, "Ambang peringatan merah harus lebih besar dari 0%.")
      .max(1000, "Ambang peringatan merah maksimal 1000%."),
    defaultTransferMode: z.enum(TRANSFER_MODES, {
      errorMap: () => ({ message: "Mode transfer stok default tidak valid." }),
    }),
  })
  .refine(
    (data) => data.capacityWarningAmberPct <= data.capacityWarningRedPct,
    {
      message:
        "Ambang peringatan kuning (amber) tidak boleh lebih besar dari ambang peringatan merah.",
    }
  );

export const adjustmentReasonCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .max(50, "Kode alasan maksimal 50 karakter.")
    .optional(),
  name: z
    .string({ required_error: "Nama alasan penyesuaian wajib diisi." })
    .trim()
    .min(1, "Nama alasan penyesuaian tidak boleh kosong.")
    .max(100, "Nama alasan penyesuaian maksimal 100 karakter."),
  isActive: z.boolean().optional().default(true),
});

export const adjustmentReasonUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama alasan penyesuaian tidak boleh kosong.")
      .max(100, "Nama alasan penyesuaian maksimal 100 karakter.")
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Tidak ada data yang diperbarui.",
  });

// ---------------------------------------------------------------------------
// Archive & Delete Guardrails (exported cleanly for Ticket #49 Transfer Stok)
// ---------------------------------------------------------------------------

export interface GudangArchiveBlocker {
  code: "IS_DEFAULT" | "POSITIVE_STOCK" | "IN_TRANSIT_TRANSFER";
  message: string;
}

/**
 * Checks whether a Gudang has any in-transit (`DALAM_PERJALANAN`) Transfer Stok.
 * Safely detects whether `transfer_stok` table exists so Ticket #49 works
 * immediately upon migration without tight coupling.
 */
export async function hasGudangInTransitTransfers(
  txOrDb: GudangDbExecutor,
  gudangId: number
): Promise<boolean> {
  const reg = await txOrDb.execute<{ reg: string | null }>(
    sql`SELECT to_regclass('public.transfer_stok')::text AS reg`
  );
  if (!reg.rows[0]?.reg) {
    return false;
  }

  const found = await txOrDb.execute<{ found: number }>(sql`
    SELECT 1 AS found
    FROM transfer_stok
    WHERE status = 'DALAM_PERJALANAN'
      AND (source_gudang_id = ${gudangId} OR dest_gudang_id = ${gudangId})
    LIMIT 1
  `);
  return found.rows.length > 0;
}

export async function hasGudangPositiveStock(
  txOrDb: GudangDbExecutor,
  gudangId: number
): Promise<boolean> {
  const found = await txOrDb.execute<{ found: number }>(sql`
    SELECT 1 AS found
    FROM stok_gudang
    WHERE gudang_id = ${gudangId}
      AND sisa_stok > 0
    LIMIT 1
  `);
  return found.rows.length > 0;
}

export async function hasGudangMutasiStok(
  txOrDb: GudangDbExecutor,
  gudangId: number
): Promise<boolean> {
  const found = await txOrDb
    .select({ id: mutasiStok.id })
    .from(mutasiStok)
    .where(eq(mutasiStok.gudangId, gudangId))
    .limit(1);
  return found.length > 0;
}

/**
 * Evaluates all archive guardrails for a Gudang.
 * Blocks archiving if:
 * - `is_default = true`
 * - any `stok_gudang.sisa_stok > 0`
 * - any Transfer Stok is `DALAM_PERJALANAN` from or to this Gudang
 */
export async function checkGudangArchiveBlockers(
  txOrDb: GudangDbExecutor,
  target: Pick<Gudang, "id" | "isDefault">
): Promise<GudangArchiveBlocker[]> {
  const blockers: GudangArchiveBlocker[] = [];

  if (target.isDefault) {
    blockers.push({
      code: "IS_DEFAULT",
      message:
        "Gudang default tidak dapat diarsipkan. Tetapkan gudang aktif lain sebagai default terlebih dahulu.",
    });
  }

  if (await hasGudangPositiveStock(txOrDb, target.id)) {
    blockers.push({
      code: "POSITIVE_STOCK",
      message:
        "Gudang tidak dapat diarsipkan karena masih memiliki Sisa Stok lebih dari 0.",
    });
  }

  if (await hasGudangInTransitTransfers(txOrDb, target.id)) {
    blockers.push({
      code: "IN_TRANSIT_TRANSFER",
      message:
        "Gudang tidak dapat diarsipkan karena masih memiliki Transfer Stok berstatus Dalam Perjalanan.",
    });
  }

  return blockers;
}

/**
 * Atomically reassigns the active default Gudang inside an existing transaction.
 */
export async function reassignDefaultGudangInTx(
  tx: GudangDbExecutor,
  newDefaultGudangId: number
): Promise<Gudang> {
  const [target] = await tx
    .select()
    .from(gudang)
    .where(eq(gudang.id, newDefaultGudangId))
    .limit(1);

  if (!target) {
    throw new GudangDomainError("Gudang yang dipilih tidak ditemukan.", 404);
  }
  if (target.isArchived) {
    throw new GudangDomainError(
      "Gudang yang sudah diarsipkan tidak dapat dijadikan gudang default.",
      409
    );
  }

  const now = new Date();
  await tx
    .update(gudang)
    .set({ isDefault: false, updatedAt: now })
    .where(and(eq(gudang.isDefault, true), ne(gudang.id, newDefaultGudangId)));

  const [updated] = await tx
    .update(gudang)
    .set({ isDefault: true, updatedAt: now })
    .where(eq(gudang.id, newDefaultGudangId))
    .returning();

  return updated!;
}

// ---------------------------------------------------------------------------
// Gudang Settings (`system_settings` key: "gudang")
// Exported for Ticket #49 (Transfer Stok) & Capacity monitoring
// ---------------------------------------------------------------------------

const GUDANG_SETTINGS_FIELD_LABELS: Record<keyof GudangSettings, string> = {
  defaultGudangId: "Gudang default",
  capacityWarningAmberPct: "Ambang peringatan kuning (%)",
  capacityWarningRedPct: "Ambang peringatan merah (%)",
  defaultTransferMode: "Mode transfer stok default",
};

export async function getGudangSettings(
  dbArg?: AppDatabase
): Promise<GudangSettings> {
  const db = dbArg ?? getDb();

  const [[settingRow], [defaultRow]] = await Promise.all([
    db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, "gudang"))
      .limit(1),
    db
      .select({ id: gudang.id })
      .from(gudang)
      .where(and(eq(gudang.isDefault, true), eq(gudang.isArchived, false)))
      .limit(1),
  ]);

  const raw =
    settingRow && typeof settingRow.value === "object" && settingRow.value !== null
      ? (settingRow.value as Record<string, unknown>)
      : {};

  const parsed = gudangSettingsSchema.safeParse({
    ...DEFAULT_GUDANG_SETTINGS,
    ...raw,
    defaultGudangId: defaultRow?.id ?? null,
  });

  if (parsed.success) {
    return parsed.data;
  }

  return {
    ...DEFAULT_GUDANG_SETTINGS,
    defaultGudangId: defaultRow?.id ?? null,
  };
}

export async function updateGudangSettings(
  input: GudangSettings,
  actor: { id: number; username: string }
): Promise<GudangSettings> {
  const db = getDb();
  const previous = await getGudangSettings(db);

  await db.transaction(async (tx) => {
    if (input.defaultGudangId !== null) {
      await reassignDefaultGudangInTx(tx, input.defaultGudangId);
    }

    const storedPayload = {
      capacityWarningAmberPct: input.capacityWarningAmberPct,
      capacityWarningRedPct: input.capacityWarningRedPct,
      defaultTransferMode: input.defaultTransferMode,
    };

    await tx
      .insert(systemSettings)
      .values({
        key: "gudang",
        value: storedPayload,
        updatedAt: new Date(),
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          value: storedPayload,
          updatedAt: new Date(),
          updatedBy: actor.id,
        },
      });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "gudang",
        metadata: buildSettingsDiffMetadata(
          "gudang",
          previous as unknown as Record<string, unknown>,
          input as unknown as Record<string, unknown>
        ),
        details: formatSettingsDiff(
          "Pengaturan Gudang",
          previous as unknown as Record<string, unknown>,
          input as unknown as Record<string, unknown>,
          GUDANG_SETTINGS_FIELD_LABELS
        ),
      },
      tx
    );
  });

  return getGudangSettings(db);
}

// ---------------------------------------------------------------------------
// Capacity Calculation & Listing Helpers
// ---------------------------------------------------------------------------

export interface GudangWithCapacity {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  alamat: string | null;
  kapasitasMaksUnit: string | null;
  kapasitasMaksSlot: number | null;
  isDefault: boolean;
  isArchived: boolean;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  stockedItemCount: number;
  totalUnits: string;
  occupiedSlots: number;
  registeredSlots: number;
  zonaCount: number;
  lokasiCount: number;
  unitUtilization: CapacityUtilizationMetric;
  slotUtilization: CapacityUtilizationMetric;
  overallCapacityStatus: CapacityStatus;
}

export interface ZonaCapacityRow {
  id: number;
  gudangId: number;
  kodeZona: string;
  namaZona: string;
  kapasitasMaksUnit: string | null;
  kapasitasMaksSlot: number | null;
  totalUnits: string;
  occupiedSlots: number;
  registeredSlots: number;
  unitUtilization: CapacityUtilizationMetric;
  slotUtilization: CapacityUtilizationMetric;
  overallCapacityStatus: CapacityStatus;
}

export interface GudangCapacityDetail extends GudangWithCapacity {
  zones: ZonaCapacityRow[];
}

export async function listGudangWithCapacity(
  db: AppDatabase,
  options?: {
    q?: string;
    archived?: "false" | "true" | "all";
    settings?: GudangSettings;
  }
): Promise<{ items: GudangWithCapacity[]; settings: GudangSettings }> {
  const settings = options?.settings ?? (await getGudangSettings(db));
  const q = options?.q?.trim() ?? "";
  const archived = options?.archived ?? "false";

  const conditions = [];
  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(gudang.kodeGudang, pattern),
        ilike(gudang.namaGudang, pattern),
        ilike(gudang.alamat, pattern)
      )!
    );
  }
  if (archived === "false") {
    conditions.push(eq(gudang.isArchived, false));
  } else if (archived === "true") {
    conditions.push(eq(gudang.isArchived, true));
  }

  const rows = await db
    .select()
    .from(gudang)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id));

  if (rows.length === 0) {
    return { items: [], settings };
  }

  const ids = rows.map((r) => r.id);
  const idListSql = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );

  const [stockAggRes, zonaCountRes, lokasiCountRes] = await Promise.all([
    db.execute<{
      gudang_id: number;
      stocked_item_count: string;
      total_units: string;
      occupied_slots: string;
    }>(sql`
      SELECT
        gudang_id,
        COUNT(*) FILTER (WHERE sisa_stok > 0)::text AS stocked_item_count,
        COALESCE(SUM(sisa_stok), 0)::numeric(12, 2)::text AS total_units,
        COUNT(DISTINCT lokasi_id) FILTER (WHERE sisa_stok > 0 AND lokasi_id IS NOT NULL)::text AS occupied_slots
      FROM stok_gudang
      WHERE gudang_id IN (${idListSql})
      GROUP BY gudang_id
    `),
    db.execute<{ gudang_id: number; count: string }>(sql`
      SELECT gudang_id, COUNT(*)::text AS count
      FROM zona_gudang
      WHERE gudang_id IN (${idListSql})
      GROUP BY gudang_id
    `),
    db.execute<{ gudang_id: number; count: string }>(sql`
      SELECT gudang_id, COUNT(*)::text AS count
      FROM lokasi_gudang
      WHERE gudang_id IN (${idListSql})
      GROUP BY gudang_id
    `),
  ]);

  const stockMap = new Map(stockAggRes.rows.map((r) => [r.gudang_id, r]));
  const zonaMap = new Map(
    zonaCountRes.rows.map((r) => [r.gudang_id, Number(r.count)])
  );
  const lokasiMap = new Map(
    lokasiCountRes.rows.map((r) => [r.gudang_id, Number(r.count)])
  );

  const items: GudangWithCapacity[] = rows.map((row) => {
    const agg = stockMap.get(row.id);
    const stockedItemCount = agg ? Number(agg.stocked_item_count) : 0;
    const totalUnitsStr = agg ? agg.total_units : "0.00";
    const totalUnitsNum = Number(totalUnitsStr);
    const occupiedSlots = agg ? Number(agg.occupied_slots) : 0;
    const registeredSlots = lokasiMap.get(row.id) ?? 0;
    const zonaCount = zonaMap.get(row.id) ?? 0;

    const maxUnits =
      row.kapasitasMaksUnit !== null ? Number(row.kapasitasMaksUnit) : null;
    const effectiveMaxSlots =
      row.kapasitasMaksSlot !== null
        ? row.kapasitasMaksSlot
        : registeredSlots > 0
          ? registeredSlots
          : null;

    const unitUtilization = computeCapacityUtilization(
      totalUnitsNum,
      maxUnits,
      settings.capacityWarningAmberPct,
      settings.capacityWarningRedPct
    );
    const slotUtilization = computeCapacityUtilization(
      occupiedSlots,
      effectiveMaxSlots,
      settings.capacityWarningAmberPct,
      settings.capacityWarningRedPct
    );

    return {
      ...row,
      stockedItemCount,
      totalUnits: totalUnitsStr,
      occupiedSlots,
      registeredSlots,
      zonaCount,
      lokasiCount: registeredSlots,
      unitUtilization,
      slotUtilization,
      overallCapacityStatus: worstCapacityStatus(
        unitUtilization.status,
        slotUtilization.status
      ),
    };
  });

  return { items, settings };
}

export async function getGudangCapacitySummary(
  db: AppDatabase
): Promise<{ items: GudangCapacityDetail[]; settings: GudangSettings }> {
  const { items: warehouses, settings } = await listGudangWithCapacity(db, {
    archived: "false",
  });

  if (warehouses.length === 0) {
    return { items: [], settings };
  }

  const ids = warehouses.map((w) => w.id);
  const idListSql = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );

  const [zones, zoneAggRes] = await Promise.all([
    db
      .select()
      .from(zonaGudang)
      .where(sql`${zonaGudang.gudangId} IN (${idListSql})`)
      .orderBy(asc(zonaGudang.kodeZona), asc(zonaGudang.id)),
    db.execute<{
      zona_id: number;
      registered_slots: string;
      occupied_slots: string;
      total_units: string;
    }>(sql`
      SELECT
        lg.zona_id,
        COUNT(DISTINCT lg.id)::text AS registered_slots,
        COUNT(DISTINCT sg.lokasi_id) FILTER (WHERE sg.sisa_stok > 0)::text AS occupied_slots,
        COALESCE(SUM(sg.sisa_stok), 0)::numeric(12, 2)::text AS total_units
      FROM lokasi_gudang lg
      LEFT JOIN stok_gudang sg ON sg.lokasi_id = lg.id
      WHERE lg.gudang_id IN (${idListSql})
        AND lg.zona_id IS NOT NULL
      GROUP BY lg.zona_id
    `),
  ]);

  const zoneAggMap = new Map(zoneAggRes.rows.map((r) => [r.zona_id, r]));
  const zonesByGudang = new Map<number, ZonaCapacityRow[]>();

  for (const z of zones) {
    const agg = zoneAggMap.get(z.id);
    const registeredSlots = agg ? Number(agg.registered_slots) : 0;
    const occupiedSlots = agg ? Number(agg.occupied_slots) : 0;
    const totalUnitsStr = agg ? agg.total_units : "0.00";
    const maxUnits =
      z.kapasitasMaksUnit !== null ? Number(z.kapasitasMaksUnit) : null;
    const effectiveMaxSlots =
      z.kapasitasMaksSlot !== null
        ? z.kapasitasMaksSlot
        : registeredSlots > 0
          ? registeredSlots
          : null;

    const unitUtilization = computeCapacityUtilization(
      Number(totalUnitsStr),
      maxUnits,
      settings.capacityWarningAmberPct,
      settings.capacityWarningRedPct
    );
    const slotUtilization = computeCapacityUtilization(
      occupiedSlots,
      effectiveMaxSlots,
      settings.capacityWarningAmberPct,
      settings.capacityWarningRedPct
    );

    const row: ZonaCapacityRow = {
      id: z.id,
      gudangId: z.gudangId,
      kodeZona: z.kodeZona,
      namaZona: z.namaZona,
      kapasitasMaksUnit: z.kapasitasMaksUnit,
      kapasitasMaksSlot: z.kapasitasMaksSlot,
      totalUnits: totalUnitsStr,
      occupiedSlots,
      registeredSlots,
      unitUtilization,
      slotUtilization,
      overallCapacityStatus: worstCapacityStatus(
        unitUtilization.status,
        slotUtilization.status
      ),
    };

    const list = zonesByGudang.get(z.gudangId) ?? [];
    list.push(row);
    zonesByGudang.set(z.gudangId, list);
  }

  return {
    settings,
    items: warehouses.map((w) => ({
      ...w,
      zones: zonesByGudang.get(w.id) ?? [],
    })),
  };
}

// ---------------------------------------------------------------------------
// Adjustment Reasons (Pengaturan -> Inventaris)
// ---------------------------------------------------------------------------

function slugifyReasonCode(name: string): string {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return base || "CUSTOM";
}

export async function listAdjustmentReasons(
  dbArg?: AppDatabase
): Promise<AdjustmentReason[]> {
  const db = dbArg ?? getDb();
  return db
    .select()
    .from(adjustmentReasons)
    .orderBy(desc(adjustmentReasons.isSystem), asc(adjustmentReasons.id));
}

export async function createAdjustmentReason(
  input: { code?: string; name: string; isActive: boolean },
  actor: { id: number; username: string }
): Promise<AdjustmentReason> {
  const db = getDb();
  const code = (
    input.code && input.code.trim().length > 0
      ? input.code.trim().toUpperCase()
      : slugifyReasonCode(input.name)
  ).slice(0, 50);

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(adjustmentReasons)
      .values({
        code,
        name: input.name,
        isSystem: false,
        isActive: input.isActive,
      })
      .returning();

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        details: `Pengaturan Inventaris: tambah alasan penyesuaian "${created!.name}" (${created!.code})`,
      },
      tx
    );

    return created!;
  });
}

export async function updateAdjustmentReason(
  id: number,
  input: { name?: string; isActive?: boolean },
  actor: { id: number; username: string }
): Promise<AdjustmentReason> {
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(adjustmentReasons)
      .where(eq(adjustmentReasons.id, id))
      .limit(1);

    if (!existing) {
      throw new GudangDomainError(
        "Alasan penyesuaian stok tidak ditemukan.",
        404
      );
    }

    if (existing.isSystem) {
      throw new GudangDomainError(
        "Alasan penyesuaian bawaan sistem terkunci dan tidak dapat diubah atau dinonaktifkan.",
        409
      );
    }

    const nextName = input.name ?? existing.name;
    const nextIsActive = input.isActive ?? existing.isActive;

    const [updated] = await tx
      .update(adjustmentReasons)
      .set({
        name: nextName,
        isActive: nextIsActive,
      })
      .where(eq(adjustmentReasons.id, id))
      .returning();

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        details: formatSettingsDiff(
          `Pengaturan Inventaris (${existing.code})`,
          { name: existing.name, isActive: existing.isActive },
          { name: nextName, isActive: nextIsActive },
          { name: "Nama alasan", isActive: "Status aktif" }
        ),
      },
      tx
    );

    return updated!;
  });
}

export async function deleteAdjustmentReason(
  id: number,
  actor: { id: number; username: string }
): Promise<AdjustmentReason> {
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(adjustmentReasons)
      .where(eq(adjustmentReasons.id, id))
      .limit(1);

    if (!existing) {
      throw new GudangDomainError(
        "Alasan penyesuaian stok tidak ditemukan.",
        404
      );
    }

    if (existing.isSystem) {
      throw new GudangDomainError(
        "Alasan penyesuaian bawaan sistem terkunci dan tidak dapat dihapus.",
        409
      );
    }

    // Check if penyesuaian_stok table exists and references this reason
    const reg = await tx.execute<{ reg: string | null }>(
      sql`SELECT to_regclass('public.penyesuaian_stok')::text AS reg`
    );
    if (reg.rows[0]?.reg) {
      const ref = await tx.execute<{ found: number }>(
        sql`SELECT 1 AS found FROM penyesuaian_stok WHERE reason_id = ${id} LIMIT 1`
      );
      if (ref.rows.length > 0) {
        throw new GudangDomainError(
          "Alasan penyesuaian tidak dapat dihapus karena sudah digunakan pada dokumen Penyesuaian Stok. Nonaktifkan saja alasan ini.",
          409
        );
      }
    }

    const [deleted] = await tx
      .delete(adjustmentReasons)
      .where(eq(adjustmentReasons.id, id))
      .returning();

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        details: `Pengaturan Inventaris: hapus alasan penyesuaian "${existing.name}" (${existing.code})`,
      },
      tx
    );

    return deleted!;
  });
}
