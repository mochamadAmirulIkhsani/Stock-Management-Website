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
  gudang,
  pemasok,
  permintaanPembelian,
  permintaanPembelianItems,
  pesananPembelian,
  pesananPembelianItems,
  prPoConversions,
  satuan,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { generateDocumentNumber } from "@/lib/document-numbering";
import {
  PR_STATUSES,
  type PermintaanPembelianDetailView,
  type PermintaanPembelianListItem,
  type PrStatus,
} from "@/lib/permintaan-pembelian-constants";
import {
  createApprovalRequestInTx,
  withdrawActiveApprovalInTx,
  type ApprovalTx,
} from "@/lib/persetujuan-core";
import { escapeIlike } from "@/lib/sql-utils";
import { getPembelianSettings } from "@/lib/system-settings";
import {
  formatCentsBigIntToDecimal,
  formatMicroToUnitCost,
  mulQtyAndUnitCostToValueCents,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

export class PermintaanPembelianError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PermintaanPembelianError";
    this.status = status;
  }
}

const positiveQtySchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && parseDecimalToCentsBigInt(v) > 0n, {
    message: "Jumlah diminta harus lebih dari 0 (maksimal 2 desimal).",
  })
  .transform((v) => formatCentsBigIntToDecimal(parseDecimalToCentsBigInt(v)));

const optionalPriceSchema = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s.length === 0 ? null : s;
  })
  .refine(
    (v) => v === null || (/^\d+(\.\d{1,4})?$/.test(v) && parseUnitCostToMicro(v) >= 0n),
    { message: "Estimasi harga satuan tidak valid (tidak boleh negatif)." }
  )
  .transform((v) => (v === null ? null : formatMicroToUnitCost(parseUnitCostToMicro(v))));

const optionalDateSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v): Date | null | "INVALID" => {
    if (v === undefined || v === null) return null;
    const s = v.trim();
    if (!s) return null;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
      ? new Date(`${s}T00:00:00.000Z`)
      : new Date(s);
    return Number.isNaN(d.getTime()) ? "INVALID" : d;
  })
  .refine((v): v is Date | null => v !== "INVALID", {
    message: "Format tanggal dibutuhkan tidak valid.",
  });

const optionalNoteSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === null) return null;
    const s = v.trim();
    return s.length > 0 ? s : null;
  })
  .refine((v) => v === null || v.length <= 500, {
    message: "Catatan maksimal 500 karakter.",
  });

const prItemInputSchema = z.object({
  barangId: z.number().int().positive("Barang wajib dipilih."),
  quantityRequested: positiveQtySchema,
  estimatedUnitPrice: optionalPriceSchema,
  notes: optionalNoteSchema,
});

export const permintaanPembelianCreateSchema = z.object({
  gudangId: z.number().int().positive("Gudang tujuan wajib dipilih."),
  neededByDate: optionalDateSchema,
  suggestedPemasokId: z.number().int().positive().nullable().optional(),
  notes: optionalNoteSchema,
  items: z
    .array(prItemInputSchema)
    .min(1, "Permintaan Pembelian harus memiliki minimal 1 baris barang.")
    .max(200, "Maksimal 200 baris barang per dokumen."),
});

export const permintaanPembelianUpdateSchema = permintaanPembelianCreateSchema;

export const prActionNoteSchema = z
  .object({
    note: optionalNoteSchema,
  })
  .optional();

export type PermintaanPembelianCreateInput = z.infer<
  typeof permintaanPembelianCreateSchema
>;

function parseDateStart(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDateEnd(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T23:59:59.999Z`) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function validatePrReferencesInTx(
  tx: Pick<AppDatabase, "select">,
  input: PermintaanPembelianCreateInput
): Promise<Map<number, { hargaBeliDefault: string | null }>> {
  const [wh] = await tx
    .select({ id: gudang.id, isArchived: gudang.isArchived })
    .from(gudang)
    .where(eq(gudang.id, input.gudangId))
    .limit(1);
  if (!wh) {
    throw new PermintaanPembelianError("Gudang tujuan tidak ditemukan.", 404);
  }
  if (wh.isArchived) {
    throw new PermintaanPembelianError("Gudang tujuan sudah diarsipkan.", 409);
  }

  if (input.suggestedPemasokId) {
    const [sup] = await tx
      .select({ id: pemasok.id, isArchived: pemasok.isArchived })
      .from(pemasok)
      .where(eq(pemasok.id, input.suggestedPemasokId))
      .limit(1);
    if (!sup) {
      throw new PermintaanPembelianError("Pemasok saran tidak ditemukan.", 404);
    }
    if (sup.isArchived) {
      throw new PermintaanPembelianError("Pemasok saran sudah diarsipkan.", 409);
    }
  }

  const barangIds = Array.from(new Set(input.items.map((i) => i.barangId)));
  const barangRows = await tx
    .select({
      id: barang.id,
      isArchived: barang.isArchived,
      hargaBeliDefault: barang.hargaBeliDefault,
    })
    .from(barang)
    .where(inArray(barang.id, barangIds));

  const barangMap = new Map(barangRows.map((b) => [b.id, b]));
  for (const item of input.items) {
    const found = barangMap.get(item.barangId);
    if (!found) {
      throw new PermintaanPembelianError(
        `Barang ID ${item.barangId} tidak ditemukan.`,
        404
      );
    }
    if (found.isArchived) {
      throw new PermintaanPembelianError(
        "Barang yang diarsipkan tidak dapat dimasukkan ke Permintaan Pembelian.",
        409
      );
    }
  }

  return new Map(
    barangRows.map((b) => [
      b.id,
      {
        hargaBeliDefault:
          b.hargaBeliDefault !== null ? String(b.hargaBeliDefault) : null,
      },
    ])
  );
}

export async function createPermintaanPembelian(
  input: PermintaanPembelianCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PermintaanPembelianDetailView> {
  const prId = await db.transaction(async (tx) => {
    const barangMap = await validatePrReferencesInTx(tx, input);
    const { documentNumber } = await generateDocumentNumber(tx, "PR");
    const now = new Date();

    const [header] = await tx
      .insert(permintaanPembelian)
      .values({
        documentNumber,
        gudangId: input.gudangId,
        neededByDate: input.neededByDate,
        suggestedPemasokId: input.suggestedPemasokId ?? null,
        notes: input.notes ?? null,
        status: "DRAFT",
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: permintaanPembelian.id });

    await tx.insert(permintaanPembelianItems).values(
      input.items.map((item) => {
        const defaultPrice = barangMap.get(item.barangId)?.hargaBeliDefault;
        const estPrice =
          item.estimatedUnitPrice !== null
            ? item.estimatedUnitPrice
            : defaultPrice !== null && defaultPrice !== undefined
              ? formatMicroToUnitCost(parseUnitCostToMicro(defaultPrice))
              : null;
        return {
          permintaanPembelianId: header!.id,
          barangId: item.barangId,
          quantityRequested: item.quantityRequested,
          quantityConverted: "0.00",
          estimatedUnitPrice: estPrice,
          notes: item.notes ?? null,
        };
      })
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PR_CREATE",
        details: `Membuat draft Permintaan Pembelian ${documentNumber} (${input.items.length} baris).`,
      },
      tx
    );

    return header!.id;
  });

  const detail = await getPermintaanPembelianById(prId, db);
  if (!detail) {
    throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function updatePermintaanPembelian(
  id: number,
  input: PermintaanPembelianCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PermintaanPembelianDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PrStatus;
    }>(sql`
      SELECT id, document_number, status
      FROM permintaan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "DRAFT" && current.status !== "DITOLAK") {
      throw new PermintaanPembelianError(
        "Hanya Permintaan Pembelian berstatus Draft atau Ditolak yang dapat diubah.",
        409
      );
    }

    const barangMap = await validatePrReferencesInTx(tx, input);
    const now = new Date();

    await tx
      .update(permintaanPembelian)
      .set({
        gudangId: input.gudangId,
        neededByDate: input.neededByDate,
        suggestedPemasokId: input.suggestedPemasokId ?? null,
        notes: input.notes ?? null,
        updatedAt: now,
      })
      .where(eq(permintaanPembelian.id, id));

    await tx
      .delete(permintaanPembelianItems)
      .where(eq(permintaanPembelianItems.permintaanPembelianId, id));

    await tx.insert(permintaanPembelianItems).values(
      input.items.map((item) => {
        const defaultPrice = barangMap.get(item.barangId)?.hargaBeliDefault;
        const estPrice =
          item.estimatedUnitPrice !== null
            ? item.estimatedUnitPrice
            : defaultPrice !== null && defaultPrice !== undefined
              ? formatMicroToUnitCost(parseUnitCostToMicro(defaultPrice))
              : null;
        return {
          permintaanPembelianId: id,
          barangId: item.barangId,
          quantityRequested: item.quantityRequested,
          quantityConverted: "0.00",
          estimatedUnitPrice: estPrice,
          notes: item.notes ?? null,
        };
      })
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PR_UPDATE",
        details: `Memperbarui Permintaan Pembelian ${current.document_number}.`,
      },
      tx
    );
  });

  const detail = await getPermintaanPembelianById(id, db);
  if (!detail) {
    throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function submitPermintaanPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PermintaanPembelianDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      gudang_id: number;
      status: PrStatus;
      revision_count: number;
    }>(sql`
      SELECT id, document_number, gudang_id, status, revision_count
      FROM permintaan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "DRAFT" && current.status !== "DITOLAK") {
      throw new PermintaanPembelianError(
        "Hanya Permintaan Pembelian berstatus Draft atau Ditolak yang dapat diajukan.",
        409
      );
    }

    const lines = await tx
      .select({
        barangId: permintaanPembelianItems.barangId,
        quantityRequested: permintaanPembelianItems.quantityRequested,
        estimatedUnitPrice: permintaanPembelianItems.estimatedUnitPrice,
        isArchived: barang.isArchived,
      })
      .from(permintaanPembelianItems)
      .innerJoin(barang, eq(permintaanPembelianItems.barangId, barang.id))
      .where(eq(permintaanPembelianItems.permintaanPembelianId, id));

    if (lines.length === 0) {
      throw new PermintaanPembelianError(
        "Permintaan Pembelian harus memiliki minimal 1 baris barang.",
        400
      );
    }
    if (lines.some((l) => l.isArchived)) {
      throw new PermintaanPembelianError(
        "Terdapat barang yang sudah diarsipkan pada Permintaan Pembelian ini.",
        409
      );
    }

    let totalEstimatedCents = 0n;
    for (const l of lines) {
      if (l.estimatedUnitPrice !== null) {
        totalEstimatedCents += mulQtyAndUnitCostToValueCents(
          parseDecimalToCentsBigInt(String(l.quantityRequested)),
          parseUnitCostToMicro(String(l.estimatedUnitPrice))
        );
      }
    }
    const summaryAmountIdr = formatCentsBigIntToDecimal(totalEstimatedCents);

    const settings = await getPembelianSettings(tx);
    const now = new Date();
    const wasRejected = current.status === "DITOLAK";
    const nextRevision = wasRejected
      ? Number(current.revision_count) + 1
      : Number(current.revision_count);

    if (settings.requirePrApproval) {
      await tx
        .update(permintaanPembelian)
        .set({
          status: "MENUNGGU_PERSETUJUAN",
          submittedBy: actor.id,
          submittedAt: now,
          rejectedReason: null,
          revisionCount: nextRevision,
          updatedAt: now,
        })
        .where(eq(permintaanPembelian.id, id));

      await createApprovalRequestInTx(tx, {
        documentType: "PR",
        documentId: id,
        documentNumber: current.document_number,
        submittedBy: actor.id,
        gudangId: current.gudang_id,
        summaryAmountIdr,
        note,
        isResubmission: wasRejected,
      });

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "PR_SUBMIT",
          details: `Mengajukan Permintaan Pembelian ${current.document_number} untuk persetujuan.`,
        },
        tx
      );
    } else {
      await tx
        .update(permintaanPembelian)
        .set({
          status: "DISETUJUI",
          submittedBy: actor.id,
          submittedAt: now,
          approvedBy: actor.id,
          approvedAt: now,
          rejectedReason: null,
          revisionCount: nextRevision,
          updatedAt: now,
        })
        .where(eq(permintaanPembelian.id, id));

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "PR_APPROVE_DIRECT",
          details: `Menyetujui langsung Permintaan Pembelian ${current.document_number} (persetujuan PR nonaktif).`,
        },
        tx
      );
    }
  });

  const detail = await getPermintaanPembelianById(id, db);
  if (!detail) {
    throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function withdrawPermintaanPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string; isSuperAdmin?: boolean },
  db: AppDatabase = getDb()
): Promise<PermintaanPembelianDetailView> {
  await db.transaction(async (tx) => {
    // Lock persetujuan_requests before document row to match persetujuan.ts lock order (ADR-0002)
    await withdrawActiveApprovalInTx(tx, {
      documentType: "PR",
      documentId: id,
      actor,
      note,
    });

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PrStatus;
    }>(sql`
      SELECT id, document_number, status
      FROM permintaan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "MENUNGGU_PERSETUJUAN") {
      throw new PermintaanPembelianError(
        "Hanya Permintaan Pembelian berstatus Menunggu Persetujuan yang dapat ditarik kembali.",
        409
      );
    }

    await tx
      .update(permintaanPembelian)
      .set({
        status: "DRAFT",
        updatedAt: new Date(),
      })
      .where(eq(permintaanPembelian.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PR_WITHDRAW",
        details: `Menarik kembali Permintaan Pembelian ${current.document_number} ke Draft.`,
      },
      tx
    );
  });

  const detail = await getPermintaanPembelianById(id, db);
  if (!detail) {
    throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function cancelPermintaanPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PermintaanPembelianDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PrStatus;
    }>(sql`
      SELECT id, document_number, status
      FROM permintaan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
    }
    if (
      current.status !== "DRAFT" &&
      current.status !== "DITOLAK" &&
      current.status !== "DISETUJUI"
    ) {
      throw new PermintaanPembelianError(
        "Permintaan Pembelian dengan status saat ini tidak dapat dibatalkan.",
        409
      );
    }

    if (current.status === "DISETUJUI") {
      const convertedCheck = await tx.execute<{ total_conv: string }>(sql`
        SELECT COALESCE(SUM(quantity_converted), 0)::text AS total_conv
        FROM permintaan_pembelian_items
        WHERE permintaan_pembelian_id = ${id}
      `);
      if (parseDecimalToCentsBigInt(convertedCheck.rows[0]?.total_conv ?? "0") > 0n) {
        throw new PermintaanPembelianError(
          "Permintaan Pembelian yang sudah dikonversi ke PO tidak dapat dibatalkan.",
          409
        );
      }
    }

    const now = new Date();
    await tx
      .update(permintaanPembelian)
      .set({
        status: "DIBATALKAN",
        cancelledBy: actor.id,
        cancelledAt: now,
        cancelNote: note ?? null,
        updatedAt: now,
      })
      .where(eq(permintaanPembelian.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PR_CANCEL",
        details: `Membatalkan Permintaan Pembelian ${current.document_number}${note ? `. Alasan: ${note}` : ""}`,
      },
      tx
    );
  });

  const detail = await getPermintaanPembelianById(id, db);
  if (!detail) {
    throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

/**
 * Called by src/lib/persetujuan.ts inside the atomic approval transaction.
 */
export async function approvePermintaanPembelianInTx(
  tx: ApprovalTx,
  prId: number,
  actor: { id: number; username: string }
): Promise<void> {
  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    status: PrStatus;
  }>(sql`
    SELECT id, document_number, status
    FROM permintaan_pembelian
    WHERE id = ${prId}
    FOR UPDATE
  `);

  const current = lockRes.rows[0];
  if (!current) {
    throw new PermintaanPembelianError("Permintaan Pembelian tidak ditemukan.", 404);
  }
  if (current.status !== "MENUNGGU_PERSETUJUAN") {
    throw new PermintaanPembelianError(
      "Permintaan Pembelian tidak berada dalam status Menunggu Persetujuan.",
      409
    );
  }

  const archivedCheck = await tx.execute<{ count: number }>(sql`
    SELECT COUNT(*)::int AS count
    FROM permintaan_pembelian_items pri
    INNER JOIN barang b ON b.id = pri.barang_id
    WHERE pri.permintaan_pembelian_id = ${prId}
      AND b.is_archived = true
  `);
  if (Number(archivedCheck.rows[0]?.count ?? 0) > 0) {
    throw new PermintaanPembelianError(
      "Persetujuan gagal karena terdapat barang yang sudah diarsipkan pada PR ini.",
      409
    );
  }

  const now = new Date();
  await tx
    .update(permintaanPembelian)
    .set({
      status: "DISETUJUI",
      approvedBy: actor.id,
      approvedAt: now,
      updatedAt: now,
    })
    .where(eq(permintaanPembelian.id, prId));
}

export async function getPermintaanPembelianById(
  id: number,
  db: AppDatabase = getDb()
): Promise<PermintaanPembelianDetailView | null> {
  const [row] = await db
    .select({
      id: permintaanPembelian.id,
      documentNumber: permintaanPembelian.documentNumber,
      gudangId: permintaanPembelian.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      neededByDate: permintaanPembelian.neededByDate,
      suggestedPemasokId: permintaanPembelian.suggestedPemasokId,
      suggestedPemasokKode: pemasok.kodePemasok,
      suggestedPemasokNama: pemasok.namaPemasok,
      notes: permintaanPembelian.notes,
      status: permintaanPembelian.status,
      createdBy: permintaanPembelian.createdBy,
      createdByUsername: users.username,
      submittedBy: permintaanPembelian.submittedBy,
      submittedAt: permintaanPembelian.submittedAt,
      approvedBy: permintaanPembelian.approvedBy,
      approvedAt: permintaanPembelian.approvedAt,
      cancelledBy: permintaanPembelian.cancelledBy,
      cancelledAt: permintaanPembelian.cancelledAt,
      cancelNote: permintaanPembelian.cancelNote,
      rejectedReason: permintaanPembelian.rejectedReason,
      revisionCount: permintaanPembelian.revisionCount,
      createdAt: permintaanPembelian.createdAt,
      updatedAt: permintaanPembelian.updatedAt,
    })
    .from(permintaanPembelian)
    .innerJoin(gudang, eq(permintaanPembelian.gudangId, gudang.id))
    .innerJoin(users, eq(permintaanPembelian.createdBy, users.id))
    .leftJoin(pemasok, eq(permintaanPembelian.suggestedPemasokId, pemasok.id))
    .where(eq(permintaanPembelian.id, id))
    .limit(1);

  if (!row) return null;

  const lineRows = await db
    .select({
      id: permintaanPembelianItems.id,
      barangId: permintaanPembelianItems.barangId,
      kodeSku: barang.kodeSku,
      namaBarang: barang.namaBarang,
      satuanName: satuan.name,
      quantityRequested: permintaanPembelianItems.quantityRequested,
      quantityConverted: permintaanPembelianItems.quantityConverted,
      estimatedUnitPrice: permintaanPembelianItems.estimatedUnitPrice,
      notes: permintaanPembelianItems.notes,
    })
    .from(permintaanPembelianItems)
    .innerJoin(barang, eq(permintaanPembelianItems.barangId, barang.id))
    .innerJoin(satuan, eq(barang.satuanId, satuan.id))
    .where(eq(permintaanPembelianItems.permintaanPembelianId, id))
    .orderBy(asc(permintaanPembelianItems.id));

  let totalEstimatedCents = 0n;
  const items = lineRows.map((l) => {
    const reqCents = parseDecimalToCentsBigInt(String(l.quantityRequested));
    const convCents = parseDecimalToCentsBigInt(String(l.quantityConverted));
    const remCents = reqCents > convCents ? reqCents - convCents : 0n;
    let estSub: string | null = null;
    if (l.estimatedUnitPrice !== null) {
      const subCents = mulQtyAndUnitCostToValueCents(
        reqCents,
        parseUnitCostToMicro(String(l.estimatedUnitPrice))
      );
      totalEstimatedCents += subCents;
      estSub = formatCentsBigIntToDecimal(subCents);
    }
    return {
      id: l.id,
      barangId: l.barangId,
      kodeSku: l.kodeSku,
      namaBarang: l.namaBarang,
      satuanName: l.satuanName,
      quantityRequested: String(l.quantityRequested),
      quantityConverted: String(l.quantityConverted),
      quantityRemaining: formatCentsBigIntToDecimal(remCents),
      estimatedUnitPrice:
        l.estimatedUnitPrice !== null ? String(l.estimatedUnitPrice) : null,
      estimatedSubtotal: estSub,
      notes: l.notes,
    };
  });

  const prItemIds = lineRows.map((l) => l.id);
  const linkedPoRows =
    prItemIds.length > 0
      ? await db
          .select({
            poId: pesananPembelian.id,
            poDocumentNumber: pesananPembelian.documentNumber,
            poStatus: pesananPembelian.status,
            pemasokNama: pemasok.namaPemasok,
            quantityConverted: prPoConversions.quantityConverted,
          })
          .from(prPoConversions)
          .innerJoin(
            pesananPembelianItems,
            eq(prPoConversions.pesananPembelianItemId, pesananPembelianItems.id)
          )
          .innerJoin(
            pesananPembelian,
            eq(pesananPembelianItems.pesananPembelianId, pesananPembelian.id)
          )
          .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
          .where(inArray(prPoConversions.permintaanPembelianItemId, prItemIds))
          .orderBy(asc(pesananPembelian.id))
      : [];

  const poAgg = new Map<
    number,
    {
      poId: number;
      poDocumentNumber: string;
      poStatus: string;
      pemasokNama: string;
      qtyCents: bigint;
    }
  >();
  for (const r of linkedPoRows) {
    const existing = poAgg.get(r.poId);
    const add = parseDecimalToCentsBigInt(String(r.quantityConverted));
    if (existing) {
      existing.qtyCents += add;
    } else {
      poAgg.set(r.poId, {
        poId: r.poId,
        poDocumentNumber: r.poDocumentNumber,
        poStatus: r.poStatus,
        pemasokNama: r.pemasokNama,
        qtyCents: add,
      });
    }
  }

  return {
    id: row.id,
    documentNumber: row.documentNumber,
    gudangId: row.gudangId,
    gudangKode: row.gudangKode,
    gudangNama: row.gudangNama,
    neededByDate: row.neededByDate ? row.neededByDate.toISOString() : null,
    suggestedPemasokId: row.suggestedPemasokId,
    suggestedPemasokKode: row.suggestedPemasokKode ?? null,
    suggestedPemasokNama: row.suggestedPemasokNama ?? null,
    notes: row.notes,
    status: row.status as PrStatus,
    createdBy: row.createdBy,
    createdByUsername: row.createdByUsername,
    submittedBy: row.submittedBy,
    submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    cancelledBy: row.cancelledBy,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelNote: row.cancelNote,
    rejectedReason: row.rejectedReason,
    revisionCount: row.revisionCount,
    totalEstimatedIdr: formatCentsBigIntToDecimal(totalEstimatedCents),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items,
    linkedPos: Array.from(poAgg.values()).map((p) => ({
      poId: p.poId,
      poDocumentNumber: p.poDocumentNumber,
      poStatus: p.poStatus,
      pemasokNama: p.pemasokNama,
      quantityConverted: formatCentsBigIntToDecimal(p.qtyCents),
    })),
  };
}

export interface ListPermintaanPembelianFilters {
  q?: string;
  status?: string;
  gudangId?: number;
  convertibleOnly?: boolean;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export async function listPermintaanPembelian(
  filters: ListPermintaanPembelianFilters,
  db: AppDatabase = getDb()
): Promise<{
  items: PermintaanPembelianListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  const q = (filters.q ?? "").trim();
  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(permintaanPembelian.documentNumber, pattern),
        ilike(permintaanPembelian.notes, pattern),
        ilike(gudang.namaGudang, pattern)
      )!
    );
  }
  if (filters.convertibleOnly) {
    conditions.push(
      inArray(permintaanPembelian.status, ["DISETUJUI", "DIKONVERSI_SEBAGIAN"])
    );
  } else if (
    filters.status &&
    (PR_STATUSES as readonly string[]).includes(filters.status)
  ) {
    conditions.push(eq(permintaanPembelian.status, filters.status));
  }
  if (filters.gudangId) {
    conditions.push(eq(permintaanPembelian.gudangId, filters.gudangId));
  }
  const fromDate = parseDateStart(filters.from);
  if (fromDate) {
    conditions.push(gte(permintaanPembelian.createdAt, fromDate));
  }
  const toDate = parseDateEnd(filters.to);
  if (toDate) {
    conditions.push(lte(permintaanPembelian.createdAt, toDate));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(permintaanPembelian)
    .innerJoin(gudang, eq(permintaanPembelian.gudangId, gudang.id))
    .where(whereClause);

  const total = Number(totalRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      id: permintaanPembelian.id,
      documentNumber: permintaanPembelian.documentNumber,
      gudangId: permintaanPembelian.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      neededByDate: permintaanPembelian.neededByDate,
      suggestedPemasokId: permintaanPembelian.suggestedPemasokId,
      suggestedPemasokNama: pemasok.namaPemasok,
      status: permintaanPembelian.status,
      createdByUsername: users.username,
      createdAt: permintaanPembelian.createdAt,
    })
    .from(permintaanPembelian)
    .innerJoin(gudang, eq(permintaanPembelian.gudangId, gudang.id))
    .innerJoin(users, eq(permintaanPembelian.createdBy, users.id))
    .leftJoin(pemasok, eq(permintaanPembelian.suggestedPemasokId, pemasok.id))
    .where(whereClause)
    .orderBy(desc(permintaanPembelian.createdAt), desc(permintaanPembelian.id))
    .limit(pageSize)
    .offset(offset);

  const ids = rows.map((r) => r.id);
  const itemRows =
    ids.length > 0
      ? await db
          .select({
            prId: permintaanPembelianItems.permintaanPembelianId,
            qty: permintaanPembelianItems.quantityRequested,
            price: permintaanPembelianItems.estimatedUnitPrice,
          })
          .from(permintaanPembelianItems)
          .where(inArray(permintaanPembelianItems.permintaanPembelianId, ids))
      : [];

  const aggMap = new Map<number, { count: number; totalCents: bigint }>();
  for (const item of itemRows) {
    const entry = aggMap.get(item.prId) ?? { count: 0, totalCents: 0n };
    entry.count += 1;
    if (item.price !== null) {
      entry.totalCents += mulQtyAndUnitCostToValueCents(
        parseDecimalToCentsBigInt(String(item.qty)),
        parseUnitCostToMicro(String(item.price))
      );
    }
    aggMap.set(item.prId, entry);
  }

  const items: PermintaanPembelianListItem[] = rows.map((r) => {
    const agg = aggMap.get(r.id) ?? { count: 0, totalCents: 0n };
    return {
      id: r.id,
      documentNumber: r.documentNumber,
      gudangId: r.gudangId,
      gudangKode: r.gudangKode,
      gudangNama: r.gudangNama,
      neededByDate: r.neededByDate ? r.neededByDate.toISOString() : null,
      suggestedPemasokId: r.suggestedPemasokId,
      suggestedPemasokNama: r.suggestedPemasokNama ?? null,
      status: r.status as PrStatus,
      itemCount: agg.count,
      totalEstimatedIdr: formatCentsBigIntToDecimal(agg.totalCents),
      createdByUsername: r.createdByUsername,
      createdAt: r.createdAt.toISOString(),
    };
  });

  return { items, total, page, pageSize, totalPages };
}
