import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  barang,
  gudang,
  kategori,
  lokasiGudang,
  mutasiStok,
  satuan,
  stokGudang,
  stokOpname,
  stokOpnameItems,
  users,
  zonaGudang,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { generateDocumentNumber } from "@/lib/document-numbering";
import {
  formatCentsToDecimal,
  MutasiStokError,
  parseDecimalToCents,
  postWarehouseMutationsInTx,
  voidDocumentMutationsInTx,
  type LedgerTx,
} from "@/lib/mutasi-stok";
import {
  createApprovalRequestInTx,
  PersetujuanError,
  withdrawActiveApprovalInTx,
} from "@/lib/persetujuan-core";
import { getInventarisApprovalSettings } from "@/lib/system-settings";
import { escapeIlike } from "@/lib/sql-utils";
import {
  formatMicroToUnitCost,
  MAX_UNIT_COST_MICRO,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";
import {
  STOK_OPNAME_STATUSES,
  type StokOpnameConflictItem,
  type StokOpnameDetailView,
  type StokOpnameItemView,
  type StokOpnameListItemView,
  type StokOpnameStatus,
} from "@/lib/stok-opname-constants";

const MAX_NUMERIC_12_2_CENTS = 999999999999;

export class StokOpnameError extends Error {
  readonly status: number;
  readonly conflicts?: StokOpnameConflictItem[];

  constructor(
    message: string,
    status: number,
    conflicts?: StokOpnameConflictItem[]
  ) {
    super(message);
    this.name = "StokOpnameError";
    this.status = status;
    this.conflicts = conflicts;
  }
}

export const createStokOpnameSchema = z.object({
  gudangId: z
    .number({ required_error: "Gudang wajib dipilih." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid."),
  zonaId: z
    .number({ invalid_type_error: "ID zona gudang tidak valid." })
    .int("ID zona gudang tidak valid.")
    .positive("ID zona gudang tidak valid.")
    .nullable()
    .optional(),
  kategoriId: z
    .number({ invalid_type_error: "ID kategori tidak valid." })
    .int("ID kategori tidak valid.")
    .positive("ID kategori tidak valid.")
    .nullable()
    .optional(),
  barangIds: z
    .array(
      z
        .number({ invalid_type_error: "ID barang tidak valid." })
        .int("ID barang tidak valid.")
        .positive("ID barang tidak valid.")
    )
    .max(2000, "Maksimal 2000 barang per sesi stok opname.")
    .optional(),
  notes: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan maksimal 500 karakter.",
    }),
});

const countedStokValueSchema = z
  .union([z.string(), z.number(), z.null()])
  .transform((val) => {
    if (val === null) return null;
    const str = typeof val === "number" ? String(val) : val.trim();
    return str === "" ? null : str;
  })
  .refine(
    (val) => val === null || /^\d+(\.\d{1,2})?$/.test(val),
    {
      message:
        "Jumlah hitung fisik harus berupa angka non-negatif (maksimal 2 angka desimal).",
    }
  )
  .refine(
    (val) => val === null || parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS,
    {
      message: "Jumlah hitung fisik melebihi batas maksimum.",
    }
  );

const patchUnitCostSchema = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const str = typeof val === "number" ? String(val) : val.trim();
    return str === "" ? null : str;
  })
  .refine(
    (val) =>
      val === undefined || val === null || /^\d+(\.\d{1,4})?$/.test(val),
    {
      message:
        "Biaya satuan harus berupa angka non-negatif (maksimal 4 angka desimal).",
    }
  )
  .refine(
    (val) =>
      val === undefined ||
      val === null ||
      parseUnitCostToMicro(val) <= MAX_UNIT_COST_MICRO,
    {
      message: "Biaya satuan melebihi batas maksimum.",
    }
  )
  .transform((val) => {
    if (val === undefined) return undefined;
    return val === null
      ? null
      : formatMicroToUnitCost(parseUnitCostToMicro(val));
  });

export const updateStokOpnameDraftSchema = z.object({
  notes: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === undefined || val === null || val.length <= 500, {
      message: "Catatan maksimal 500 karakter.",
    }),
  items: z
    .array(
      z.object({
        barangId: z
          .number({ required_error: "Barang wajib dipilih." })
          .int("ID barang tidak valid.")
          .positive("ID barang tidak valid."),
        countedStok: countedStokValueSchema,
        unitCost: patchUnitCostSchema,
        notes: z
          .union([z.string(), z.null()])
          .optional()
          .transform((val) => {
            if (val === undefined) return undefined;
            if (val === null) return null;
            const trimmed = val.trim();
            return trimmed.length > 0 ? trimmed : null;
          })
          .refine(
            (val) => val === undefined || val === null || val.length <= 500,
            { message: "Catatan baris maksimal 500 karakter." }
          ),
      })
    )
    .optional(),
});

export type CreateStokOpnameInput = z.infer<typeof createStokOpnameSchema>;
export type UpdateStokOpnameDraftInput = z.infer<
  typeof updateStokOpnameDraftSchema
>;

type DbOrTx = Pick<
  AppDatabase,
  "select" | "insert" | "update" | "delete" | "execute"
>;

async function loadHeaderRow(
  dbOrTx: DbOrTx,
  id: number
): Promise<StokOpnameListItemView | null> {
  const res = await dbOrTx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    kode_gudang: string;
    nama_gudang: string;
    zona_id: number | null;
    nama_zona: string | null;
    kategori_id: number | null;
    nama_kategori: string | null;
    status: StokOpnameStatus;
    submitted_by: number | null;
    submitted_at: Date | null;
    rejected_reason: string | null;
    revision_count: number;
    notes: string | null;
    void_note: string | null;
    dibuat_oleh: number;
    dibuat_oleh_username: string;
    difinalisasi_oleh: number | null;
    difinalisasi_oleh_username: string | null;
    dibatalkan_oleh: number | null;
    dibatalkan_oleh_username: string | null;
    divoid_oleh: number | null;
    divoid_oleh_username: string | null;
    snapshot_at: Date;
    finalized_at: Date | null;
    cancelled_at: Date | null;
    voided_at: Date | null;
    created_at: Date;
    updated_at: Date;
    total_items: number;
    counted_items: number;
    variance_items: number;
  }>(sql`
    SELECT
      so.id,
      so.document_number,
      so.gudang_id,
      g.kode_gudang,
      g.nama_gudang,
      so.zona_id,
      z.nama_zona,
      so.kategori_id,
      k.name AS nama_kategori,
      so.status,
      so.submitted_by,
      so.submitted_at,
      so.rejected_reason,
      so.revision_count,
      so.notes,
      so.void_note,
      so.dibuat_oleh,
      u_create.username AS dibuat_oleh_username,
      so.difinalisasi_oleh,
      u_fin.username AS difinalisasi_oleh_username,
      so.dibatalkan_oleh,
      u_cancel.username AS dibatalkan_oleh_username,
      so.divoid_oleh,
      u_void.username AS divoid_oleh_username,
      so.snapshot_at,
      so.finalized_at,
      so.cancelled_at,
      so.voided_at,
      so.created_at,
      so.updated_at,
      COUNT(soi.id)::int AS total_items,
      COUNT(soi.counted_stok)::int AS counted_items,
      COUNT(CASE WHEN soi.variance IS NOT NULL AND soi.variance <> 0 THEN 1 END)::int AS variance_items
    FROM stok_opname so
    INNER JOIN gudang g ON g.id = so.gudang_id
    INNER JOIN users u_create ON u_create.id = so.dibuat_oleh
    LEFT JOIN zona_gudang z ON z.id = so.zona_id
    LEFT JOIN kategori k ON k.id = so.kategori_id
    LEFT JOIN users u_fin ON u_fin.id = so.difinalisasi_oleh
    LEFT JOIN users u_cancel ON u_cancel.id = so.dibatalkan_oleh
    LEFT JOIN users u_void ON u_void.id = so.divoid_oleh
    LEFT JOIN stok_opname_items soi ON soi.stok_opname_id = so.id
    WHERE so.id = ${id}
    GROUP BY
      so.id, g.kode_gudang, g.nama_gudang, z.nama_zona, k.name,
      u_create.username, u_fin.username, u_cancel.username, u_void.username
    LIMIT 1
  `);

  const r = res.rows[0];
  if (!r) return null;

  return {
    id: r.id,
    documentNumber: r.document_number,
    gudangId: r.gudang_id,
    kodeGudang: r.kode_gudang,
    namaGudang: r.nama_gudang,
    zonaId: r.zona_id,
    namaZona: r.nama_zona,
    kategoriId: r.kategori_id,
    namaKategori: r.nama_kategori,
    status: r.status,
    submittedBy: r.submitted_by,
    submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
    rejectedReason: r.rejected_reason,
    revisionCount: r.revision_count,
    notes: r.notes,
    voidNote: r.void_note,
    dibuatOleh: r.dibuat_oleh,
    dibuatOlehUsername: r.dibuat_oleh_username,
    difinalisasiOleh: r.difinalisasi_oleh,
    difinalisasiOlehUsername: r.difinalisasi_oleh_username,
    dibatalkanOleh: r.dibatalkan_oleh,
    dibatalkanOlehUsername: r.dibatalkan_oleh_username,
    divoidOleh: r.divoid_oleh,
    divoidOlehUsername: r.divoid_oleh_username,
    snapshotAt: new Date(r.snapshot_at).toISOString(),
    finalizedAt: r.finalized_at ? new Date(r.finalized_at).toISOString() : null,
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
    voidedAt: r.voided_at ? new Date(r.voided_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    totalItems: Number(r.total_items),
    countedItems: Number(r.counted_items),
    varianceItems: Number(r.variance_items),
  };
}

export async function getStokOpnameDetail(
  id: number,
  dbOrTx: DbOrTx = getDb()
): Promise<StokOpnameDetailView | null> {
  const header = await loadHeaderRow(dbOrTx, id);
  if (!header) return null;

  const itemRows = await dbOrTx
    .select({
      id: stokOpnameItems.id,
      stokOpnameId: stokOpnameItems.stokOpnameId,
      barangId: stokOpnameItems.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      kategoriName: kategori.name,
      lokasiId: stokOpnameItems.lokasiId,
      kodeLokasi: lokasiGudang.kodeLokasi,
      namaLokasi: lokasiGudang.namaLokasi,
      systemStokSnapshot: stokOpnameItems.systemStokSnapshot,
      snapshotLastMutasiId: stokOpnameItems.snapshotLastMutasiId,
      countedStok: stokOpnameItems.countedStok,
      variance: stokOpnameItems.variance,
      unitCost: stokOpnameItems.unitCost,
      notes: stokOpnameItems.notes,
      mutasiStokId: stokOpnameItems.mutasiStokId,
      updatedAt: stokOpnameItems.updatedAt,
    })
    .from(stokOpnameItems)
    .innerJoin(barang, eq(stokOpnameItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
    .leftJoin(lokasiGudang, eq(stokOpnameItems.lokasiId, lokasiGudang.id))
    .where(eq(stokOpnameItems.stokOpnameId, id))
    .orderBy(asc(barang.kodeSku), asc(stokOpnameItems.id));

  const items: StokOpnameItemView[] = itemRows.map((row) => ({
    id: row.id,
    stokOpnameId: row.stokOpnameId,
    barangId: row.barangId,
    kodeSku: row.kodeSku,
    namaBarang: row.namaBarang,
    satuanName: row.satuanName,
    kategoriName: row.kategoriName ?? null,
    lokasiId: row.lokasiId ?? null,
    kodeLokasi: row.kodeLokasi ?? null,
    namaLokasi: row.namaLokasi ?? null,
    systemStokSnapshot: String(row.systemStokSnapshot),
    snapshotLastMutasiId: row.snapshotLastMutasiId ?? null,
    countedStok: row.countedStok !== null ? String(row.countedStok) : null,
    variance: row.variance !== null ? String(row.variance) : null,
    unitCost: row.unitCost !== null ? String(row.unitCost) : null,
    notes: row.notes ?? null,
    mutasiStokId: row.mutasiStokId ?? null,
    updatedAt: row.updatedAt.toISOString(),
  }));

  return {
    ...header,
    items,
  };
}

export interface ListStokOpnameParams {
  q?: string;
  gudangId?: number;
  status?: StokOpnameStatus;
  page?: number;
  pageSize?: number;
}

export async function listStokOpnameSessions(
  params: ListStokOpnameParams = {},
  db: AppDatabase = getDb()
): Promise<{
  items: StokOpnameListItemView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (params.gudangId) {
    conditions.push(eq(stokOpname.gudangId, params.gudangId));
  }
  if (params.status && STOK_OPNAME_STATUSES.includes(params.status)) {
    conditions.push(eq(stokOpname.status, params.status));
  }
  const q = params.q?.trim();
  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(stokOpname.documentNumber, pattern),
        ilike(stokOpname.notes, pattern)
      )
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(stokOpname)
    .where(whereClause);

  const total = Number(countRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const idRows = await db
    .select({ id: stokOpname.id })
    .from(stokOpname)
    .where(whereClause)
    .orderBy(desc(stokOpname.createdAt), desc(stokOpname.id))
    .limit(pageSize)
    .offset(offset);

  if (idRows.length === 0) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const ids = idRows.map((r) => r.id);
  const rows = await Promise.all(ids.map((id) => loadHeaderRow(db, id)));
  const items = rows.filter((r): r is StokOpnameListItemView => r !== null);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function createStokOpnameDraft(
  input: CreateStokOpnameInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<StokOpnameDetailView> {
  return db.transaction(async (tx) => {
    // Validate gudang exists and is active (non-locking read so warehouse is NOT frozen)
    const [targetGudang] = await tx
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        isArchived: gudang.isArchived,
      })
      .from(gudang)
      .where(eq(gudang.id, input.gudangId))
      .limit(1);

    if (!targetGudang) {
      throw new StokOpnameError("Gudang tidak ditemukan.", 404);
    }
    if (targetGudang.isArchived) {
      throw new StokOpnameError(
        `Gudang [${targetGudang.kodeGudang}] sudah diarsipkan dan tidak dapat di-opname.`,
        409
      );
    }

    // Validate optional zona belongs to gudang
    if (input.zonaId) {
      const [z] = await tx
        .select({ id: zonaGudang.id, gudangId: zonaGudang.gudangId })
        .from(zonaGudang)
        .where(eq(zonaGudang.id, input.zonaId))
        .limit(1);
      if (!z || z.gudangId !== input.gudangId) {
        throw new StokOpnameError(
          "Zona gudang tidak ditemukan pada gudang yang dipilih.",
          400
        );
      }
    }

    // Validate optional kategori exists
    if (input.kategoriId) {
      const [k] = await tx
        .select({ id: kategori.id })
        .from(kategori)
        .where(eq(kategori.id, input.kategoriId))
        .limit(1);
      if (!k) {
        throw new StokOpnameError("Kategori tidak ditemukan.", 404);
      }
    }

    // Determine included active barang IDs
    let targetBarangIds: number[];

    if (input.barangIds && input.barangIds.length > 0) {
      const uniqueIds = Array.from(new Set(input.barangIds));
      const found = await tx
        .select({
          id: barang.id,
          isArchived: barang.isArchived,
          kodeSku: barang.kodeSku,
        })
        .from(barang)
        .where(inArray(barang.id, uniqueIds))
        .orderBy(asc(barang.kodeSku), asc(barang.id));

      if (found.length !== uniqueIds.length) {
        throw new StokOpnameError("Sebagian barang tidak ditemukan.", 404);
      }
      const archived = found.find((b) => b.isArchived);
      if (archived) {
        throw new StokOpnameError(
          `Barang [${archived.kodeSku}] sudah diarsipkan dan tidak dapat dimasukkan ke stok opname.`,
          409
        );
      }
      targetBarangIds = found.map((b) => b.id);
    } else {
      const barangConditions = [eq(barang.isArchived, false)];
      if (input.kategoriId) {
        barangConditions.push(eq(barang.kategoriId, input.kategoriId));
      }

      if (input.zonaId) {
        // Scope to active barang placed in lokasi_gudang belonging to zonaId in this gudang
        const scopedRows = await tx
          .select({ id: barang.id })
          .from(barang)
          .innerJoin(
            stokGudang,
            and(
              eq(stokGudang.barangId, barang.id),
              eq(stokGudang.gudangId, input.gudangId)
            )
          )
          .innerJoin(
            lokasiGudang,
            and(
              eq(lokasiGudang.id, stokGudang.lokasiId),
              eq(lokasiGudang.zonaId, input.zonaId)
            )
          )
          .where(and(...barangConditions))
          .orderBy(asc(barang.kodeSku), asc(barang.id));
        targetBarangIds = scopedRows.map((r) => r.id);
      } else {
        const scopedRows = await tx
          .select({ id: barang.id })
          .from(barang)
          .where(and(...barangConditions))
          .orderBy(asc(barang.kodeSku), asc(barang.id));
        targetBarangIds = scopedRows.map((r) => r.id);
      }
    }

    if (targetBarangIds.length === 0) {
      throw new StokOpnameError(
        "Tidak ada barang aktif yang sesuai dengan cakupan stok opname.",
        400
      );
    }

    // Issue immutable OPN Nomor Dokumen
    const generated = await generateDocumentNumber(tx, "OPN");
    const now = new Date();

    const [createdHeader] = await tx
      .insert(stokOpname)
      .values({
        documentNumber: generated.documentNumber,
        gudangId: input.gudangId,
        zonaId: input.zonaId ?? null,
        kategoriId: input.kategoriId ?? null,
        status: "DRAFT",
        notes: input.notes ?? null,
        dibuatOleh: actor.id,
        snapshotAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    // Snapshot current stok_gudang.sisa_stok, lokasi_id, and latest mutasi_stok.id per (gudang, barang)
    const stokRows = await tx
      .select({
        barangId: stokGudang.barangId,
        sisaStok: stokGudang.sisaStok,
        lokasiId: stokGudang.lokasiId,
      })
      .from(stokGudang)
      .where(
        and(
          eq(stokGudang.gudangId, input.gudangId),
          inArray(stokGudang.barangId, targetBarangIds)
        )
      );
    const stokByBarangId = new Map(stokRows.map((r) => [r.barangId, r]));

    const latestMutasiRes = await tx.execute<{
      barang_id: number;
      max_id: number;
    }>(sql`
      SELECT barang_id, MAX(id)::int AS max_id
      FROM mutasi_stok
      WHERE gudang_id = ${input.gudangId}
        AND barang_id IN (${sql.join(
          targetBarangIds.map((id) => sql`${id}`),
          sql`, `
        )})
      GROUP BY barang_id
    `);
    const latestMutasiByBarangId = new Map(
      latestMutasiRes.rows.map((r) => [r.barang_id, Number(r.max_id)])
    );

    await tx.insert(stokOpnameItems).values(
      targetBarangIds.map((bId) => {
        const sg = stokByBarangId.get(bId);
        return {
          stokOpnameId: createdHeader!.id,
          barangId: bId,
          lokasiId: sg?.lokasiId ?? null,
          systemStokSnapshot: sg ? String(sg.sisaStok) : "0.00",
          snapshotLastMutasiId: latestMutasiByBarangId.get(bId) ?? null,
          countedStok: null,
          variance: null,
          notes: null,
          mutasiStokId: null,
          updatedAt: now,
        };
      })
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "OPNAME_CREATE",
        entityType: "OPN",
        entityId: createdHeader!.id,
        documentNumber: createdHeader!.documentNumber,
        details: `Buat draf Stok Opname ${createdHeader!.documentNumber} (${targetBarangIds.length} barang).`,
      },
      tx
    );

    const detail = await getStokOpnameDetail(createdHeader!.id, tx);
    return detail!;
  });
}

export async function updateStokOpnameDraft(
  id: number,
  input: UpdateStokOpnameDraftInput,
  db: AppDatabase = getDb()
): Promise<StokOpnameDetailView> {
  return db.transaction(async (tx) => {
    const lockRes = await tx.execute<{ id: number; status: string }>(sql`
      SELECT id, status FROM stok_opname WHERE id = ${id} FOR UPDATE
    `);
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "DITOLAK") {
      throw new StokOpnameError(
        existing.status === "MENUNGGU_PERSETUJUAN"
          ? "Sesi stok opname sedang menunggu persetujuan. Tarik kembali terlebih dahulu untuk mengubah."
          : "Hanya sesi stok opname berstatus DRAFT atau DITOLAK yang dapat diubah.",
        409
      );
    }

    const now = new Date();
    if (input.notes !== undefined) {
      await tx
        .update(stokOpname)
        .set({ notes: input.notes, updatedAt: now })
        .where(eq(stokOpname.id, id));
    }

    if (input.items && input.items.length > 0) {
      const existingItems = await tx
        .select({
          id: stokOpnameItems.id,
          barangId: stokOpnameItems.barangId,
          systemStokSnapshot: stokOpnameItems.systemStokSnapshot,
        })
        .from(stokOpnameItems)
        .where(eq(stokOpnameItems.stokOpnameId, id));

      const itemByBarangId = new Map(
        existingItems.map((item) => [item.barangId, item])
      );

      for (const patch of input.items) {
        const target = itemByBarangId.get(patch.barangId);
        if (!target) {
          throw new StokOpnameError(
            `Barang dengan ID ${patch.barangId} tidak terdaftar pada sesi stok opname ini.`,
            400
          );
        }

        let countedFormatted: string | null = null;
        let varianceFormatted: string | null = null;
        if (patch.countedStok !== null) {
          const countedCents = parseDecimalToCents(patch.countedStok);
          const snapshotCents = parseDecimalToCents(
            String(target.systemStokSnapshot)
          );
          countedFormatted = formatCentsToDecimal(countedCents);
          varianceFormatted = formatCentsToDecimal(countedCents - snapshotCents);
        }

        const updatePayload: {
          countedStok: string | null;
          variance: string | null;
          updatedAt: Date;
          unitCost?: string | null;
          notes?: string | null;
        } = {
          countedStok: countedFormatted,
          variance: varianceFormatted,
          updatedAt: now,
        };
        if (patch.unitCost !== undefined) {
          updatePayload.unitCost = patch.unitCost;
        }
        if (patch.notes !== undefined) {
          updatePayload.notes = patch.notes;
        }

        await tx
          .update(stokOpnameItems)
          .set(updatePayload)
          .where(eq(stokOpnameItems.id, target.id));
      }

      await tx
        .update(stokOpname)
        .set({ updatedAt: now })
        .where(eq(stokOpname.id, id));
    }

    const detail = await getStokOpnameDetail(id, tx);
    return detail!;
  });
}

export const voidStokOpnameSchema = z.object({
  voidNote: z
    .string({ required_error: "Catatan alasan VOID wajib diisi." })
    .trim()
    .min(1, "Catatan alasan VOID wajib diisi.")
    .max(500, "Catatan alasan VOID maksimal 500 karakter."),
});

export async function refreshStokOpnameDraft(
  id: number,
  options?: { resetCountedForConflicts?: boolean },
  db: AppDatabase = getDb()
): Promise<{
  item: StokOpnameDetailView;
  refreshedCount: number;
  changedBarangIds: number[];
}> {
  return db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      gudang_id: number;
      status: string;
    }>(sql`
      SELECT id, gudang_id, status FROM stok_opname WHERE id = ${id} FOR UPDATE
    `);
    const opname = lockRes.rows[0];
    if (!opname) {
      throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
    }
    if (opname.status !== "DRAFT" && opname.status !== "DITOLAK") {
      throw new StokOpnameError(
        "Hanya sesi stok opname berstatus DRAFT atau DITOLAK yang dapat dimuat ulang snapshot-nya.",
        409
      );
    }

    const items = await tx
      .select({
        id: stokOpnameItems.id,
        barangId: stokOpnameItems.barangId,
        systemStokSnapshot: stokOpnameItems.systemStokSnapshot,
        snapshotLastMutasiId: stokOpnameItems.snapshotLastMutasiId,
        countedStok: stokOpnameItems.countedStok,
      })
      .from(stokOpnameItems)
      .where(eq(stokOpnameItems.stokOpnameId, id))
      .orderBy(asc(stokOpnameItems.barangId));

    const barangIds = items.map((i) => i.barangId);
    const changedBarangIds: number[] = [];
    const now = new Date();

    if (barangIds.length > 0) {
      const stokRows = await tx
        .select({
          barangId: stokGudang.barangId,
          sisaStok: stokGudang.sisaStok,
          lokasiId: stokGudang.lokasiId,
        })
        .from(stokGudang)
        .where(
          and(
            eq(stokGudang.gudangId, opname.gudang_id),
            inArray(stokGudang.barangId, barangIds)
          )
        );
      const stokByBarangId = new Map(stokRows.map((r) => [r.barangId, r]));

      const latestMutasiRes = await tx.execute<{
        barang_id: number;
        max_id: number;
      }>(sql`
        SELECT barang_id, MAX(id)::int AS max_id
        FROM mutasi_stok
        WHERE gudang_id = ${opname.gudang_id}
          AND barang_id IN (${sql.join(
            barangIds.map((bId) => sql`${bId}`),
            sql`, `
          )})
        GROUP BY barang_id
      `);
      const latestMutasiByBarangId = new Map(
        latestMutasiRes.rows.map((r) => [r.barang_id, Number(r.max_id)])
      );

      for (const item of items) {
        const sg = stokByBarangId.get(item.barangId);
        const latestStok = sg ? String(sg.sisaStok) : "0.00";
        const latestMutasiId = latestMutasiByBarangId.get(item.barangId) ?? null;

        const changed =
          latestMutasiId !== (item.snapshotLastMutasiId ?? null) ||
          parseDecimalToCents(latestStok) !==
            parseDecimalToCents(String(item.systemStokSnapshot));

        if (changed) {
          changedBarangIds.push(item.barangId);
        }

        let nextCounted: string | null =
          item.countedStok !== null ? String(item.countedStok) : null;
        if (changed && options?.resetCountedForConflicts) {
          nextCounted = null;
        }

        const nextVariance =
          nextCounted !== null
            ? formatCentsToDecimal(
                parseDecimalToCents(nextCounted) -
                  parseDecimalToCents(latestStok)
              )
            : null;

        await tx
          .update(stokOpnameItems)
          .set({
            lokasiId: sg?.lokasiId ?? null,
            systemStokSnapshot: latestStok,
            snapshotLastMutasiId: latestMutasiId,
            countedStok: nextCounted,
            variance: nextVariance,
            updatedAt: now,
          })
          .where(eq(stokOpnameItems.id, item.id));
      }
    }

    await tx
      .update(stokOpname)
      .set({
        snapshotAt: now,
        updatedAt: now,
      })
      .where(eq(stokOpname.id, id));

    const detail = await getStokOpnameDetail(id, tx);
    return {
      item: detail!,
      refreshedCount: items.length,
      changedBarangIds,
    };
  });
}

export async function executeFinalizeStokOpnameInTx(
  tx: LedgerTx,
  id: number,
  actor: { id: number; username: string },
  options?: { allowedStatuses?: readonly string[] }
): Promise<{
  item: StokOpnameDetailView;
  postedMutationsCount: number;
}> {
  const allowedStatuses = options?.allowedStatuses ?? ["DRAFT", "DITOLAK"];

  // 1. Lock stok_opname header
  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    status: string;
    notes: string | null;
  }>(sql`
    SELECT id, document_number, gudang_id, status, notes
    FROM stok_opname
    WHERE id = ${id}
    FOR UPDATE
  `);
  const opname = lockRes.rows[0];
  if (!opname) {
    throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
  }
  if (!allowedStatuses.includes(opname.status)) {
    throw new StokOpnameError(
      "Status sesi stok opname tidak mengizinkan finalisasi.",
      409
    );
  }

  // 2. Load items with barang & satuan info
  const allItems = await tx
    .select({
      id: stokOpnameItems.id,
      barangId: stokOpnameItems.barangId,
      lokasiId: stokOpnameItems.lokasiId,
      systemStokSnapshot: stokOpnameItems.systemStokSnapshot,
      snapshotLastMutasiId: stokOpnameItems.snapshotLastMutasiId,
      countedStok: stokOpnameItems.countedStok,
      unitCost: stokOpnameItems.unitCost,
      notes: stokOpnameItems.notes,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
    })
    .from(stokOpnameItems)
    .innerJoin(barang, eq(stokOpnameItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .where(eq(stokOpnameItems.stokOpnameId, id))
    .orderBy(asc(stokOpnameItems.barangId));

  const countedItems = allItems.filter((item) => item.countedStok !== null);
  if (countedItems.length === 0) {
    throw new StokOpnameError(
      "Minimal satu barang harus memiliki jumlah hitung fisik sebelum finalisasi.",
      400
    );
  }

  const countedBarangIds = Array.from(
    new Set(countedItems.map((i) => i.barangId))
  ).sort((a, b) => a - b);

  // 3. Acquire deterministic FOR UPDATE locks on barang, gudang, and stok_gudang
  const barangLockRes = await tx.execute<{
    id: number;
    kode_sku: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_sku, is_archived
    FROM barang
    WHERE id IN (${sql.join(
      countedBarangIds.map((bId) => sql`${bId}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);
  const barangLockMap = new Map(barangLockRes.rows.map((r) => [r.id, r]));
  for (const bId of countedBarangIds) {
    const b = barangLockMap.get(bId);
    if (!b) {
      throw new StokOpnameError("Barang tidak ditemukan.", 404);
    }
    if (b.is_archived) {
      throw new StokOpnameError(
        `Barang [${b.kode_sku}] sudah diarsipkan dan tidak dapat difinalisasi.`,
        409
      );
    }
  }

  const gudangLockRes = await tx.execute<{
    id: number;
    kode_gudang: string;
    nama_gudang: string;
    is_archived: boolean;
  }>(sql`
    SELECT id, kode_gudang, nama_gudang, is_archived
    FROM gudang
    WHERE id = ${opname.gudang_id}
    FOR UPDATE
  `);
  const lockedGudang = gudangLockRes.rows[0];
  if (!lockedGudang) {
    throw new StokOpnameError("Gudang tidak ditemukan.", 404);
  }
  if (lockedGudang.is_archived) {
    throw new StokOpnameError(
      `Gudang [${lockedGudang.kode_gudang}] sudah diarsipkan dan tidak dapat difinalisasi.`,
      409
    );
  }

  for (const bId of countedBarangIds) {
    await tx
      .insert(stokGudang)
      .values({
        gudangId: opname.gudang_id,
        barangId: bId,
        sisaStok: "0.00",
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  const stokLockRes = await tx.execute<{
    barang_id: number;
    sisa_stok: string;
  }>(sql`
    SELECT barang_id, sisa_stok
    FROM stok_gudang
    WHERE gudang_id = ${opname.gudang_id}
      AND barang_id IN (${sql.join(
        countedBarangIds.map((bId) => sql`${bId}`),
        sql`, `
      )})
    ORDER BY gudang_id ASC, barang_id ASC
    FOR UPDATE
  `);
  const currentStokByBarangId = new Map(
    stokLockRes.rows.map((r) => [r.barang_id, String(r.sisa_stok)])
  );

  // 4. Conflict detection: check if any newer mutasi_stok occurred for counted barang in this gudang
  const latestMutasiRes = await tx.execute<{
    barang_id: number;
    max_id: number;
  }>(sql`
    SELECT barang_id, MAX(id)::int AS max_id
    FROM mutasi_stok
    WHERE gudang_id = ${opname.gudang_id}
      AND barang_id IN (${sql.join(
        countedBarangIds.map((bId) => sql`${bId}`),
        sql`, `
      )})
    GROUP BY barang_id
  `);
  const latestMutasiByBarangId = new Map(
    latestMutasiRes.rows.map((r) => [r.barang_id, Number(r.max_id)])
  );

  const conflicts: StokOpnameConflictItem[] = [];
  for (const item of countedItems) {
    const latestMutasiId = latestMutasiByBarangId.get(item.barangId) ?? null;
    const latestSystemStok =
      currentStokByBarangId.get(item.barangId) ?? "0.00";

    const hasMutasiConflict =
      latestMutasiId !== (item.snapshotLastMutasiId ?? null);
    const hasBalanceConflict =
      parseDecimalToCents(latestSystemStok) !==
      parseDecimalToCents(String(item.systemStokSnapshot));

    if (hasMutasiConflict || hasBalanceConflict) {
      conflicts.push({
        itemId: item.id,
        barangId: item.barangId,
        kodeSku: item.kodeSku,
        namaBarang: item.namaBarang,
        satuanName: item.satuanName,
        snapshotSystemStok: String(item.systemStokSnapshot),
        latestSystemStok,
        snapshotLastMutasiId: item.snapshotLastMutasiId ?? null,
        latestMutasiId,
        countedStok: item.countedStok !== null ? String(item.countedStok) : null,
      });
    }
  }

  if (conflicts.length > 0) {
    throw new StokOpnameError(
      `Terdeteksi perubahan mutasi stok baru pada ${conflicts.length} barang sejak snapshot dibuat. Muat ulang snapshot dan konfirmasi ulang hitung fisik sebelum finalisasi.`,
      409,
      conflicts
    );
  }

  // 5. Conflict-free: persist variance on ALL counted lines, post OPNAME only for variance != 0
  const now = new Date();
  const nonZeroItems: Array<{
    itemId: number;
    barangId: number;
    lokasiId: number | null;
    varianceCents: number;
    unitCost: string | null;
    note: string;
  }> = [];

  for (const item of countedItems) {
    const countedCents = parseDecimalToCents(String(item.countedStok!));
    const snapshotCents = parseDecimalToCents(
      String(item.systemStokSnapshot)
    );
    const varianceCents = countedCents - snapshotCents;

    await tx
      .update(stokOpnameItems)
      .set({
        countedStok: formatCentsToDecimal(countedCents),
        variance: formatCentsToDecimal(varianceCents),
        mutasiStokId: null,
        updatedAt: now,
      })
      .where(eq(stokOpnameItems.id, item.id));

    if (varianceCents !== 0) {
      nonZeroItems.push({
        itemId: item.id,
        barangId: item.barangId,
        lokasiId: item.lokasiId,
        varianceCents,
        unitCost: item.unitCost !== null ? String(item.unitCost) : null,
        note:
          item.notes?.trim() ||
          opname.notes?.trim() ||
          `Stok Opname ${opname.document_number}`,
      });
    }
  }

  let postedMutationsCount = 0;
  if (nonZeroItems.length > 0) {
    const posted = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines: nonZeroItems.map((line) => ({
        gudangId: opname.gudang_id,
        barangId: line.barangId,
        lokasiId: line.lokasiId,
        type: "OPNAME" as const,
        quantityDeltaCents: line.varianceCents,
        unitCostMicro:
          line.varianceCents > 0 && line.unitCost !== null
            ? parseUnitCostToMicro(line.unitCost)
            : null,
        note: line.note,
        documentNumber: opname.document_number,
        documentType: "OPN",
        documentId: opname.id,
      })),
    });

    postedMutationsCount = posted.mutasi.length;
    for (let idx = 0; idx < nonZeroItems.length; idx++) {
      const line = nonZeroItems[idx]!;
      const mut = posted.mutasi[idx];
      if (mut) {
        await tx
          .update(stokOpnameItems)
          .set({ mutasiStokId: mut.id, updatedAt: now })
          .where(eq(stokOpnameItems.id, line.itemId));
      }
    }
  }

  await tx
    .update(stokOpname)
    .set({
      status: "SELESAI",
      difinalisasiOleh: actor.id,
      finalizedAt: now,
      rejectedReason: null,
      updatedAt: now,
    })
    .where(eq(stokOpname.id, id));

  await recordAuditLog(
    {
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "STOK_OPNAME",
      details: `Finalisasi Stok Opname ${opname.document_number} di ${lockedGudang.nama_gudang}: ${countedItems.length} barang dihitung, ${postedMutationsCount} baris mutasi OPNAME diposting.`,
    },
    tx
  );

  const detail = await getStokOpnameDetail(id, tx as unknown as DbOrTx);
  return {
    item: detail!,
    postedMutationsCount,
  };
}

export async function finalizeStokOpnameSession(
  id: number,
  actor: { id: number; username: string; canFinalizeDirect?: boolean },
  db: AppDatabase = getDb()
): Promise<{
  item: StokOpnameDetailView;
  postedMutationsCount: number;
}> {
  const approvalSettings = await getInventarisApprovalSettings(db);

  try {
    return await db.transaction(async (tx) => {
      if (!approvalSettings.requireOpnameApproval) {
        if (actor.canFinalizeDirect === false) {
          throw new StokOpnameError(
            "Anda memerlukan hak akses stok_opname:finalize untuk memfinalisasi langsung saat persetujuan Stok Opname nonaktif.",
            403
          );
        }
        return await executeFinalizeStokOpnameInTx(tx, id, actor);
      }

      const lockRes = await tx.execute<{
        id: number;
        document_number: string;
        gudang_id: number;
        status: string;
        notes: string | null;
        revision_count: number;
      }>(sql`
        SELECT id, document_number, gudang_id, status, notes, revision_count
        FROM stok_opname
        WHERE id = ${id}
        FOR UPDATE
      `);
      const opname = lockRes.rows[0];
      if (!opname) {
        throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
      }
      if (opname.status !== "DRAFT" && opname.status !== "DITOLAK") {
        throw new StokOpnameError(
          "Hanya sesi stok opname berstatus DRAFT atau DITOLAK yang dapat diajukan.",
          409
        );
      }

      const countedRes = await tx.execute<{ count: number }>(sql`
        SELECT COUNT(*)::int AS count
        FROM stok_opname_items
        WHERE stok_opname_id = ${id}
          AND counted_stok IS NOT NULL
      `);
      if (Number(countedRes.rows[0]?.count ?? 0) === 0) {
        throw new StokOpnameError(
          "Minimal satu barang harus memiliki jumlah hitung fisik sebelum diajukan.",
          400
        );
      }

      const isResubmission = opname.status === "DITOLAK";
      const now = new Date();
      await tx
        .update(stokOpname)
        .set({
          status: "MENUNGGU_PERSETUJUAN",
          submittedBy: actor.id,
          submittedAt: now,
          rejectedReason: null,
          revisionCount: isResubmission
            ? opname.revision_count + 1
            : opname.revision_count,
          updatedAt: now,
        })
        .where(eq(stokOpname.id, id));

      await createApprovalRequestInTx(tx, {
        documentType: "OPN",
        documentId: opname.id,
        documentNumber: opname.document_number,
        submittedBy: actor.id,
        gudangId: opname.gudang_id,
        note: opname.notes,
        isResubmission,
      });

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "OPNAME_SUBMIT",
          entityType: "OPN",
          entityId: opname.id,
          documentNumber: opname.document_number,
          details: `Mengajukan Stok Opname ${opname.document_number} untuk persetujuan.`,
        },
        tx
      );

      const detail = await getStokOpnameDetail(id, tx);
      return {
        item: detail!,
        postedMutationsCount: 0,
      };
    });
  } catch (err) {
    if (err instanceof MutasiStokError) {
      throw new StokOpnameError(err.message, err.status);
    }
    throw err;
  }
}

export async function withdrawStokOpnameSession(
  id: number,
  actor: { id: number; username: string; isSuperAdmin?: boolean },
  note?: string | null,
  db: AppDatabase = getDb()
): Promise<StokOpnameDetailView> {
  return db.transaction(async (tx) => {
    // Lock persetujuan_requests before document row to match persetujuan.ts lock order (ADR-0002)
    try {
      await withdrawActiveApprovalInTx(tx, {
        documentType: "OPN",
        documentId: id,
        actor,
        note,
      });
    } catch (err) {
      if (err instanceof PersetujuanError) {
        throw new StokOpnameError(err.message, err.status);
      }
      throw err;
    }

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM stok_opname
      WHERE id = ${id}
      FOR UPDATE
    `);
    const opname = lockRes.rows[0];
    if (!opname) {
      throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
    }
    if (opname.status !== "MENUNGGU_PERSETUJUAN") {
      throw new StokOpnameError(
        "Hanya sesi stok opname berstatus Menunggu Persetujuan yang dapat ditarik kembali.",
        409
      );
    }

    await tx
      .update(stokOpname)
      .set({
        status: "DRAFT",
        updatedAt: new Date(),
      })
      .where(eq(stokOpname.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "OPNAME_WITHDRAW",
        entityType: "OPN",
        entityId: opname.id,
        documentNumber: opname.document_number,
        details: `Penarikan pengajuan Stok Opname ${opname.document_number}.`,
      },
      tx
    );

    const detail = await getStokOpnameDetail(id, tx);
    return detail!;
  });
}

export async function cancelStokOpnameDraft(
  id: number,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<StokOpnameDetailView> {
  return db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status FROM stok_opname WHERE id = ${id} FOR UPDATE
    `);
    const opname = lockRes.rows[0];
    if (!opname) {
      throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
    }
    if (opname.status !== "DRAFT" && opname.status !== "DITOLAK") {
      throw new StokOpnameError(
        "Hanya sesi stok opname berstatus DRAFT atau DITOLAK yang dapat dibatalkan.",
        409
      );
    }

    const now = new Date();
    await tx
      .update(stokOpname)
      .set({
        status: "DIBATALKAN",
        dibatalkanOleh: actor.id,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(stokOpname.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "OPNAME_CANCEL",
        entityType: "OPN",
        entityId: opname.id,
        documentNumber: opname.document_number,
        details: `Pembatalan draf Stok Opname ${opname.document_number}.`,
      },
      tx
    );

    const detail = await getStokOpnameDetail(id, tx);
    return detail!;
  });
}

export async function voidStokOpnameSession(
  id: number,
  voidNote: string,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<{
  item: StokOpnameDetailView;
  voidMutationsCount: number;
}> {
  try {
    return await db.transaction(async (tx) => {
      const lockRes = await tx.execute<{
        id: number;
        document_number: string;
        status: string;
      }>(sql`
        SELECT id, document_number, status FROM stok_opname WHERE id = ${id} FOR UPDATE
      `);
      const opname = lockRes.rows[0];
      if (!opname) {
        throw new StokOpnameError("Sesi stok opname tidak ditemukan.", 404);
      }
      if (opname.status !== "SELESAI") {
        throw new StokOpnameError(
          "Hanya sesi stok opname berstatus SELESAI yang dapat di-VOID.",
          409
        );
      }

      // Check whether any OPNAME mutasi_stok rows exist for this document
      const postedCountRes = await tx.execute<{ count: number }>(sql`
        SELECT COUNT(*)::int AS count
        FROM mutasi_stok
        WHERE document_type = 'OPN'
          AND document_id = ${id}
          AND type <> 'VOID'
      `);
      const postedCount = Number(postedCountRes.rows[0]?.count ?? 0);

      let voidMutationsCount = 0;
      if (postedCount > 0) {
        const voidResult = await voidDocumentMutationsInTx(tx, {
          documentType: "OPN",
          documentId: id,
          note: voidNote,
          userId: actor.id,
          username: actor.username,
          auditAction: "MUTASI_VOID",
          auditDetails: `VOID Stok Opname ${opname.document_number} (${postedCount} baris mutasi OPNAME dibalik). Catatan: ${voidNote}`,
        });
        voidMutationsCount = voidResult.voidMutasi.length;
      } else {
        await recordAuditLog(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            action: "MUTASI_VOID",
            details: `VOID Stok Opname ${opname.document_number} (tanpa baris mutasi OPNAME karena seluruh selisih 0). Catatan: ${voidNote}`,
          },
          tx
        );
      }

      const now = new Date();
      await tx
        .update(stokOpname)
        .set({
          status: "VOID",
          voidNote,
          divoidOleh: actor.id,
          voidedAt: now,
          updatedAt: now,
        })
        .where(eq(stokOpname.id, id));

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "OPNAME_VOID",
          entityType: "OPN",
          entityId: opname.id,
          documentNumber: opname.document_number,
          details: `VOID Stok Opname ${opname.document_number}. Catatan: ${voidNote}`,
        },
        tx
      );

      const detail = await getStokOpnameDetail(id, tx);
      return {
        item: detail!,
        voidMutationsCount,
      };
    });
  } catch (err) {
    if (err instanceof MutasiStokError) {
      throw new StokOpnameError(err.message, err.status);
    }
    throw err;
  }
}
