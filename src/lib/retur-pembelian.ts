import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  barang,
  barangMasuk,
  barangMasukItems,
  gudang,
  lokasiGudang,
  mutasiStok,
  pemasok,
  pesananPembelian,
  pesananPembelianItems,
  returPembelian,
  returPembelianItems,
  satuan,
  stokGudang,
  users,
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
  RETUR_PEMBELIAN_SOURCE_TYPES,
  RETUR_PEMBELIAN_STATUSES,
  type ReturPembelianDetail,
  type ReturPembelianLineDetail,
  type ReturPembelianListItem,
  type ReturPembelianSourceType,
  type ReturPembelianStatus,
} from "@/lib/retur-pembelian-constants";
import { escapeIlike } from "@/lib/sql-utils";
import {
  formatCentsBigIntToDecimal,
  parseDecimalToCentsBigInt,
} from "@/lib/valuasi-stok-constants";

const MAX_NUMERIC_12_2_CENTS = 999999999999;

export class ReturPembelianError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ReturPembelianError";
    this.status = status;
  }
}

export const returPembelianLineSchema = z.object({
  barangId: z
    .number({ required_error: "Barang wajib dipilih." })
    .int("ID barang tidak valid.")
    .positive("ID barang tidak valid."),
  lokasiId: z
    .union([
      z
        .number()
        .int("ID lokasi gudang tidak valid.")
        .positive("ID lokasi gudang tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  barangMasukItemId: z
    .union([
      z
        .number()
        .int("ID baris Barang Masuk tidak valid.")
        .positive("ID baris Barang Masuk tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  pesananPembelianItemId: z
    .union([
      z
        .number()
        .int("ID baris Pesanan Pembelian tidak valid.")
        .positive("ID baris Pesanan Pembelian tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  quantity: z
    .union([z.string(), z.number()])
    .transform((val) => (typeof val === "number" ? String(val) : val.trim()))
    .refine((val) => val !== "" && /^\d+(\.\d{1,2})?$/.test(val), {
      message:
        "Jumlah retur harus berupa angka desimal positif (maksimal 2 angka di belakang koma).",
    })
    .refine((val) => parseDecimalToCents(val) > 0, {
      message: "Jumlah retur harus lebih dari 0.",
    })
    .refine((val) => parseDecimalToCents(val) <= MAX_NUMERIC_12_2_CENTS, {
      message: "Jumlah retur melebihi batas maksimum.",
    })
    .transform((val) => formatCentsToDecimal(parseDecimalToCents(val))),
  notes: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan baris maksimal 500 karakter.",
    }),
});

const returnedAtSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => val === null || !Number.isNaN(new Date(val).getTime()), {
    message: "Tanggal retur tidak valid.",
  });

export const returPembelianBaseSchema = z.object({
  gudangId: z
    .number({ required_error: "Gudang asal wajib dipilih." })
    .int("ID gudang tidak valid.")
    .positive("ID gudang tidak valid."),
  pemasokId: z
    .number({ required_error: "Pemasok tujuan wajib dipilih." })
    .int("ID pemasok tidak valid.")
    .positive("ID pemasok tidak valid."),
  sourceType: z
    .enum(RETUR_PEMBELIAN_SOURCE_TYPES, {
      errorMap: () => ({ message: "Jenis referensi retur tidak valid." }),
    })
    .optional()
    .default("LANGSUNG"),
  barangMasukId: z
    .union([
      z
        .number()
        .int("ID Barang Masuk tidak valid.")
        .positive("ID Barang Masuk tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  pesananPembelianId: z
    .union([
      z
        .number()
        .int("ID Pesanan Pembelian tidak valid.")
        .positive("ID Pesanan Pembelian tidak valid."),
      z.null(),
    ])
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  returnedAt: returnedAtSchema,
  reason: z
    .string({ required_error: "Alasan retur wajib diisi." })
    .trim()
    .min(1, "Alasan retur wajib diisi.")
    .max(200, "Alasan retur maksimal 200 karakter."),
  notes: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan dokumen maksimal 500 karakter.",
    }),
  items: z
    .array(returPembelianLineSchema)
    .min(1, "Minimal satu baris barang wajib diisi.")
    .max(200, "Maksimal 200 baris barang per dokumen."),
});

export const returPembelianCreateSchema = returPembelianBaseSchema.extend({
  postImmediately: z.boolean().optional().default(false),
});

export const returPembelianUpdateSchema = returPembelianBaseSchema;

export const returPembelianCancelSchema = z.object({
  note: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Catatan pembatalan maksimal 500 karakter.",
    }),
});

export const returPembelianVoidSchema = z.object({
  note: z
    .string({ required_error: "Alasan VOID wajib diisi." })
    .trim()
    .min(1, "Alasan VOID wajib diisi.")
    .max(500, "Alasan VOID maksimal 500 karakter."),
});

export type ReturPembelianCreateInput = z.infer<
  typeof returPembelianCreateSchema
>;
export type ReturPembelianUpdateInput = z.infer<
  typeof returPembelianUpdateSchema
>;

export interface ListReturPembelianFilters {
  q?: string;
  status?: string;
  sourceType?: string;
  gudangId?: number;
  pemasokId?: number;
  barangMasukId?: number;
  pesananPembelianId?: number;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface ListReturPembelianResult {
  items: ReturPembelianListItem[];
  total: number;
  page: number;
  pageSize: number;
}

interface NormalizedLine {
  barangId: number;
  lokasiId: number | null;
  barangMasukItemId: number | null;
  pesananPembelianItemId: number | null;
  quantity: string;
  notes: string | null;
}

interface ValidatedHeaderAndLines {
  sourceType: ReturPembelianSourceType;
  barangMasukId: number | null;
  pesananPembelianId: number | null;
  items: NormalizedLine[];
}

function parseDateBound(raw: string, bound: "start" | "end"): Date | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = bound === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
    const parsed = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Validates active Gudang, Pemasok, Barang, Lokasi, and reference links (INB / PO)
 * plus non-locking return-quota checks for create/update.
 * Posting re-runs all reference checks under `FOR UPDATE` row locks.
 */
async function validateReturPayloadInTx(
  tx: LedgerTx,
  input: ReturPembelianUpdateInput
): Promise<ValidatedHeaderAndLines> {
  // 1. Active Gudang
  const [gRow] = await tx
    .select({
      id: gudang.id,
      kodeGudang: gudang.kodeGudang,
      isArchived: gudang.isArchived,
    })
    .from(gudang)
    .where(eq(gudang.id, input.gudangId))
    .limit(1);
  if (!gRow) {
    throw new ReturPembelianError("Gudang tidak ditemukan.", 404);
  }
  if (gRow.isArchived) {
    throw new ReturPembelianError(
      `Gudang [${gRow.kodeGudang}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  // 2. Active Pemasok
  const [pRow] = await tx
    .select({
      id: pemasok.id,
      kodePemasok: pemasok.kodePemasok,
      isArchived: pemasok.isArchived,
    })
    .from(pemasok)
    .where(eq(pemasok.id, input.pemasokId))
    .limit(1);
  if (!pRow) {
    throw new ReturPembelianError("Pemasok tidak ditemukan.", 404);
  }
  if (pRow.isArchived) {
    throw new ReturPembelianError(
      `Pemasok [${pRow.kodePemasok}] sudah diarsipkan dan tidak dapat digunakan.`,
      409
    );
  }

  // 3. Active Barang
  const uniqueBarangIds = Array.from(
    new Set(input.items.map((l) => l.barangId))
  );
  const barangRows = await tx
    .select({
      id: barang.id,
      kodeSku: barang.kodeSku,
      isArchived: barang.isArchived,
    })
    .from(barang)
    .where(inArray(barang.id, uniqueBarangIds));
  const barangById = new Map(barangRows.map((b) => [b.id, b]));
  for (const bId of uniqueBarangIds) {
    const b = barangById.get(bId);
    if (!b) {
      throw new ReturPembelianError("Barang tidak ditemukan.", 404);
    }
    if (b.isArchived) {
      throw new ReturPembelianError(
        `Barang [${b.kodeSku}] sudah diarsipkan dan tidak dapat diretur.`,
        409
      );
    }
  }

  // 4. Optional Lokasi Gudang belonging to gudangId
  const uniqueLokasiIds = Array.from(
    new Set(
      input.items
        .map((l) => l.lokasiId)
        .filter((id): id is number => id !== null)
    )
  );
  if (uniqueLokasiIds.length > 0) {
    const lokRows = await tx
      .select({ id: lokasiGudang.id, gudangId: lokasiGudang.gudangId })
      .from(lokasiGudang)
      .where(inArray(lokasiGudang.id, uniqueLokasiIds));
    const lokById = new Map(lokRows.map((l) => [l.id, l]));
    for (const lokId of uniqueLokasiIds) {
      const lok = lokById.get(lokId);
      if (!lok) {
        throw new ReturPembelianError("Lokasi gudang tidak ditemukan.", 404);
      }
      if (lok.gudangId !== input.gudangId) {
        throw new ReturPembelianError(
          "Lokasi gudang harus berada di Gudang asal yang dipilih.",
          400
        );
      }
    }
  }

  // 5. Source-type specific validation
  if (input.sourceType === "LANGSUNG") {
    if (input.barangMasukId !== null || input.pesananPembelianId !== null) {
      throw new ReturPembelianError(
        "Retur langsung tidak boleh menautkan dokumen Barang Masuk atau Pesanan Pembelian.",
        400
      );
    }
    return {
      sourceType: "LANGSUNG",
      barangMasukId: null,
      pesananPembelianId: null,
      items: input.items.map((l) => ({
        barangId: l.barangId,
        lokasiId: l.lokasiId,
        barangMasukItemId: null,
        pesananPembelianItemId: null,
        quantity: l.quantity,
        notes: l.notes,
      })),
    };
  }

  if (input.sourceType === "BARANG_MASUK") {
    if (!input.barangMasukId) {
      throw new ReturPembelianError(
        "Dokumen Barang Masuk referensi wajib dipilih.",
        400
      );
    }
    const [inbRow] = await tx
      .select({
        id: barangMasuk.id,
        documentNumber: barangMasuk.documentNumber,
        gudangId: barangMasuk.gudangId,
        pemasokId: barangMasuk.pemasokId,
        pesananPembelianId: barangMasuk.pesananPembelianId,
        status: barangMasuk.status,
      })
      .from(barangMasuk)
      .where(eq(barangMasuk.id, input.barangMasukId))
      .limit(1);
    if (!inbRow) {
      throw new ReturPembelianError(
        "Dokumen Barang Masuk referensi tidak ditemukan.",
        404
      );
    }
    if (inbRow.status !== "TERPOSTING") {
      throw new ReturPembelianError(
        `Retur hanya dapat merujuk dokumen Barang Masuk berstatus Terposting (saat ini: ${inbRow.status}).`,
        409
      );
    }
    if (inbRow.gudangId !== input.gudangId) {
      throw new ReturPembelianError(
        "Gudang asal retur harus sama dengan Gudang pada Barang Masuk referensi.",
        400
      );
    }
    if (inbRow.pemasokId !== null && inbRow.pemasokId !== input.pemasokId) {
      throw new ReturPembelianError(
        "Pemasok tujuan retur harus sama dengan Pemasok pada Barang Masuk referensi.",
        400
      );
    }

    const inbItems = await tx
      .select({
        id: barangMasukItems.id,
        barangId: barangMasukItems.barangId,
        pesananPembelianItemId: barangMasukItems.pesananPembelianItemId,
        quantity: barangMasukItems.quantity,
      })
      .from(barangMasukItems)
      .where(eq(barangMasukItems.barangMasukId, inbRow.id));
    const inbItemById = new Map(inbItems.map((i) => [i.id, i]));

    const normalizedLines: NormalizedLine[] = [];
    const requestedByInbItem = new Map<number, number>();
    for (const line of input.items) {
      if (!line.barangMasukItemId) {
        throw new ReturPembelianError(
          "Setiap baris retur referensi Barang Masuk wajib menyertakan ID baris Barang Masuk.",
          400
        );
      }
      const refItem = inbItemById.get(line.barangMasukItemId);
      if (!refItem) {
        throw new ReturPembelianError(
          "Baris Barang Masuk referensi tidak ditemukan pada dokumen tersebut.",
          400
        );
      }
      if (refItem.barangId !== line.barangId) {
        throw new ReturPembelianError(
          "Barang pada baris retur tidak sesuai dengan Barang Masuk referensi.",
          400
        );
      }
      const qtyCents = parseDecimalToCents(line.quantity);
      requestedByInbItem.set(
        refItem.id,
        (requestedByInbItem.get(refItem.id) ?? 0) + qtyCents
      );
      normalizedLines.push({
        barangId: line.barangId,
        lokasiId: line.lokasiId,
        barangMasukItemId: refItem.id,
        pesananPembelianItemId: refItem.pesananPembelianItemId,
        quantity: line.quantity,
        notes: line.notes,
      });
    }

    // Check remaining returnable quota on each referenced INB item
    const refInbItemIds = Array.from(requestedByInbItem.keys());
    const returnedRes = await tx.execute<{
      barang_masuk_item_id: number;
      total_returned: string;
    }>(sql`
      SELECT rpi.barang_masuk_item_id, COALESCE(SUM(rpi.quantity), 0)::numeric(12, 2)::text AS total_returned
      FROM retur_pembelian_items rpi
      INNER JOIN retur_pembelian rp ON rp.id = rpi.retur_pembelian_id
      WHERE rpi.barang_masuk_item_id IN (${sql.join(
        refInbItemIds.map((id) => sql`${id}`),
        sql`, `
      )})
        AND rp.status = 'TERPOSTING'
      GROUP BY rpi.barang_masuk_item_id
    `);
    const alreadyReturnedByInbItem = new Map(
      returnedRes.rows.map((r) => [
        r.barang_masuk_item_id,
        parseDecimalToCents(String(r.total_returned)),
      ])
    );

    for (const [inbItemId, reqCents] of requestedByInbItem.entries()) {
      const refItem = inbItemById.get(inbItemId)!;
      const receivedCents = parseDecimalToCents(String(refItem.quantity));
      const alreadyCents = alreadyReturnedByInbItem.get(inbItemId) ?? 0;
      const remainingCents = receivedCents - alreadyCents;
      if (reqCents > remainingCents) {
        const b = barangById.get(refItem.barangId);
        throw new ReturPembelianError(
          `Jumlah retur untuk ${b ? `[${b.kodeSku}]` : `barang #${refItem.barangId}`} (${formatCentsToDecimal(reqCents)}) melebihi sisa yang dapat diretur (${formatCentsToDecimal(Math.max(0, remainingCents))}).`,
          409
        );
      }
    }

    return {
      sourceType: "BARANG_MASUK",
      barangMasukId: inbRow.id,
      pesananPembelianId: inbRow.pesananPembelianId,
      items: normalizedLines,
    };
  }

  // sourceType === "PESANAN_PEMBELIAN"
  if (!input.pesananPembelianId) {
    throw new ReturPembelianError(
      "Dokumen Pesanan Pembelian referensi wajib dipilih.",
      400
    );
  }
  const [poRow] = await tx
    .select({
      id: pesananPembelian.id,
      documentNumber: pesananPembelian.documentNumber,
      gudangId: pesananPembelian.gudangId,
      pemasokId: pesananPembelian.pemasokId,
      status: pesananPembelian.status,
    })
    .from(pesananPembelian)
    .where(eq(pesananPembelian.id, input.pesananPembelianId))
    .limit(1);
  if (!poRow) {
    throw new ReturPembelianError(
      "Dokumen Pesanan Pembelian referensi tidak ditemukan.",
      404
    );
  }
  if (poRow.status !== "DITERIMA_SEBAGIAN" && poRow.status !== "SELESAI") {
    throw new ReturPembelianError(
      `Retur hanya dapat merujuk Pesanan Pembelian yang sudah memiliki penerimaan (Diterima Sebagian / Selesai).`,
      409
    );
  }
  if (poRow.gudangId !== input.gudangId) {
    throw new ReturPembelianError(
      "Gudang asal retur harus sama dengan Gudang pada Pesanan Pembelian referensi.",
      400
    );
  }
  if (poRow.pemasokId !== input.pemasokId) {
    throw new ReturPembelianError(
      "Pemasok tujuan retur harus sama dengan Pemasok pada Pesanan Pembelian referensi.",
      400
    );
  }

  const poItems = await tx
    .select({
      id: pesananPembelianItems.id,
      barangId: pesananPembelianItems.barangId,
      quantityReceived: pesananPembelianItems.quantityReceived,
      quantityReturned: pesananPembelianItems.quantityReturned,
    })
    .from(pesananPembelianItems)
    .where(eq(pesananPembelianItems.pesananPembelianId, poRow.id));
  const poItemById = new Map(poItems.map((i) => [i.id, i]));

  const normalizedLines: NormalizedLine[] = [];
  const requestedByPoItem = new Map<number, number>();
  for (const line of input.items) {
    if (!line.pesananPembelianItemId) {
      throw new ReturPembelianError(
        "Setiap baris retur referensi Pesanan Pembelian wajib menyertakan ID baris Pesanan Pembelian.",
        400
      );
    }
    const refItem = poItemById.get(line.pesananPembelianItemId);
    if (!refItem) {
      throw new ReturPembelianError(
        "Baris Pesanan Pembelian referensi tidak ditemukan pada dokumen tersebut.",
        400
      );
    }
    if (refItem.barangId !== line.barangId) {
      throw new ReturPembelianError(
        "Barang pada baris retur tidak sesuai dengan Pesanan Pembelian referensi.",
        400
      );
    }
    const qtyCents = parseDecimalToCents(line.quantity);
    requestedByPoItem.set(
      refItem.id,
      (requestedByPoItem.get(refItem.id) ?? 0) + qtyCents
    );
    normalizedLines.push({
      barangId: line.barangId,
      lokasiId: line.lokasiId,
      barangMasukItemId: null,
      pesananPembelianItemId: refItem.id,
      quantity: line.quantity,
      notes: line.notes,
    });
  }

  for (const [poItemId, reqCents] of requestedByPoItem.entries()) {
    const refItem = poItemById.get(poItemId)!;
    const receivedCents = parseDecimalToCents(String(refItem.quantityReceived));
    const returnedCents = parseDecimalToCents(String(refItem.quantityReturned));
    const remainingCents = receivedCents - returnedCents;
    if (reqCents > remainingCents) {
      const b = barangById.get(refItem.barangId);
      throw new ReturPembelianError(
        `Jumlah retur untuk ${b ? `[${b.kodeSku}]` : `barang #${refItem.barangId}`} (${formatCentsToDecimal(reqCents)}) melebihi sisa yang dapat diretur (${formatCentsToDecimal(Math.max(0, remainingCents))}).`,
        409
      );
    }
  }

  return {
    sourceType: "PESANAN_PEMBELIAN",
    barangMasukId: null,
    pesananPembelianId: poRow.id,
    items: normalizedLines,
  };
}

/**
 * Core posting logic inside an open transaction.
 * Locks header, reference INB / PO rows (`FOR UPDATE`), posts `RETUR_PEMBELIAN`
 * stock mutations at current Gudang MWA cost (which locks `barang`, `gudang`,
 * `stok_gudang` in deterministic ascending order and guards against negative stock),
 * snapshots unit & total cost on each line, and increments `pesanan_pembelian_items.quantity_returned`
 * WITHOUT changing `quantity_received` or PO status.
 */
async function postReturPembelianInTx(
  tx: LedgerTx,
  id: number,
  actor: { id: number; username: string }
): Promise<void> {
  // 1. Lock retur_pembelian header
  const docRes = await tx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    pemasok_id: number;
    source_type: string;
    barang_masuk_id: number | null;
    pesanan_pembelian_id: number | null;
    reason: string;
    status: string;
  }>(sql`
    SELECT id, document_number, gudang_id, pemasok_id, source_type, barang_masuk_id, pesanan_pembelian_id, reason, status
    FROM retur_pembelian
    WHERE id = ${id}
    FOR UPDATE
  `);
  const doc = docRes.rows[0];
  if (!doc) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak ditemukan.",
      404
    );
  }
  if (doc.status !== "DRAFT") {
    throw new ReturPembelianError(
      `Dokumen Retur Pembelian berstatus ${doc.status} tidak dapat diposting.`,
      409
    );
  }

  // Verify active Pemasok
  const [pRow] = await tx
    .select({
      id: pemasok.id,
      kodePemasok: pemasok.kodePemasok,
      isArchived: pemasok.isArchived,
    })
    .from(pemasok)
    .where(eq(pemasok.id, doc.pemasok_id))
    .limit(1);
  if (!pRow || pRow.isArchived) {
    throw new ReturPembelianError(
      "Pemasok tidak ditemukan atau sudah diarsipkan.",
      409
    );
  }

  const lines = await tx
    .select({
      id: returPembelianItems.id,
      barangId: returPembelianItems.barangId,
      lokasiId: returPembelianItems.lokasiId,
      barangMasukItemId: returPembelianItems.barangMasukItemId,
      pesananPembelianItemId: returPembelianItems.pesananPembelianItemId,
      quantity: returPembelianItems.quantity,
      notes: returPembelianItems.notes,
    })
    .from(returPembelianItems)
    .where(eq(returPembelianItems.returPembelianId, doc.id))
    .orderBy(asc(returPembelianItems.id));

  if (lines.length === 0) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak memiliki baris barang.",
      400
    );
  }

  // 2. Lock and validate reference INB rows (if source_type === 'BARANG_MASUK')
  if (doc.source_type === "BARANG_MASUK") {
    if (!doc.barang_masuk_id) {
      throw new ReturPembelianError(
        "Referensi Barang Masuk tidak ditemukan pada dokumen retur.",
        409
      );
    }
    const inbLockRes = await tx.execute<{
      id: number;
      status: string;
      gudang_id: number;
    }>(sql`
      SELECT id, status, gudang_id
      FROM barang_masuk
      WHERE id = ${doc.barang_masuk_id}
      FOR UPDATE
    `);
    const inbDoc = inbLockRes.rows[0];
    if (!inbDoc || inbDoc.status !== "TERPOSTING") {
      throw new ReturPembelianError(
        "Dokumen Barang Masuk referensi tidak lagi berstatus Terposting.",
        409
      );
    }

    const refInbItemIds = Array.from(
      new Set(
        lines
          .map((l) => l.barangMasukItemId)
          .filter((v): v is number => v !== null)
      )
    ).sort((a, b) => a - b);

    if (refInbItemIds.length === 0) {
      throw new ReturPembelianError(
        "Baris retur referensi Barang Masuk tidak valid.",
        400
      );
    }

    const lockedInbItemsRes = await tx.execute<{
      id: number;
      barang_id: number;
      quantity: string;
    }>(sql`
      SELECT id, barang_id, quantity
      FROM barang_masuk_items
      WHERE id IN (${sql.join(
        refInbItemIds.map((itemId) => sql`${itemId}`),
        sql`, `
      )})
      ORDER BY id ASC
      FOR UPDATE
    `);
    const lockedInbItemById = new Map(
      lockedInbItemsRes.rows.map((r) => [r.id, r])
    );

    const returnedRes = await tx.execute<{
      barang_masuk_item_id: number;
      total_returned: string;
    }>(sql`
      SELECT rpi.barang_masuk_item_id, COALESCE(SUM(rpi.quantity), 0)::numeric(12, 2)::text AS total_returned
      FROM retur_pembelian_items rpi
      INNER JOIN retur_pembelian rp ON rp.id = rpi.retur_pembelian_id
      WHERE rpi.barang_masuk_item_id IN (${sql.join(
        refInbItemIds.map((itemId) => sql`${itemId}`),
        sql`, `
      )})
        AND rp.status = 'TERPOSTING'
      GROUP BY rpi.barang_masuk_item_id
    `);
    const alreadyReturnedByInb = new Map(
      returnedRes.rows.map((r) => [
        r.barang_masuk_item_id,
        parseDecimalToCents(String(r.total_returned)),
      ])
    );

    const sumByInb = new Map<number, number>();
    for (const l of lines) {
      if (!l.barangMasukItemId) {
        throw new ReturPembelianError(
          "Baris retur wajib terhubung ke baris Barang Masuk referensi.",
          400
        );
      }
      sumByInb.set(
        l.barangMasukItemId,
        (sumByInb.get(l.barangMasukItemId) ?? 0) +
          parseDecimalToCents(String(l.quantity))
      );
    }

    for (const [inbItemId, reqCents] of sumByInb.entries()) {
      const refItem = lockedInbItemById.get(inbItemId);
      if (!refItem) {
        throw new ReturPembelianError(
          "Baris Barang Masuk referensi tidak ditemukan.",
          404
        );
      }
      const receivedCents = parseDecimalToCents(String(refItem.quantity));
      const alreadyCents = alreadyReturnedByInb.get(inbItemId) ?? 0;
      const remainingCents = receivedCents - alreadyCents;
      if (reqCents > remainingCents) {
        throw new ReturPembelianError(
          `Jumlah retur (${formatCentsToDecimal(reqCents)}) melebihi sisa jumlah penerimaan yang dapat diretur (${formatCentsToDecimal(Math.max(0, remainingCents))}).`,
          409
        );
      }
    }
  }

  // 3. Lock and validate linked PO rows (for PESANAN_PEMBELIAN or PO-linked BARANG_MASUK)
  const linkedPoItemIds = Array.from(
    new Set(
      lines
        .map((l) => l.pesananPembelianItemId)
        .filter((v): v is number => v !== null)
    )
  ).sort((a, b) => a - b);

  const poDeltaByItemId = new Map<number, number>();
  const lockedPoItemById = new Map<
    number,
    {
      id: number;
      quantity_received: string;
      quantity_returned: string;
    }
  >();

  if (doc.source_type === "PESANAN_PEMBELIAN" || linkedPoItemIds.length > 0) {
    if (doc.pesanan_pembelian_id) {
      const poLockRes = await tx.execute<{ id: number; status: string }>(sql`
        SELECT id, status
        FROM pesanan_pembelian
        WHERE id = ${doc.pesanan_pembelian_id}
        FOR UPDATE
      `);
      const poDoc = poLockRes.rows[0];
      if (!poDoc) {
        throw new ReturPembelianError(
          "Dokumen Pesanan Pembelian referensi tidak ditemukan.",
          404
        );
      }
      if (
        doc.source_type === "PESANAN_PEMBELIAN" &&
        poDoc.status !== "DITERIMA_SEBAGIAN" &&
        poDoc.status !== "SELESAI"
      ) {
        throw new ReturPembelianError(
          "Pesanan Pembelian referensi tidak memiliki penerimaan yang dapat diretur.",
          409
        );
      }
    }

    if (linkedPoItemIds.length > 0) {
      const poItemsLockRes = await tx.execute<{
        id: number;
        quantity_received: string;
        quantity_returned: string;
      }>(sql`
        SELECT id, quantity_received, quantity_returned
        FROM pesanan_pembelian_items
        WHERE id IN (${sql.join(
          linkedPoItemIds.map((itemId) => sql`${itemId}`),
          sql`, `
        )})
        ORDER BY id ASC
        FOR UPDATE
      `);
      for (const row of poItemsLockRes.rows) {
        lockedPoItemById.set(row.id, row);
      }

      for (const l of lines) {
        if (l.pesananPembelianItemId !== null) {
          poDeltaByItemId.set(
            l.pesananPembelianItemId,
            (poDeltaByItemId.get(l.pesananPembelianItemId) ?? 0) +
              parseDecimalToCents(String(l.quantity))
          );
        }
      }

      for (const [poItemId, reqCents] of poDeltaByItemId.entries()) {
        const poItem = lockedPoItemById.get(poItemId);
        if (!poItem) {
          throw new ReturPembelianError(
            "Baris Pesanan Pembelian referensi tidak ditemukan.",
            404
          );
        }
        const receivedCents = parseDecimalToCents(
          String(poItem.quantity_received)
        );
        const returnedCents = parseDecimalToCents(
          String(poItem.quantity_returned)
        );
        const remainingCents = receivedCents - returnedCents;
        if (reqCents > remainingCents) {
          throw new ReturPembelianError(
            `Jumlah retur (${formatCentsToDecimal(reqCents)}) melebihi sisa kuota retur Pesanan Pembelian (${formatCentsToDecimal(Math.max(0, remainingCents))}).`,
            409
          );
        }
      }
    }
  }

  // 4. Post RETUR_PEMBELIAN ledger deductions at current Gudang MWA unit cost
  let ledgerResult;
  try {
    ledgerResult = await postWarehouseMutationsInTx(tx, {
      userId: actor.id,
      lines: lines.map((l) => ({
        gudangId: doc.gudang_id,
        barangId: l.barangId,
        lokasiId: l.lokasiId,
        type: "RETUR_PEMBELIAN" as const,
        quantityDeltaCents: -parseDecimalToCents(String(l.quantity)),
        note: l.notes
          ? `Retur Pembelian ${doc.document_number} (${doc.reason}) — ${l.notes}`
          : `Retur Pembelian ${doc.document_number} (${doc.reason})`,
        documentNumber: doc.document_number,
        documentType: "RET",
        documentId: doc.id,
      })),
    });
  } catch (err) {
    if (err instanceof MutasiStokError) {
      throw new ReturPembelianError(err.message, err.status);
    }
    throw err;
  }

  // 5. Store mutasi_id and MWA cost snapshots on each retur_pembelian_items row
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const mut = ledgerResult.mutasi[i]!;
    const totalDeltaCents = parseDecimalToCentsBigInt(
      String(mut.totalCostDelta ?? "0.00")
    );
    const absTotalCostCents =
      totalDeltaCents < 0n ? -totalDeltaCents : totalDeltaCents;

    await tx
      .update(returPembelianItems)
      .set({
        mutasiId: mut.id,
        unitCostSnapshot: mut.unitCost ?? "0.0000",
        totalCostSnapshot: formatCentsBigIntToDecimal(absTotalCostCents),
      })
      .where(eq(returPembelianItems.id, line.id));
  }

  // 6. Increment pesanan_pembelian_items.quantity_returned ONLY (never touch quantity_received or PO status!)
  for (const [poItemId, deltaCents] of poDeltaByItemId.entries()) {
    const poItem = lockedPoItemById.get(poItemId)!;
    const nextReturnedCents =
      parseDecimalToCents(String(poItem.quantity_returned)) + deltaCents;
    await tx
      .update(pesananPembelianItems)
      .set({
        quantityReturned: formatCentsToDecimal(nextReturnedCents),
      })
      .where(eq(pesananPembelianItems.id, poItemId));
  }

  // 7. Transition header to TERPOSTING
  const now = new Date();
  await tx
    .update(returPembelian)
    .set({
      status: "TERPOSTING",
      postedBy: actor.id,
      postedAt: now,
      updatedAt: now,
    })
    .where(eq(returPembelian.id, doc.id));

  await recordAuditLog(
    {
      actorUserId: actor.id,
      actorUsername: actor.username,
      action: "RETUR_PEMBELIAN_POST",
      details: `Memposting Retur Pembelian ${doc.document_number} (${lines.length} baris, alasan: ${doc.reason}).`,
    },
    tx
  );
}

export async function createReturPembelian(
  input: ReturPembelianCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<ReturPembelianDetail> {
  const createdId = await db.transaction(async (tx) => {
    const validated = await validateReturPayloadInTx(tx, input);
    const { documentNumber } = await generateDocumentNumber(tx, "RET");
    const now = new Date();
    const returnedAt = input.returnedAt ? new Date(input.returnedAt) : now;

    const [inserted] = await tx
      .insert(returPembelian)
      .values({
        documentNumber,
        gudangId: input.gudangId,
        pemasokId: input.pemasokId,
        sourceType: validated.sourceType,
        barangMasukId: validated.barangMasukId,
        pesananPembelianId: validated.pesananPembelianId,
        returnedAt,
        reason: input.reason,
        notes: input.notes,
        status: "DRAFT",
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: returPembelian.id });

    await tx.insert(returPembelianItems).values(
      validated.items.map((l) => ({
        returPembelianId: inserted!.id,
        barangId: l.barangId,
        lokasiId: l.lokasiId,
        barangMasukItemId: l.barangMasukItemId,
        pesananPembelianItemId: l.pesananPembelianItemId,
        quantity: l.quantity,
        notes: l.notes,
      }))
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "RETUR_PEMBELIAN_CREATE",
        details: `Membuat Retur Pembelian ${documentNumber} (${validated.sourceType}, ${validated.items.length} baris, alasan: ${input.reason}).`,
      },
      tx
    );

    if (input.postImmediately) {
      await postReturPembelianInTx(tx, inserted!.id, actor);
    }

    return inserted!.id;
  });

  const detail = await getReturPembelianById(createdId, db);
  if (!detail) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak ditemukan setelah dibuat.",
      500
    );
  }
  return detail;
}

export async function updateReturPembelianDraft(
  id: number,
  input: ReturPembelianUpdateInput,
  db: AppDatabase = getDb()
): Promise<ReturPembelianDetail> {
  await db.transaction(async (tx) => {
    const docRes = await tx.execute<{ id: number; status: string }>(sql`
      SELECT id, status
      FROM retur_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);
    const doc = docRes.rows[0];
    if (!doc) {
      throw new ReturPembelianError(
        "Dokumen Retur Pembelian tidak ditemukan.",
        404
      );
    }
    if (doc.status !== "DRAFT") {
      throw new ReturPembelianError(
        `Hanya dokumen berstatus Draft yang dapat diubah (saat ini: ${doc.status}).`,
        409
      );
    }

    const validated = await validateReturPayloadInTx(tx, input);
    const now = new Date();

    await tx
      .update(returPembelian)
      .set({
        gudangId: input.gudangId,
        pemasokId: input.pemasokId,
        sourceType: validated.sourceType,
        barangMasukId: validated.barangMasukId,
        pesananPembelianId: validated.pesananPembelianId,
        returnedAt: input.returnedAt ? new Date(input.returnedAt) : undefined,
        reason: input.reason,
        notes: input.notes,
        updatedAt: now,
      })
      .where(eq(returPembelian.id, id));

    await tx.execute(
      sql`DELETE FROM retur_pembelian_items WHERE retur_pembelian_id = ${id}`
    );

    await tx.insert(returPembelianItems).values(
      validated.items.map((l) => ({
        returPembelianId: id,
        barangId: l.barangId,
        lokasiId: l.lokasiId,
        barangMasukItemId: l.barangMasukItemId,
        pesananPembelianItemId: l.pesananPembelianItemId,
        quantity: l.quantity,
        notes: l.notes,
      }))
    );
  });

  const detail = await getReturPembelianById(id, db);
  if (!detail) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak ditemukan.",
      404
    );
  }
  return detail;
}

export async function postReturPembelian(
  id: number,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<ReturPembelianDetail> {
  await db.transaction(async (tx) => {
    await postReturPembelianInTx(tx, id, actor);
  });
  const detail = await getReturPembelianById(id, db);
  if (!detail) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak ditemukan.",
      404
    );
  }
  return detail;
}

export async function cancelReturPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<ReturPembelianDetail> {
  await db.transaction(async (tx) => {
    const docRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
    }>(sql`
      SELECT id, document_number, status
      FROM retur_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);
    const doc = docRes.rows[0];
    if (!doc) {
      throw new ReturPembelianError(
        "Dokumen Retur Pembelian tidak ditemukan.",
        404
      );
    }
    if (doc.status !== "DRAFT") {
      throw new ReturPembelianError(
        `Hanya dokumen berstatus Draft yang dapat dibatalkan (saat ini: ${doc.status}).`,
        409
      );
    }

    const now = new Date();
    await tx
      .update(returPembelian)
      .set({
        status: "DIBATALKAN",
        cancelledBy: actor.id,
        cancelledAt: now,
        cancelNote: note,
        updatedAt: now,
      })
      .where(eq(returPembelian.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "RETUR_PEMBELIAN_CANCEL",
        details: `Membatalkan draft Retur Pembelian ${doc.document_number}.${note ? ` Catatan: ${note}` : ""}`,
      },
      tx
    );
  });

  const detail = await getReturPembelianById(id, db);
  if (!detail) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak ditemukan.",
      404
    );
  }
  return detail;
}

export async function voidReturPembelian(
  id: number,
  note: string,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<ReturPembelianDetail> {
  const trimmedNote = note.trim();
  if (!trimmedNote) {
    throw new ReturPembelianError("Alasan VOID wajib diisi.", 400);
  }

  await db.transaction(async (tx) => {
    const docRes = await tx.execute<{
      id: number;
      document_number: string;
      status: string;
      pesanan_pembelian_id: number | null;
    }>(sql`
      SELECT id, document_number, status, pesanan_pembelian_id
      FROM retur_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);
    const doc = docRes.rows[0];
    if (!doc) {
      throw new ReturPembelianError(
        "Dokumen Retur Pembelian tidak ditemukan.",
        404
      );
    }
    if (doc.status !== "TERPOSTING") {
      throw new ReturPembelianError(
        `Hanya dokumen berstatus Terposting yang dapat di-VOID (saat ini: ${doc.status}).`,
        409
      );
    }

    const lines = await tx
      .select({
        id: returPembelianItems.id,
        pesananPembelianItemId: returPembelianItems.pesananPembelianItemId,
        quantity: returPembelianItems.quantity,
      })
      .from(returPembelianItems)
      .where(eq(returPembelianItems.returPembelianId, doc.id))
      .orderBy(asc(returPembelianItems.id));

    // Lock linked PO items if any
    const poDeltaByItemId = new Map<number, number>();
    for (const l of lines) {
      if (l.pesananPembelianItemId !== null) {
        poDeltaByItemId.set(
          l.pesananPembelianItemId,
          (poDeltaByItemId.get(l.pesananPembelianItemId) ?? 0) +
            parseDecimalToCents(String(l.quantity))
        );
      }
    }

    const linkedPoItemIds = Array.from(poDeltaByItemId.keys()).sort(
      (a, b) => a - b
    );
    const lockedPoItemById = new Map<
      number,
      { id: number; quantity_returned: string }
    >();

    if (linkedPoItemIds.length > 0) {
      if (doc.pesanan_pembelian_id) {
        await tx.execute(sql`
          SELECT id FROM pesanan_pembelian WHERE id = ${doc.pesanan_pembelian_id} FOR UPDATE
        `);
      }
      const poItemsLockRes = await tx.execute<{
        id: number;
        quantity_returned: string;
      }>(sql`
        SELECT id, quantity_returned
        FROM pesanan_pembelian_items
        WHERE id IN (${sql.join(
          linkedPoItemIds.map((itemId) => sql`${itemId}`),
          sql`, `
        )})
        ORDER BY id ASC
        FOR UPDATE
      `);
      for (const row of poItemsLockRes.rows) {
        lockedPoItemById.set(row.id, row);
      }
    }

    // Reverse ledger entries atomically (restores stok_gudang & MWA valuation prospectively)
    try {
      await voidDocumentMutationsInTx(tx, {
        documentType: "RET",
        documentId: doc.id,
        note: trimmedNote,
        userId: actor.id,
        username: actor.username,
        auditAction: "RETUR_PEMBELIAN_VOID",
        auditDetails: `VOID Retur Pembelian ${doc.document_number}. Alasan: ${trimmedNote}`,
      });
    } catch (err) {
      if (err instanceof MutasiStokError) {
        throw new ReturPembelianError(err.message, err.status);
      }
      throw err;
    }

    // Decrement pesanan_pembelian_items.quantity_returned ONLY
    for (const [poItemId, deltaCents] of poDeltaByItemId.entries()) {
      const poItem = lockedPoItemById.get(poItemId);
      if (!poItem) continue;
      const currentReturnedCents = parseDecimalToCents(
        String(poItem.quantity_returned)
      );
      const nextReturnedCents = Math.max(0, currentReturnedCents - deltaCents);
      await tx
        .update(pesananPembelianItems)
        .set({
          quantityReturned: formatCentsToDecimal(nextReturnedCents),
        })
        .where(eq(pesananPembelianItems.id, poItemId));
    }

    const now = new Date();
    await tx
      .update(returPembelian)
      .set({
        status: "DI_VOID",
        voidedBy: actor.id,
        voidedAt: now,
        voidNote: trimmedNote,
        updatedAt: now,
      })
      .where(eq(returPembelian.id, doc.id));
  });

  const detail = await getReturPembelianById(id, db);
  if (!detail) {
    throw new ReturPembelianError(
      "Dokumen Retur Pembelian tidak ditemukan.",
      404
    );
  }
  return detail;
}

export async function getReturPembelianById(
  id: number,
  db: AppDatabase = getDb()
): Promise<ReturPembelianDetail | null> {
  const [header] = await db
    .select({
      id: returPembelian.id,
      documentNumber: returPembelian.documentNumber,
      gudangId: returPembelian.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      pemasokId: returPembelian.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      sourceType: returPembelian.sourceType,
      barangMasukId: returPembelian.barangMasukId,
      barangMasukNumber: barangMasuk.documentNumber,
      pesananPembelianId: returPembelian.pesananPembelianId,
      pesananPembelianNumber: pesananPembelian.documentNumber,
      returnedAt: returPembelian.returnedAt,
      reason: returPembelian.reason,
      notes: returPembelian.notes,
      status: returPembelian.status,
      createdBy: returPembelian.createdBy,
      postedBy: returPembelian.postedBy,
      postedAt: returPembelian.postedAt,
      cancelledBy: returPembelian.cancelledBy,
      cancelledAt: returPembelian.cancelledAt,
      cancelNote: returPembelian.cancelNote,
      voidedBy: returPembelian.voidedBy,
      voidedAt: returPembelian.voidedAt,
      voidNote: returPembelian.voidNote,
      createdAt: returPembelian.createdAt,
      updatedAt: returPembelian.updatedAt,
    })
    .from(returPembelian)
    .innerJoin(gudang, eq(returPembelian.gudangId, gudang.id))
    .innerJoin(pemasok, eq(returPembelian.pemasokId, pemasok.id))
    .leftJoin(barangMasuk, eq(returPembelian.barangMasukId, barangMasuk.id))
    .leftJoin(
      pesananPembelian,
      eq(returPembelian.pesananPembelianId, pesananPembelian.id)
    )
    .where(eq(returPembelian.id, id))
    .limit(1);

  if (!header) return null;

  const actorIds = Array.from(
    new Set(
      [
        header.createdBy,
        header.postedBy,
        header.cancelledBy,
        header.voidedBy,
      ].filter((v): v is number => v !== null)
    )
  );
  const actorRows =
    actorIds.length > 0
      ? await db
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(inArray(users.id, actorIds))
      : [];
  const usernameById = new Map(actorRows.map((u) => [u.id, u.username]));

  const lineRows = await db
    .select({
      id: returPembelianItems.id,
      barangId: returPembelianItems.barangId,
      kodeSku: barang.kodeSku,
      barcode: barang.barcode,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      lokasiId: returPembelianItems.lokasiId,
      lokasiKode: lokasiGudang.kodeLokasi,
      lokasiNama: lokasiGudang.namaLokasi,
      barangMasukItemId: returPembelianItems.barangMasukItemId,
      pesananPembelianItemId: returPembelianItems.pesananPembelianItemId,
      quantity: returPembelianItems.quantity,
      unitCostSnapshot: returPembelianItems.unitCostSnapshot,
      totalCostSnapshot: returPembelianItems.totalCostSnapshot,
      notes: returPembelianItems.notes,
      mutasiId: returPembelianItems.mutasiId,
      currentWarehouseStock: stokGudang.sisaStok,
      currentWarehouseAvgCost: stokGudang.biayaRataRata,
    })
    .from(returPembelianItems)
    .innerJoin(barang, eq(returPembelianItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .leftJoin(
      lokasiGudang,
      eq(returPembelianItems.lokasiId, lokasiGudang.id)
    )
    .leftJoin(
      stokGudang,
      and(
        eq(stokGudang.gudangId, header.gudangId),
        eq(stokGudang.barangId, returPembelianItems.barangId)
      )
    )
    .where(eq(returPembelianItems.returPembelianId, header.id))
    .orderBy(asc(returPembelianItems.id));

  let totalQtyCents = 0n;
  let totalValueCents = 0n;
  const items: ReturPembelianLineDetail[] = lineRows.map((row) => {
    totalQtyCents += parseDecimalToCentsBigInt(String(row.quantity));
    if (row.totalCostSnapshot !== null) {
      totalValueCents += parseDecimalToCentsBigInt(
        String(row.totalCostSnapshot)
      );
    }
    return {
      id: row.id,
      barangId: row.barangId,
      kodeSku: row.kodeSku,
      barcode: row.barcode,
      namaBarang: row.namaBarang,
      satuanName: row.satuanName,
      lokasiId: row.lokasiId,
      lokasiKode: row.lokasiKode,
      lokasiNama: row.lokasiNama,
      barangMasukItemId: row.barangMasukItemId,
      pesananPembelianItemId: row.pesananPembelianItemId,
      quantity: String(row.quantity),
      unitCostSnapshot:
        row.unitCostSnapshot !== null ? String(row.unitCostSnapshot) : null,
      totalCostSnapshot:
        row.totalCostSnapshot !== null ? String(row.totalCostSnapshot) : null,
      notes: row.notes,
      mutasiId: row.mutasiId,
      currentWarehouseStock:
        row.currentWarehouseStock !== null
          ? String(row.currentWarehouseStock)
          : "0.00",
      currentWarehouseAvgCost:
        row.currentWarehouseAvgCost !== null
          ? String(row.currentWarehouseAvgCost)
          : "0.0000",
    };
  });

  const mutasiRows = await db
    .select({
      id: mutasiStok.id,
      barangId: mutasiStok.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      type: mutasiStok.type,
      quantityDelta: mutasiStok.quantityDelta,
      resultingBalance: mutasiStok.resultingBalance,
      unitCost: mutasiStok.unitCost,
      totalCostDelta: mutasiStok.totalCostDelta,
      resultingUnitCost: mutasiStok.resultingUnitCost,
      resultingTotalValue: mutasiStok.resultingTotalValue,
      note: mutasiStok.note,
      referenceMutasiId: mutasiStok.referenceMutasiId,
      createdAt: mutasiStok.createdAt,
    })
    .from(mutasiStok)
    .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
    .where(
      and(
        eq(mutasiStok.documentType, "RET"),
        eq(mutasiStok.documentId, header.id)
      )
    )
    .orderBy(asc(mutasiStok.id));

  return {
    id: header.id,
    documentNumber: header.documentNumber,
    gudangId: header.gudangId,
    gudangKode: header.gudangKode,
    gudangNama: header.gudangNama,
    pemasokId: header.pemasokId,
    pemasokKode: header.pemasokKode,
    pemasokNama: header.pemasokNama,
    sourceType: header.sourceType as ReturPembelianSourceType,
    barangMasukId: header.barangMasukId,
    barangMasukNumber: header.barangMasukNumber,
    pesananPembelianId: header.pesananPembelianId,
    pesananPembelianNumber: header.pesananPembelianNumber,
    returnedAt: header.returnedAt.toISOString(),
    reason: header.reason,
    notes: header.notes,
    status: header.status as ReturPembelianStatus,
    createdBy: header.createdBy,
    createdByUsername: usernameById.get(header.createdBy) ?? "-",
    postedBy: header.postedBy,
    postedByUsername:
      header.postedBy !== null
        ? (usernameById.get(header.postedBy) ?? "-")
        : null,
    postedAt: header.postedAt ? header.postedAt.toISOString() : null,
    cancelledBy: header.cancelledBy,
    cancelledByUsername:
      header.cancelledBy !== null
        ? (usernameById.get(header.cancelledBy) ?? "-")
        : null,
    cancelledAt: header.cancelledAt ? header.cancelledAt.toISOString() : null,
    cancelNote: header.cancelNote,
    voidedBy: header.voidedBy,
    voidedByUsername:
      header.voidedBy !== null
        ? (usernameById.get(header.voidedBy) ?? "-")
        : null,
    voidedAt: header.voidedAt ? header.voidedAt.toISOString() : null,
    voidNote: header.voidNote,
    createdAt: header.createdAt.toISOString(),
    updatedAt: header.updatedAt.toISOString(),
    totalQuantity: formatCentsBigIntToDecimal(totalQtyCents),
    totalValue: formatCentsBigIntToDecimal(totalValueCents),
    items,
    mutasi: mutasiRows.map((m) => ({
      id: m.id,
      barangId: m.barangId,
      kodeSku: m.kodeSku,
      namaBarang: m.namaBarang,
      type: m.type,
      quantityDelta: String(m.quantityDelta),
      resultingBalance: String(m.resultingBalance),
      unitCost: m.unitCost !== null ? String(m.unitCost) : null,
      totalCostDelta:
        m.totalCostDelta !== null ? String(m.totalCostDelta) : null,
      resultingUnitCost:
        m.resultingUnitCost !== null ? String(m.resultingUnitCost) : null,
      resultingTotalValue:
        m.resultingTotalValue !== null ? String(m.resultingTotalValue) : null,
      note: m.note,
      referenceMutasiId: m.referenceMutasiId,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function listReturPembelian(
  filters: ListReturPembelianFilters,
  db: AppDatabase = getDb()
): Promise<ListReturPembelianResult> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];

  if (filters.q && filters.q.trim()) {
    const pattern = `%${escapeIlike(filters.q.trim().slice(0, 120))}%`;
    conditions.push(
      or(
        ilike(returPembelian.documentNumber, pattern),
        ilike(returPembelian.reason, pattern),
        ilike(returPembelian.notes, pattern),
        ilike(pemasok.namaPemasok, pattern),
        ilike(pemasok.kodePemasok, pattern)
      )!
    );
  }

  if (
    filters.status &&
    (RETUR_PEMBELIAN_STATUSES as readonly string[]).includes(
      filters.status.toUpperCase()
    )
  ) {
    conditions.push(eq(returPembelian.status, filters.status.toUpperCase()));
  }

  if (
    filters.sourceType &&
    (RETUR_PEMBELIAN_SOURCE_TYPES as readonly string[]).includes(
      filters.sourceType.toUpperCase()
    )
  ) {
    conditions.push(
      eq(returPembelian.sourceType, filters.sourceType.toUpperCase())
    );
  }

  if (filters.gudangId) {
    conditions.push(eq(returPembelian.gudangId, filters.gudangId));
  }

  if (filters.pemasokId) {
    conditions.push(eq(returPembelian.pemasokId, filters.pemasokId));
  }

  if (filters.barangMasukId) {
    conditions.push(eq(returPembelian.barangMasukId, filters.barangMasukId));
  }

  if (filters.pesananPembelianId) {
    conditions.push(
      eq(returPembelian.pesananPembelianId, filters.pesananPembelianId)
    );
  }

  if (filters.from) {
    const startDate = parseDateBound(filters.from, "start");
    if (startDate) {
      conditions.push(gte(returPembelian.returnedAt, startDate));
    }
  }

  if (filters.to) {
    const endDate = parseDateBound(filters.to, "end");
    if (endDate) {
      conditions.push(lte(returPembelian.returnedAt, endDate));
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(returPembelian)
    .innerJoin(pemasok, eq(returPembelian.pemasokId, pemasok.id))
    .where(whereClause);

  const total = countRow?.count ?? 0;
  if (total === 0) {
    return { items: [], total: 0, page, pageSize };
  }

  const rows = await db
    .select({
      id: returPembelian.id,
      documentNumber: returPembelian.documentNumber,
      gudangId: returPembelian.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      pemasokId: returPembelian.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      sourceType: returPembelian.sourceType,
      barangMasukId: returPembelian.barangMasukId,
      barangMasukNumber: barangMasuk.documentNumber,
      pesananPembelianId: returPembelian.pesananPembelianId,
      pesananPembelianNumber: pesananPembelian.documentNumber,
      returnedAt: returPembelian.returnedAt,
      reason: returPembelian.reason,
      notes: returPembelian.notes,
      status: returPembelian.status,
      createdByUsername: users.username,
      createdAt: returPembelian.createdAt,
      postedAt: returPembelian.postedAt,
      cancelledAt: returPembelian.cancelledAt,
      voidedAt: returPembelian.voidedAt,
    })
    .from(returPembelian)
    .innerJoin(gudang, eq(returPembelian.gudangId, gudang.id))
    .innerJoin(pemasok, eq(returPembelian.pemasokId, pemasok.id))
    .innerJoin(users, eq(returPembelian.createdBy, users.id))
    .leftJoin(barangMasuk, eq(returPembelian.barangMasukId, barangMasuk.id))
    .leftJoin(
      pesananPembelian,
      eq(returPembelian.pesananPembelianId, pesananPembelian.id)
    )
    .where(whereClause)
    .orderBy(desc(returPembelian.returnedAt), desc(returPembelian.id))
    .limit(pageSize)
    .offset(offset);

  const ids = rows.map((r) => r.id);
  const aggRes = await db.execute<{
    retur_pembelian_id: number;
    line_count: number;
    total_qty: string;
    total_val: string;
  }>(sql`
    SELECT
      retur_pembelian_id,
      COUNT(*)::int AS line_count,
      COALESCE(SUM(quantity), 0)::numeric(12, 2)::text AS total_qty,
      COALESCE(SUM(COALESCE(total_cost_snapshot, 0)), 0)::numeric(18, 2)::text AS total_val
    FROM retur_pembelian_items
    WHERE retur_pembelian_id IN (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `
    )})
    GROUP BY retur_pembelian_id
  `);
  const aggById = new Map(aggRes.rows.map((a) => [a.retur_pembelian_id, a]));

  const items: ReturPembelianListItem[] = rows.map((r) => {
    const agg = aggById.get(r.id);
    return {
      id: r.id,
      documentNumber: r.documentNumber,
      gudangId: r.gudangId,
      gudangKode: r.gudangKode,
      gudangNama: r.gudangNama,
      pemasokId: r.pemasokId,
      pemasokKode: r.pemasokKode,
      pemasokNama: r.pemasokNama,
      sourceType: r.sourceType as ReturPembelianSourceType,
      barangMasukId: r.barangMasukId,
      barangMasukNumber: r.barangMasukNumber,
      pesananPembelianId: r.pesananPembelianId,
      pesananPembelianNumber: r.pesananPembelianNumber,
      returnedAt: r.returnedAt.toISOString(),
      reason: r.reason,
      notes: r.notes,
      status: r.status as ReturPembelianStatus,
      lineCount: agg?.line_count ?? 0,
      totalQuantity: agg?.total_qty ?? "0.00",
      totalValue: agg?.total_val ?? "0.00",
      createdByUsername: r.createdByUsername,
      createdAt: r.createdAt.toISOString(),
      postedAt: r.postedAt ? r.postedAt.toISOString() : null,
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      voidedAt: r.voidedAt ? r.voidedAt.toISOString() : null,
    };
  });

  return { items, total, page, pageSize };
}
