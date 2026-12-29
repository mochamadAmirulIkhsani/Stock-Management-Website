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
  gudang,
  pemasok,
  permintaanPembelian,
  permintaanPembelianItems,
  persetujuanHistory,
  persetujuanRequests,
  pesananPembelian,
  pesananPembelianItems,
  prPoConversions,
  satuan,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { generateDocumentNumber } from "@/lib/document-numbering";
import {
  createApprovalRequestInTx,
  withdrawActiveApprovalInTx,
  type ApprovalTx,
} from "@/lib/persetujuan-core";
import {
  calculatePoLinePricing,
  calculatePoTotals,
  PO_DISCOUNT_TYPES,
  PO_STATUSES,
  type PesananPembelianDetailView,
  type PesananPembelianListItem,
  type PoDiscountType,
  type PoStatus,
} from "@/lib/pesanan-pembelian-constants";
import { escapeIlike } from "@/lib/sql-utils";
import { getPembelianSettings } from "@/lib/system-settings";
import {
  formatCentsBigIntToDecimal,
  formatMicroToUnitCost,
  parseDecimalToCentsBigInt,
  parseUnitCostToMicro,
} from "@/lib/valuasi-stok-constants";

export class PesananPembelianError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PesananPembelianError";
    this.status = status;
  }
}

const positiveQtySchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine(
    (v) => /^\d+(\.\d{1,2})?$/.test(v) && parseDecimalToCentsBigInt(v) > 0n,
    { message: "Jumlah pesanan harus lebih dari 0 (maksimal 2 desimal)." }
  )
  .transform((v) => formatCentsBigIntToDecimal(parseDecimalToCentsBigInt(v)));

const nonNegativePriceSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine(
    (v) => /^\d+(\.\d{1,4})?$/.test(v) && parseUnitCostToMicro(v) >= 0n,
    { message: "Harga satuan tidak valid (tidak boleh negatif)." }
  )
  .transform((v) => formatMicroToUnitCost(parseUnitCostToMicro(v)));

const nonNegativeDecimalSchema = z
  .union([z.string(), z.number()])
  .optional()
  .default("0")
  .transform((v) => String(v).trim() || "0")
  .refine(
    (v) => /^\d+(\.\d{1,2})?$/.test(v) && parseDecimalToCentsBigInt(v) >= 0n,
    { message: "Nilai angka tidak valid (tidak boleh negatif)." }
  )
  .transform((v) => formatCentsBigIntToDecimal(parseDecimalToCentsBigInt(v)));

const requiredDateSchema = z
  .string({ required_error: "Tanggal estimasi kedatangan wajib diisi." })
  .trim()
  .min(1, "Tanggal estimasi kedatangan wajib diisi.")
  .transform((s): Date | "INVALID" => {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
      ? new Date(`${s}T00:00:00.000Z`)
      : new Date(s);
    return Number.isNaN(d.getTime()) ? "INVALID" : d;
  })
  .refine((v): v is Date => v !== "INVALID", {
    message: "Format tanggal tidak valid.",
  });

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
    message: "Format tanggal PO tidak valid.",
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

const prConversionInputSchema = z.object({
  prItemId: z.number().int().positive("ID baris PR tidak valid."),
  quantity: positiveQtySchema,
});

const poItemInputSchema = z.object({
  barangId: z.number().int().positive("Barang wajib dipilih."),
  quantityOrdered: positiveQtySchema,
  unitPrice: nonNegativePriceSchema,
  discountType: z.enum(PO_DISCOUNT_TYPES).optional().default("NONE"),
  discountValue: nonNegativeDecimalSchema,
  notes: optionalNoteSchema,
  prConversions: z.array(prConversionInputSchema).optional().default([]),
});

export const pesananPembelianCreateSchema = z.object({
  pemasokId: z.number().int().positive("Pemasok wajib dipilih."),
  gudangId: z.number().int().positive("Gudang tujuan wajib dipilih."),
  poDate: optionalDateSchema,
  expectedDate: requiredDateSchema,
  paymentTermsDays: z
    .number()
    .int("Termin pembayaran harus bilangan bulat.")
    .min(0, "Termin pembayaran minimal 0 hari.")
    .max(365, "Termin pembayaran maksimal 365 hari.")
    .optional(),
  ppnPercent: nonNegativeDecimalSchema.optional(),
  notes: optionalNoteSchema,
  items: z
    .array(poItemInputSchema)
    .min(1, "Pesanan Pembelian harus memiliki minimal 1 baris barang.")
    .max(200, "Maksimal 200 baris barang per PO."),
});

export const pesananPembelianUpdateSchema = pesananPembelianCreateSchema;

export const poActionNoteSchema = z
  .object({
    note: optionalNoteSchema,
  })
  .optional();

export const poShortCloseSchema = z.object({
  note: z
    .string({ required_error: "Catatan Tutup PO wajib diisi." })
    .trim()
    .min(1, "Catatan Tutup PO wajib diisi.")
    .max(500, "Catatan Tutup PO maksimal 500 karakter."),
});

export type PesananPembelianCreateInput = z.infer<
  typeof pesananPembelianCreateSchema
>;

function parseDateStart(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(`${s}T00:00:00.000Z`)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDateEnd(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const s = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(`${s}T23:59:59.999Z`)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function recalculatePrStatusesInTx(
  tx: ApprovalTx,
  prIds: readonly number[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(prIds)).sort((a, b) => a - b);
  if (uniqueIds.length === 0) return;

  const now = new Date();
  for (const prId of uniqueIds) {
    const lineRows = await tx
      .select({
        req: permintaanPembelianItems.quantityRequested,
        conv: permintaanPembelianItems.quantityConverted,
      })
      .from(permintaanPembelianItems)
      .where(eq(permintaanPembelianItems.permintaanPembelianId, prId));

    let anyConverted = false;
    let allConverted = lineRows.length > 0;
    for (const l of lineRows) {
      const req = parseDecimalToCentsBigInt(String(l.req));
      const conv = parseDecimalToCentsBigInt(String(l.conv));
      if (conv > 0n) anyConverted = true;
      if (conv < req) allConverted = false;
    }

    const nextStatus = allConverted
      ? "DIKONVERSI"
      : anyConverted
        ? "DIKONVERSI_SEBAGIAN"
        : "DISETUJUI";

    await tx
      .update(permintaanPembelian)
      .set({ status: nextStatus, updatedAt: now })
      .where(eq(permintaanPembelian.id, prId));
  }
}

type PoWriteTx = Pick<
  AppDatabase,
  "select" | "insert" | "update" | "delete" | "execute"
>;

async function restorePrConversionsForPoInTx(
  tx: PoWriteTx,
  poId: number
): Promise<void> {
  const convRows = await tx
    .select({
      conversionId: prPoConversions.id,
      prItemId: prPoConversions.permintaanPembelianItemId,
      qty: prPoConversions.quantityConverted,
    })
    .from(prPoConversions)
    .innerJoin(
      pesananPembelianItems,
      eq(prPoConversions.pesananPembelianItemId, pesananPembelianItems.id)
    )
    .where(eq(pesananPembelianItems.pesananPembelianId, poId));

  if (convRows.length === 0) return;

  const prItemIds = Array.from(new Set(convRows.map((c) => c.prItemId))).sort(
    (a, b) => a - b
  );

  // Lock PR items deterministically
  const lockedPrItems = await tx.execute<{
    id: number;
    permintaan_pembelian_id: number;
    quantity_converted: string;
  }>(sql`
    SELECT id, permintaan_pembelian_id, quantity_converted
    FROM permintaan_pembelian_items
    WHERE id IN (${sql.join(
      prItemIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);

  const touchedPrIds = Array.from(
    new Set(lockedPrItems.rows.map((r) => Number(r.permintaan_pembelian_id)))
  ).sort((a, b) => a - b);

  if (touchedPrIds.length > 0) {
    await tx.execute(sql`
      SELECT id FROM permintaan_pembelian
      WHERE id IN (${sql.join(
        touchedPrIds.map((id) => sql`${id}`),
        sql`, `
      )})
      ORDER BY id ASC
      FOR UPDATE
    `);
  }

  const restoreByPrItem = new Map<number, bigint>();
  for (const c of convRows) {
    const prev = restoreByPrItem.get(c.prItemId) ?? 0n;
    restoreByPrItem.set(
      c.prItemId,
      prev + parseDecimalToCentsBigInt(String(c.qty))
    );
  }

  for (const prItem of lockedPrItems.rows) {
    const currentConv = parseDecimalToCentsBigInt(
      String(prItem.quantity_converted)
    );
    const restoreAmt = restoreByPrItem.get(Number(prItem.id)) ?? 0n;
    const nextConv = currentConv > restoreAmt ? currentConv - restoreAmt : 0n;
    await tx
      .update(permintaanPembelianItems)
      .set({ quantityConverted: formatCentsBigIntToDecimal(nextConv) })
      .where(eq(permintaanPembelianItems.id, Number(prItem.id)));
  }

  const convIds = convRows.map((c) => c.conversionId);
  await tx
    .delete(prPoConversions)
    .where(inArray(prPoConversions.id, convIds));

  await recalculatePrStatusesInTx(tx, touchedPrIds);
}

interface ComputedPoLine {
  barangId: number;
  quantityOrdered: string;
  unitPrice: string;
  discountType: PoDiscountType;
  discountValue: string;
  netUnitPrice: string;
  lineSubtotalNet: string;
  lineSubtotalNetCents: bigint;
  notes: string | null;
  prConversions: Array<{ prItemId: number; quantity: string }>;
}

function computeAndValidatePoLines(
  items: PesananPembelianCreateInput["items"],
  ppnPercentRaw: string
): {
  lines: ComputedPoLine[];
  ppnPercent: string;
  subtotalNet: string;
  ppnAmount: string;
  grandTotal: string;
} {
  const ppnBps = parseDecimalToCentsBigInt(ppnPercentRaw);
  if (ppnBps < 0n || ppnBps > 10000n) {
    throw new PesananPembelianError("PPN harus berada di antara 0% dan 100%.", 400);
  }
  const ppnPercent = formatCentsBigIntToDecimal(ppnBps);

  const lines: ComputedPoLine[] = [];
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx]!;
    const pricing = calculatePoLinePricing({
      quantityOrdered: item.quantityOrdered,
      unitPrice: item.unitPrice,
      discountType: item.discountType,
      discountValue: item.discountValue,
    });
    if (pricing.error) {
      throw new PesananPembelianError(
        `Baris #${idx + 1}: ${pricing.error}`,
        400
      );
    }

    if (item.prConversions.length > 0) {
      let convSumCents = 0n;
      for (const c of item.prConversions) {
        convSumCents += parseDecimalToCentsBigInt(c.quantity);
      }
      const orderedCents = parseDecimalToCentsBigInt(item.quantityOrdered);
      if (convSumCents > orderedCents) {
        throw new PesananPembelianError(
          `Baris #${idx + 1}: Total konversi PR tidak boleh melebihi jumlah dipesan.`,
          400
        );
      }
    }

    lines.push({
      barangId: item.barangId,
      quantityOrdered: item.quantityOrdered,
      unitPrice: item.unitPrice,
      discountType: item.discountType,
      discountValue:
        item.discountType === "NONE" ? "0.00" : item.discountValue,
      netUnitPrice: pricing.netUnitPrice,
      lineSubtotalNet: pricing.lineSubtotalNet,
      lineSubtotalNetCents: pricing.lineSubtotalNetCents,
      notes: item.notes ?? null,
      prConversions: item.prConversions,
    });
  }

  const totals = calculatePoTotals(
    lines.map((l) => l.lineSubtotalNetCents),
    ppnPercent
  );

  return {
    lines,
    ppnPercent,
    subtotalNet: totals.subtotalNet,
    ppnAmount: totals.ppnAmount,
    grandTotal: totals.grandTotal,
  };
}

async function applyPrConversionsInTx(
  tx: ApprovalTx,
  poGudangId: number,
  insertedItems: Array<{
    poItemId: number;
    barangId: number;
    prConversions: Array<{ prItemId: number; quantity: string }>;
  }>
): Promise<void> {
  const allConvs = insertedItems.flatMap((it) =>
    it.prConversions.map((c) => ({
      poItemId: it.poItemId,
      barangId: it.barangId,
      prItemId: c.prItemId,
      qty: c.quantity,
    }))
  );
  if (allConvs.length === 0) return;

  const uniquePrItemIds = Array.from(
    new Set(allConvs.map((c) => c.prItemId))
  ).sort((a, b) => a - b);

  // Lock PR items in ascending id order to prevent deadlocks
  const lockedPrItems = await tx.execute<{
    id: number;
    permintaan_pembelian_id: number;
    barang_id: number;
    quantity_requested: string;
    quantity_converted: string;
  }>(sql`
    SELECT id, permintaan_pembelian_id, barang_id, quantity_requested, quantity_converted
    FROM permintaan_pembelian_items
    WHERE id IN (${sql.join(
      uniquePrItemIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);

  const prItemById = new Map(lockedPrItems.rows.map((r) => [Number(r.id), r]));
  for (const id of uniquePrItemIds) {
    if (!prItemById.has(id)) {
      throw new PesananPembelianError(
        `Baris Permintaan Pembelian ID ${id} tidak ditemukan.`,
        404
      );
    }
  }

  const uniquePrIds = Array.from(
    new Set(lockedPrItems.rows.map((r) => Number(r.permintaan_pembelian_id)))
  ).sort((a, b) => a - b);

  const lockedPrs = await tx.execute<{
    id: number;
    document_number: string;
    gudang_id: number;
    status: string;
  }>(sql`
    SELECT id, document_number, gudang_id, status
    FROM permintaan_pembelian
    WHERE id IN (${sql.join(
      uniquePrIds.map((id) => sql`${id}`),
      sql`, `
    )})
    ORDER BY id ASC
    FOR UPDATE
  `);

  const prById = new Map(lockedPrs.rows.map((r) => [Number(r.id), r]));
  for (const pr of lockedPrs.rows) {
    if (pr.status !== "DISETUJUI" && pr.status !== "DIKONVERSI_SEBAGIAN") {
      throw new PesananPembelianError(
        `PR ${pr.document_number} harus berstatus Disetujui atau Dikonversi Sebagian untuk dikonversi ke PO.`,
        409
      );
    }
    if (Number(pr.gudang_id) !== poGudangId) {
      throw new PesananPembelianError(
        `PR ${pr.document_number} memiliki gudang tujuan yang berbeda dengan PO.`,
        400
      );
    }
  }

  const addingByPrItem = new Map<number, bigint>();
  for (const c of allConvs) {
    const prItem = prItemById.get(c.prItemId)!;
    if (Number(prItem.barang_id) !== c.barangId) {
      const pr = prById.get(Number(prItem.permintaan_pembelian_id));
      throw new PesananPembelianError(
        `Barang pada baris PO tidak sesuai dengan baris PR ${pr?.document_number ?? prItem.permintaan_pembelian_id}.`,
        400
      );
    }
    const prev = addingByPrItem.get(c.prItemId) ?? 0n;
    addingByPrItem.set(c.prItemId, prev + parseDecimalToCentsBigInt(c.qty));
  }

  for (const [prItemId, addCents] of addingByPrItem.entries()) {
    const prItem = prItemById.get(prItemId)!;
    const reqCents = parseDecimalToCentsBigInt(String(prItem.quantity_requested));
    const curConvCents = parseDecimalToCentsBigInt(
      String(prItem.quantity_converted)
    );
    const nextConvCents = curConvCents + addCents;
    if (nextConvCents > reqCents) {
      const pr = prById.get(Number(prItem.permintaan_pembelian_id));
      throw new PesananPembelianError(
        `Jumlah konversi melebihi sisa kuota pada PR ${pr?.document_number ?? prItem.permintaan_pembelian_id}.`,
        409
      );
    }

    await tx
      .update(permintaanPembelianItems)
      .set({ quantityConverted: formatCentsBigIntToDecimal(nextConvCents) })
      .where(eq(permintaanPembelianItems.id, prItemId));
  }

  await tx.insert(prPoConversions).values(
    allConvs.map((c) => ({
      permintaanPembelianItemId: c.prItemId,
      pesananPembelianItemId: c.poItemId,
      quantityConverted: c.qty,
    }))
  );

  await recalculatePrStatusesInTx(tx, uniquePrIds);
}

async function validatePoReferencesInTx(
  tx: Pick<AppDatabase, "select">,
  input: PesananPembelianCreateInput
): Promise<{ supplierPaymentTermsDays: number | null }> {
  const [sup] = await tx
    .select({
      id: pemasok.id,
      isArchived: pemasok.isArchived,
      paymentTermsDays: pemasok.paymentTermsDays,
    })
    .from(pemasok)
    .where(eq(pemasok.id, input.pemasokId))
    .limit(1);
  if (!sup) {
    throw new PesananPembelianError("Pemasok tidak ditemukan.", 404);
  }
  if (sup.isArchived) {
    throw new PesananPembelianError("Pemasok sudah diarsipkan.", 409);
  }

  const [wh] = await tx
    .select({ id: gudang.id, isArchived: gudang.isArchived })
    .from(gudang)
    .where(eq(gudang.id, input.gudangId))
    .limit(1);
  if (!wh) {
    throw new PesananPembelianError("Gudang tujuan tidak ditemukan.", 404);
  }
  if (wh.isArchived) {
    throw new PesananPembelianError("Gudang tujuan sudah diarsipkan.", 409);
  }

  const barangIds = Array.from(new Set(input.items.map((i) => i.barangId)));
  const barangRows = await tx
    .select({ id: barang.id, isArchived: barang.isArchived })
    .from(barang)
    .where(inArray(barang.id, barangIds));
  const barangMap = new Map(barangRows.map((b) => [b.id, b]));
  for (const item of input.items) {
    const found = barangMap.get(item.barangId);
    if (!found) {
      throw new PesananPembelianError(
        `Barang ID ${item.barangId} tidak ditemukan.`,
        404
      );
    }
    if (found.isArchived) {
      throw new PesananPembelianError(
        "Barang yang diarsipkan tidak dapat dimasukkan ke Pesanan Pembelian.",
        409
      );
    }
  }

  return { supplierPaymentTermsDays: sup.paymentTermsDays };
}

export async function createPesananPembelian(
  input: PesananPembelianCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView> {
  const poId = await db.transaction(async (tx) => {
    const [{ supplierPaymentTermsDays }, settings] = await Promise.all([
      validatePoReferencesInTx(tx, input),
      getPembelianSettings(tx),
    ]);

    const ppnRaw =
      input.ppnPercent !== undefined
        ? input.ppnPercent
        : String(settings.defaultPpnPercent);
    const paymentTermsDays =
      input.paymentTermsDays !== undefined
        ? input.paymentTermsDays
        : (supplierPaymentTermsDays ?? settings.defaultPaymentTermsDays);

    const computed = computeAndValidatePoLines(input.items, ppnRaw);
    const { documentNumber } = await generateDocumentNumber(tx, "PO");
    const now = new Date();

    const [header] = await tx
      .insert(pesananPembelian)
      .values({
        documentNumber,
        pemasokId: input.pemasokId,
        gudangId: input.gudangId,
        poDate: input.poDate ?? now,
        expectedDate: input.expectedDate,
        paymentTermsDays,
        ppnPercent: computed.ppnPercent,
        subtotalNet: computed.subtotalNet,
        ppnAmount: computed.ppnAmount,
        grandTotal: computed.grandTotal,
        notes: input.notes ?? null,
        status: "DRAFT",
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: pesananPembelian.id });

    const insertedLines = await tx
      .insert(pesananPembelianItems)
      .values(
        computed.lines.map((l) => ({
          pesananPembelianId: header!.id,
          barangId: l.barangId,
          quantityOrdered: l.quantityOrdered,
          quantityReceived: "0.00",
          quantityReturned: "0.00",
          unitPrice: l.unitPrice,
          discountType: l.discountType,
          discountValue: l.discountValue,
          netUnitPrice: l.netUnitPrice,
          lineSubtotalNet: l.lineSubtotalNet,
          notes: l.notes,
        }))
      )
      .returning({ id: pesananPembelianItems.id });

    await applyPrConversionsInTx(
      tx,
      input.gudangId,
      insertedLines.map((row, idx) => ({
        poItemId: row.id,
        barangId: computed.lines[idx]!.barangId,
        prConversions: computed.lines[idx]!.prConversions,
      }))
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PO_CREATE",
        details: `Membuat draft Pesanan Pembelian ${documentNumber} (${computed.lines.length} baris, Total Rp ${computed.grandTotal}).`,
      },
      tx
    );

    return header!.id;
  });

  const detail = await getPesananPembelianById(poId, db);
  if (!detail) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function updatePesananPembelian(
  id: number,
  input: PesananPembelianCreateInput,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PoStatus;
    }>(sql`
      SELECT id, document_number, status
      FROM pesanan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "DRAFT" && current.status !== "DITOLAK") {
      throw new PesananPembelianError(
        "Hanya Pesanan Pembelian berstatus Draft atau Ditolak yang dapat diubah.",
        409
      );
    }

    const [{ supplierPaymentTermsDays }, settings] = await Promise.all([
      validatePoReferencesInTx(tx, input),
      getPembelianSettings(tx),
    ]);

    const ppnRaw =
      input.ppnPercent !== undefined
        ? input.ppnPercent
        : String(settings.defaultPpnPercent);
    const paymentTermsDays =
      input.paymentTermsDays !== undefined
        ? input.paymentTermsDays
        : (supplierPaymentTermsDays ?? settings.defaultPaymentTermsDays);

    const computed = computeAndValidatePoLines(input.items, ppnRaw);

    // Restore any prior PR conversions before replacing lines so quotas stay exact
    await restorePrConversionsForPoInTx(tx, id);

    const now = new Date();
    await tx
      .update(pesananPembelian)
      .set({
        pemasokId: input.pemasokId,
        gudangId: input.gudangId,
        poDate: input.poDate ?? now,
        expectedDate: input.expectedDate,
        paymentTermsDays,
        ppnPercent: computed.ppnPercent,
        subtotalNet: computed.subtotalNet,
        ppnAmount: computed.ppnAmount,
        grandTotal: computed.grandTotal,
        notes: input.notes ?? null,
        updatedAt: now,
      })
      .where(eq(pesananPembelian.id, id));

    await tx
      .delete(pesananPembelianItems)
      .where(eq(pesananPembelianItems.pesananPembelianId, id));

    const insertedLines = await tx
      .insert(pesananPembelianItems)
      .values(
        computed.lines.map((l) => ({
          pesananPembelianId: id,
          barangId: l.barangId,
          quantityOrdered: l.quantityOrdered,
          quantityReceived: "0.00",
          quantityReturned: "0.00",
          unitPrice: l.unitPrice,
          discountType: l.discountType,
          discountValue: l.discountValue,
          netUnitPrice: l.netUnitPrice,
          lineSubtotalNet: l.lineSubtotalNet,
          notes: l.notes,
        }))
      )
      .returning({ id: pesananPembelianItems.id });

    await applyPrConversionsInTx(
      tx,
      input.gudangId,
      insertedLines.map((row, idx) => ({
        poItemId: row.id,
        barangId: computed.lines[idx]!.barangId,
        prConversions: computed.lines[idx]!.prConversions,
      }))
    );

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PO_UPDATE",
        details: `Memperbarui Pesanan Pembelian ${current.document_number} (Total Rp ${computed.grandTotal}).`,
      },
      tx
    );
  });

  const detail = await getPesananPembelianById(id, db);
  if (!detail) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function submitPesananPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      gudang_id: number;
      grand_total: string;
      status: PoStatus;
      revision_count: number;
    }>(sql`
      SELECT id, document_number, gudang_id, grand_total, status, revision_count
      FROM pesanan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "DRAFT" && current.status !== "DITOLAK") {
      throw new PesananPembelianError(
        "Hanya Pesanan Pembelian berstatus Draft atau Ditolak yang dapat diajukan.",
        409
      );
    }

    const archivedCheck = await tx.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
      FROM pesanan_pembelian_items poi
      INNER JOIN barang b ON b.id = poi.barang_id
      WHERE poi.pesanan_pembelian_id = ${id}
        AND b.is_archived = true
    `);
    if (Number(archivedCheck.rows[0]?.count ?? 0) > 0) {
      throw new PesananPembelianError(
        "Terdapat barang yang sudah diarsipkan pada Pesanan Pembelian ini.",
        409
      );
    }

    const settings = await getPembelianSettings(tx);
    const grandTotalCents = parseDecimalToCentsBigInt(
      String(current.grand_total)
    );
    const thresholdCents = parseDecimalToCentsBigInt(
      String(settings.poApprovalThresholdIdr)
    );
    const needsApproval =
      settings.requirePoApproval && grandTotalCents >= thresholdCents;

    const now = new Date();
    const wasRejected = current.status === "DITOLAK";
    const nextRevision = wasRejected
      ? Number(current.revision_count) + 1
      : Number(current.revision_count);

    if (needsApproval) {
      await tx
        .update(pesananPembelian)
        .set({
          status: "MENUNGGU_PERSETUJUAN",
          submittedBy: actor.id,
          submittedAt: now,
          rejectedReason: null,
          revisionCount: nextRevision,
          updatedAt: now,
        })
        .where(eq(pesananPembelian.id, id));

      await createApprovalRequestInTx(tx, {
        documentType: "PO",
        documentId: id,
        documentNumber: current.document_number,
        submittedBy: actor.id,
        gudangId: current.gudang_id,
        summaryAmountIdr: String(current.grand_total),
        note,
        isResubmission: wasRejected,
      });

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "PO_SUBMIT",
          details: `Mengajukan Pesanan Pembelian ${current.document_number} untuk persetujuan (Total Rp ${current.grand_total}).`,
        },
        tx
      );
    } else {
      await tx
        .update(pesananPembelian)
        .set({
          status: "DITERBITKAN",
          submittedBy: actor.id,
          submittedAt: now,
          approvedBy: actor.id,
          approvedAt: now,
          issuedAt: now,
          rejectedReason: null,
          revisionCount: nextRevision,
          updatedAt: now,
        })
        .where(eq(pesananPembelian.id, id));

      await recordAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          action: "PO_ISSUE_DIRECT",
          details: `Menerbitkan langsung Pesanan Pembelian ${current.document_number} tanpa antrean persetujuan.`,
        },
        tx
      );
    }
  });

  const detail = await getPesananPembelianById(id, db);
  if (!detail) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function withdrawPesananPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string; isSuperAdmin?: boolean },
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView> {
  await db.transaction(async (tx) => {
    // Lock persetujuan_requests before document row to match persetujuan.ts lock order (ADR-0002)
    await withdrawActiveApprovalInTx(tx, {
      documentType: "PO",
      documentId: id,
      actor,
      note,
    });

    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PoStatus;
    }>(sql`
      SELECT id, document_number, status
      FROM pesanan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "MENUNGGU_PERSETUJUAN") {
      throw new PesananPembelianError(
        "Hanya Pesanan Pembelian berstatus Menunggu Persetujuan yang dapat ditarik kembali.",
        409
      );
    }

    await tx
      .update(pesananPembelian)
      .set({
        status: "DRAFT",
        updatedAt: new Date(),
      })
      .where(eq(pesananPembelian.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PO_WITHDRAW",
        details: `Menarik kembali Pesanan Pembelian ${current.document_number} ke Draft.`,
      },
      tx
    );
  });

  const detail = await getPesananPembelianById(id, db);
  if (!detail) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function cancelPesananPembelian(
  id: number,
  note: string | null,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PoStatus;
    }>(sql`
      SELECT id, document_number, status
      FROM pesanan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
    }

    const cancellable: PoStatus[] = [
      "DRAFT",
      "MENUNGGU_PERSETUJUAN",
      "DITOLAK",
      "DITERBITKAN",
    ];
    if (!cancellable.includes(current.status)) {
      throw new PesananPembelianError(
        "Pesanan Pembelian yang sudah diterima sebagian, selesai, atau dibatalkan tidak dapat dibatalkan.",
        409
      );
    }

    const [postedInb, receivedCheck] = await Promise.all([
      tx
        .select({ count: sql<number>`count(*)::int` })
        .from(barangMasuk)
        .where(
          and(
            eq(barangMasuk.pesananPembelianId, id),
            eq(barangMasuk.status, "TERPOSTING")
          )
        ),
      tx.execute<{ total_recv: string }>(sql`
        SELECT COALESCE(SUM(quantity_received), 0)::text AS total_recv
        FROM pesanan_pembelian_items
        WHERE pesanan_pembelian_id = ${id}
      `),
    ]);

    if (
      Number(postedInb[0]?.count ?? 0) > 0 ||
      parseDecimalToCentsBigInt(receivedCheck.rows[0]?.total_recv ?? "0") > 0n
    ) {
      throw new PesananPembelianError(
        "Pesanan Pembelian tidak dapat dibatalkan karena sudah memiliki penerimaan Barang Masuk terposting.",
        409
      );
    }

    const now = new Date();

    // If pending approval, close active approval request cleanly
    if (current.status === "MENUNGGU_PERSETUJUAN") {
      const activeReqs = await tx.execute<{
        id: number;
        document_number: string;
        domain: string;
        cycle_number: number;
      }>(sql`
        SELECT id, document_number, domain, cycle_number
        FROM persetujuan_requests
        WHERE document_type = 'PO'
          AND document_id = ${id}
          AND status = 'MENUNGGU'
        FOR UPDATE
      `);

      for (const req of activeReqs.rows) {
        await tx
          .update(persetujuanRequests)
          .set({
            status: "DITARIK_KEMBALI",
            decidedBy: actor.id,
            decidedAt: now,
            decisionNote: note ?? "PO dibatalkan",
            updatedAt: now,
          })
          .where(eq(persetujuanRequests.id, req.id));

        await tx.insert(persetujuanHistory).values({
          requestId: req.id,
          documentType: "PO",
          documentId: id,
          documentNumber: req.document_number,
          domain: req.domain,
          cycleNumber: req.cycle_number,
          action: "DITARIK_KEMBALI",
          actorId: actor.id,
          note: note ?? "PO dibatalkan",
          createdAt: now,
        });
      }
    }

    // Restore PR conversion quotas and recalculate PR statuses atomically
    await restorePrConversionsForPoInTx(tx, id);

    await tx
      .update(pesananPembelian)
      .set({
        status: "DIBATALKAN",
        cancelledBy: actor.id,
        cancelledAt: now,
        cancelNote: note ?? null,
        updatedAt: now,
      })
      .where(eq(pesananPembelian.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PO_CANCEL",
        details: `Membatalkan Pesanan Pembelian ${current.document_number}${note ? `. Alasan: ${note}` : ""}`,
      },
      tx
    );
  });

  const detail = await getPesananPembelianById(id, db);
  if (!detail) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

export async function shortClosePesananPembelian(
  id: number,
  note: string,
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView> {
  const trimmedNote = note.trim();
  if (!trimmedNote) {
    throw new PesananPembelianError("Catatan Tutup PO wajib diisi.", 400);
  }

  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_number: string;
      status: PoStatus;
      is_short_closed: boolean;
    }>(sql`
      SELECT id, document_number, status, is_short_closed
      FROM pesanan_pembelian
      WHERE id = ${id}
      FOR UPDATE
    `);

    const current = lockRes.rows[0];
    if (!current) {
      throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
    }
    if (current.status !== "DITERIMA_SEBAGIAN") {
      throw new PesananPembelianError(
        "Tutup PO (Short-Close) hanya dapat dilakukan pada PO berstatus Diterima Sebagian.",
        409
      );
    }

    const now = new Date();
    await tx
      .update(pesananPembelian)
      .set({
        status: "SELESAI",
        isShortClosed: true,
        shortCloseNote: trimmedNote,
        shortClosedBy: actor.id,
        shortClosedAt: now,
        updatedAt: now,
      })
      .where(eq(pesananPembelian.id, id));

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PO_SHORT_CLOSE",
        details: `Menutup PO (Short-Close) ${current.document_number}. Catatan: ${trimmedNote}`,
      },
      tx
    );
  });

  const detail = await getPesananPembelianById(id, db);
  if (!detail) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  return detail;
}

/**
 * Called by src/lib/persetujuan.ts inside the atomic approval transaction.
 */
export async function approvePesananPembelianInTx(
  tx: ApprovalTx,
  poId: number,
  actor: { id: number; username: string }
): Promise<void> {
  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    status: PoStatus;
  }>(sql`
    SELECT id, document_number, status
    FROM pesanan_pembelian
    WHERE id = ${poId}
    FOR UPDATE
  `);

  const current = lockRes.rows[0];
  if (!current) {
    throw new PesananPembelianError("Pesanan Pembelian tidak ditemukan.", 404);
  }
  if (current.status !== "MENUNGGU_PERSETUJUAN") {
    throw new PesananPembelianError(
      "Pesanan Pembelian tidak berada dalam status Menunggu Persetujuan.",
      409
    );
  }

  const archivedCheck = await tx.execute<{ count: number }>(sql`
    SELECT COUNT(*)::int AS count
    FROM pesanan_pembelian_items poi
    INNER JOIN barang b ON b.id = poi.barang_id
    WHERE poi.pesanan_pembelian_id = ${poId}
      AND b.is_archived = true
  `);
  if (Number(archivedCheck.rows[0]?.count ?? 0) > 0) {
    throw new PesananPembelianError(
      "Persetujuan gagal karena terdapat barang yang sudah diarsipkan pada PO ini.",
      409
    );
  }

  const now = new Date();
  await tx
    .update(pesananPembelian)
    .set({
      status: "DITERBITKAN",
      approvedBy: actor.id,
      approvedAt: now,
      issuedAt: now,
      updatedAt: now,
    })
    .where(eq(pesananPembelian.id, poId));
}

export async function getPesananPembelianById(
  id: number,
  db: AppDatabase = getDb()
): Promise<PesananPembelianDetailView | null> {
  const [row] = await db
    .select({
      id: pesananPembelian.id,
      documentNumber: pesananPembelian.documentNumber,
      pemasokId: pesananPembelian.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      pemasokContactPerson: pemasok.contactPerson,
      pemasokPhone: pemasok.phone,
      pemasokEmail: pemasok.email,
      pemasokAddress: pemasok.address,
      pemasokNpwp: pemasok.npwp,
      gudangId: pesananPembelian.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      poDate: pesananPembelian.poDate,
      expectedDate: pesananPembelian.expectedDate,
      paymentTermsDays: pesananPembelian.paymentTermsDays,
      ppnPercent: pesananPembelian.ppnPercent,
      subtotalNet: pesananPembelian.subtotalNet,
      ppnAmount: pesananPembelian.ppnAmount,
      grandTotal: pesananPembelian.grandTotal,
      notes: pesananPembelian.notes,
      status: pesananPembelian.status,
      isShortClosed: pesananPembelian.isShortClosed,
      shortCloseNote: pesananPembelian.shortCloseNote,
      shortClosedBy: pesananPembelian.shortClosedBy,
      shortClosedAt: pesananPembelian.shortClosedAt,
      createdBy: pesananPembelian.createdBy,
      createdByUsername: users.username,
      submittedBy: pesananPembelian.submittedBy,
      submittedAt: pesananPembelian.submittedAt,
      approvedBy: pesananPembelian.approvedBy,
      approvedAt: pesananPembelian.approvedAt,
      issuedAt: pesananPembelian.issuedAt,
      cancelledBy: pesananPembelian.cancelledBy,
      cancelledAt: pesananPembelian.cancelledAt,
      cancelNote: pesananPembelian.cancelNote,
      rejectedReason: pesananPembelian.rejectedReason,
      revisionCount: pesananPembelian.revisionCount,
      createdAt: pesananPembelian.createdAt,
      updatedAt: pesananPembelian.updatedAt,
    })
    .from(pesananPembelian)
    .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
    .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
    .innerJoin(users, eq(pesananPembelian.createdBy, users.id))
    .where(eq(pesananPembelian.id, id))
    .limit(1);

  if (!row) return null;

  const [lineRows, linkedInbRows] = await Promise.all([
    db
      .select({
        id: pesananPembelianItems.id,
        barangId: pesananPembelianItems.barangId,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        quantityOrdered: pesananPembelianItems.quantityOrdered,
        quantityReceived: pesananPembelianItems.quantityReceived,
        quantityReturned: pesananPembelianItems.quantityReturned,
        unitPrice: pesananPembelianItems.unitPrice,
        discountType: pesananPembelianItems.discountType,
        discountValue: pesananPembelianItems.discountValue,
        netUnitPrice: pesananPembelianItems.netUnitPrice,
        lineSubtotalNet: pesananPembelianItems.lineSubtotalNet,
        notes: pesananPembelianItems.notes,
      })
      .from(pesananPembelianItems)
      .innerJoin(barang, eq(pesananPembelianItems.barangId, barang.id))
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(pesananPembelianItems.pesananPembelianId, id))
      .orderBy(asc(pesananPembelianItems.id)),
    db
      .select({
        id: barangMasuk.id,
        documentNumber: barangMasuk.documentNumber,
        receivedAt: barangMasuk.receivedAt,
        status: barangMasuk.status,
        totalQuantity: sql<string>`(SELECT COALESCE(SUM(bmi.quantity), 0)::numeric(12, 2)::text FROM barang_masuk_items bmi WHERE bmi.barang_masuk_id = ${barangMasuk.id})`,
        totalValue: sql<string>`(SELECT COALESCE(SUM(bmi.subtotal), 0)::numeric(18, 2)::text FROM barang_masuk_items bmi WHERE bmi.barang_masuk_id = ${barangMasuk.id})`,
      })
      .from(barangMasuk)
      .where(eq(barangMasuk.pesananPembelianId, id))
      .orderBy(desc(barangMasuk.receivedAt), desc(barangMasuk.id)),
  ]);

  const poItemIds = lineRows.map((l) => l.id);
  const convRows =
    poItemIds.length > 0
      ? await db
          .select({
            poItemId: prPoConversions.pesananPembelianItemId,
            prItemId: prPoConversions.permintaanPembelianItemId,
            quantityConverted: prPoConversions.quantityConverted,
            prId: permintaanPembelian.id,
            prDocumentNumber: permintaanPembelian.documentNumber,
          })
          .from(prPoConversions)
          .innerJoin(
            permintaanPembelianItems,
            eq(
              prPoConversions.permintaanPembelianItemId,
              permintaanPembelianItems.id
            )
          )
          .innerJoin(
            permintaanPembelian,
            eq(
              permintaanPembelianItems.permintaanPembelianId,
              permintaanPembelian.id
            )
          )
          .where(inArray(prPoConversions.pesananPembelianItemId, poItemIds))
          .orderBy(asc(prPoConversions.id))
      : [];

  const convByPoItem = new Map<
    number,
    Array<{
      prId: number;
      prDocumentNumber: string;
      prItemId: number;
      quantityConverted: string;
    }>
  >();
  for (const c of convRows) {
    const arr = convByPoItem.get(c.poItemId) ?? [];
    arr.push({
      prId: c.prId,
      prDocumentNumber: c.prDocumentNumber,
      prItemId: c.prItemId,
      quantityConverted: String(c.quantityConverted),
    });
    convByPoItem.set(c.poItemId, arr);
  }

  return {
    id: row.id,
    documentNumber: row.documentNumber,
    pemasokId: row.pemasokId,
    pemasokKode: row.pemasokKode,
    pemasokNama: row.pemasokNama,
    pemasokContactPerson: row.pemasokContactPerson,
    pemasokPhone: row.pemasokPhone,
    pemasokEmail: row.pemasokEmail,
    pemasokAddress: row.pemasokAddress,
    pemasokNpwp: row.pemasokNpwp,
    gudangId: row.gudangId,
    gudangKode: row.gudangKode,
    gudangNama: row.gudangNama,
    poDate: row.poDate.toISOString(),
    expectedDate: row.expectedDate.toISOString(),
    paymentTermsDays: row.paymentTermsDays,
    ppnPercent: String(row.ppnPercent),
    subtotalNet: String(row.subtotalNet),
    ppnAmount: String(row.ppnAmount),
    grandTotal: String(row.grandTotal),
    notes: row.notes,
    status: row.status as PoStatus,
    isShortClosed: row.isShortClosed,
    shortCloseNote: row.shortCloseNote,
    shortClosedBy: row.shortClosedBy,
    shortClosedAt: row.shortClosedAt ? row.shortClosedAt.toISOString() : null,
    createdBy: row.createdBy,
    createdByUsername: row.createdByUsername,
    submittedBy: row.submittedBy,
    submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    issuedAt: row.issuedAt ? row.issuedAt.toISOString() : null,
    cancelledBy: row.cancelledBy,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelNote: row.cancelNote,
    rejectedReason: row.rejectedReason,
    revisionCount: row.revisionCount,
    hasPostedBarangMasuk: linkedInbRows.some((r) => r.status === "TERPOSTING"),
    linkedReceipts: linkedInbRows.map((r) => ({
      id: r.id,
      documentNumber: r.documentNumber,
      receivedAt: r.receivedAt.toISOString(),
      status: r.status,
      totalQuantity: String(r.totalQuantity ?? "0.00"),
      totalValue: String(r.totalValue ?? "0.00"),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: lineRows.map((l) => {
      const ord = parseDecimalToCentsBigInt(String(l.quantityOrdered));
      const rec = parseDecimalToCentsBigInt(String(l.quantityReceived));
      const rem = ord > rec ? ord - rec : 0n;
      return {
        id: l.id,
        barangId: l.barangId,
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityOrdered: String(l.quantityOrdered),
        quantityReceived: String(l.quantityReceived),
        quantityReturned: String(l.quantityReturned),
        quantityRemaining: formatCentsBigIntToDecimal(rem),
        unitPrice: String(l.unitPrice),
        discountType: l.discountType as PoDiscountType,
        discountValue: String(l.discountValue),
        netUnitPrice: String(l.netUnitPrice),
        lineSubtotalNet: String(l.lineSubtotalNet),
        notes: l.notes,
        prSources: convByPoItem.get(l.id) ?? [],
      };
    }),
  };
}

export interface ListPesananPembelianFilters {
  q?: string;
  status?: string;
  pemasokId?: number;
  gudangId?: number;
  receivableOnly?: boolean;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export async function listPesananPembelian(
  filters: ListPesananPembelianFilters,
  db: AppDatabase = getDb()
): Promise<{
  items: PesananPembelianListItem[];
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
        ilike(pesananPembelian.documentNumber, pattern),
        ilike(pemasok.namaPemasok, pattern),
        ilike(gudang.namaGudang, pattern),
        ilike(pesananPembelian.notes, pattern)
      )!
    );
  }
  if (filters.receivableOnly) {
    conditions.push(
      inArray(pesananPembelian.status, ["DITERBITKAN", "DITERIMA_SEBAGIAN"])
    );
    conditions.push(eq(pesananPembelian.isShortClosed, false));
  } else if (
    filters.status &&
    (PO_STATUSES as readonly string[]).includes(filters.status)
  ) {
    conditions.push(eq(pesananPembelian.status, filters.status));
  }
  if (filters.pemasokId) {
    conditions.push(eq(pesananPembelian.pemasokId, filters.pemasokId));
  }
  if (filters.gudangId) {
    conditions.push(eq(pesananPembelian.gudangId, filters.gudangId));
  }
  const fromDate = parseDateStart(filters.from);
  if (fromDate) {
    conditions.push(gte(pesananPembelian.poDate, fromDate));
  }
  const toDate = parseDateEnd(filters.to);
  if (toDate) {
    conditions.push(lte(pesananPembelian.poDate, toDate));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(pesananPembelian)
    .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
    .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
    .where(whereClause);

  const total = Number(totalRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      id: pesananPembelian.id,
      documentNumber: pesananPembelian.documentNumber,
      pemasokId: pesananPembelian.pemasokId,
      pemasokKode: pemasok.kodePemasok,
      pemasokNama: pemasok.namaPemasok,
      gudangId: pesananPembelian.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
      poDate: pesananPembelian.poDate,
      expectedDate: pesananPembelian.expectedDate,
      status: pesananPembelian.status,
      isShortClosed: pesananPembelian.isShortClosed,
      subtotalNet: pesananPembelian.subtotalNet,
      ppnAmount: pesananPembelian.ppnAmount,
      grandTotal: pesananPembelian.grandTotal,
      createdByUsername: users.username,
      createdAt: pesananPembelian.createdAt,
    })
    .from(pesananPembelian)
    .innerJoin(pemasok, eq(pesananPembelian.pemasokId, pemasok.id))
    .innerJoin(gudang, eq(pesananPembelian.gudangId, gudang.id))
    .innerJoin(users, eq(pesananPembelian.createdBy, users.id))
    .where(whereClause)
    .orderBy(desc(pesananPembelian.poDate), desc(pesananPembelian.id))
    .limit(pageSize)
    .offset(offset);

  const ids = rows.map((r) => r.id);
  const countRows =
    ids.length > 0
      ? await db
          .select({
            poId: pesananPembelianItems.pesananPembelianId,
            count: sql<number>`count(*)::int`,
          })
          .from(pesananPembelianItems)
          .where(inArray(pesananPembelianItems.pesananPembelianId, ids))
          .groupBy(pesananPembelianItems.pesananPembelianId)
      : [];
  const countByPo = new Map(countRows.map((c) => [c.poId, Number(c.count)]));

  const items: PesananPembelianListItem[] = rows.map((r) => ({
    id: r.id,
    documentNumber: r.documentNumber,
    pemasokId: r.pemasokId,
    pemasokKode: r.pemasokKode,
    pemasokNama: r.pemasokNama,
    gudangId: r.gudangId,
    gudangKode: r.gudangKode,
    gudangNama: r.gudangNama,
    poDate: r.poDate.toISOString(),
    expectedDate: r.expectedDate.toISOString(),
    status: r.status as PoStatus,
    isShortClosed: r.isShortClosed,
    itemCount: countByPo.get(r.id) ?? 0,
    subtotalNet: String(r.subtotalNet),
    ppnAmount: String(r.ppnAmount),
    grandTotal: String(r.grandTotal),
    createdByUsername: r.createdByUsername,
    createdAt: r.createdAt.toISOString(),
  }));

  return { items, total, page, pageSize, totalPages };
}
