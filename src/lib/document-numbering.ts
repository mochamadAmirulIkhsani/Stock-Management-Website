import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import { documentNumberingConfig, systemSettings } from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import {
  ALL_DOC_TYPES,
  computePeriodKey,
  DEFAULT_DOCUMENT_NUMBERING_CONFIGS,
  DOC_TYPE_METADATA,
  formatDocumentNumber,
  isOperationalDocType,
  NUMBERING_DATE_TOKENS,
  NUMBERING_RESET_CADENCES,
  NUMBERING_SEPARATORS,
  validateDateTokenResetCadence,
  type DocumentNumberingConfigView,
  type DocumentNumberingRule,
  type DocumentNumberingType,
  type NumberingDateToken,
  type NumberingResetCadence,
  type NumberingSeparator,
} from "@/lib/document-numbering-constants";
import {
  buildSettingsDiffMetadata,
  DEFAULT_UMUM_SETTINGS,
} from "@/lib/system-settings";

export type DbOrTx = Pick<AppDatabase, "select" | "insert" | "update" | "execute">;

export class DocumentNumberingError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DocumentNumberingError";
    this.status = status;
  }
}

export const numberingConfigItemSchema = z
  .object({
    docType: z.enum(ALL_DOC_TYPES, {
      errorMap: () => ({ message: "Jenis dokumen tidak valid." }),
    }),
    prefix: z
      .string({ required_error: "Prefix wajib diisi." })
      .trim()
      .toUpperCase()
      .min(2, "Prefix minimal 2 karakter.")
      .max(12, "Prefix maksimal 12 karakter.")
      .regex(
        /^[A-Z0-9]+$/,
        "Prefix hanya boleh mengandung huruf kapital dan angka (A-Z, 0-9)."
      ),
    separator: z.enum(NUMBERING_SEPARATORS, {
      errorMap: () => ({ message: "Pemisah hanya boleh '-' atau '/'." }),
    }),
    dateToken: z.enum(NUMBERING_DATE_TOKENS, {
      errorMap: () => ({ message: "Token tanggal tidak valid." }),
    }),
    seqPadding: z
      .number({ invalid_type_error: "Panjang digit urutan harus angka." })
      .int("Panjang digit urutan harus bilangan bulat.")
      .min(3, "Panjang digit urutan minimal 3.")
      .max(6, "Panjang digit urutan maksimal 6."),
    resetCadence: z.enum(NUMBERING_RESET_CADENCES, {
      errorMap: () => ({ message: "Periode reset tidak valid." }),
    }),
  })
  .superRefine((val, ctx) => {
    const pairError = validateDateTokenResetCadence(
      val.dateToken,
      val.resetCadence
    );
    if (pairError) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: pairError,
        path: ["resetCadence"],
      });
    }
  });

export const updateNumberingConfigSchema = z.object({
  items: z
    .array(numberingConfigItemSchema)
    .min(1, "Minimal satu aturan penomoran harus dikirim.")
    .max(ALL_DOC_TYPES.length, "Jumlah aturan penomoran melebihi batas."),
});

export type NumberingConfigItemInput = z.infer<typeof numberingConfigItemSchema>;

async function resolveConfiguredTimezone(txOrDb: DbOrTx): Promise<string> {
  const [row] = await txOrDb
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "umum"))
    .limit(1);

  if (
    row &&
    typeof row.value === "object" &&
    row.value !== null &&
    "timezone" in row.value &&
    typeof (row.value as { timezone?: unknown }).timezone === "string"
  ) {
    return (row.value as { timezone: string }).timezone;
  }

  return DEFAULT_UMUM_SETTINGS.timezone;
}

function getDefaultRule(docType: DocumentNumberingType): DocumentNumberingRule {
  const found = DEFAULT_DOCUMENT_NUMBERING_CONFIGS.find(
    (item) => item.docType === docType
  );
  if (!found) {
    throw new DocumentNumberingError(
      `Konfigurasi penomoran untuk ${docType} tidak ditemukan.`,
      400
    );
  }
  return found;
}

export async function getDocumentNumberingConfigs(
  db: AppDatabase = getDb(),
  now = new Date()
): Promise<{ items: DocumentNumberingConfigView[]; timezone: string }> {
  const [rows, timezone] = await Promise.all([
    db.select().from(documentNumberingConfig),
    resolveConfiguredTimezone(db),
  ]);

  const byType = new Map(rows.map((r) => [r.docType, r]));

  const items: DocumentNumberingConfigView[] = ALL_DOC_TYPES.map((docType) => {
    const meta = DOC_TYPE_METADATA[docType];
    const fallback = getDefaultRule(docType);
    const existing = byType.get(docType);

    const rule: DocumentNumberingRule = existing
      ? {
          docType,
          prefix: existing.prefix,
          separator: existing.separator as NumberingSeparator,
          dateToken: existing.dateToken as NumberingDateToken,
          seqPadding: existing.seqPadding,
          resetCadence: existing.resetCadence as NumberingResetCadence,
          allowManual: existing.allowManual,
        }
      : fallback;

    return {
      ...rule,
      label: meta.label,
      category: meta.category,
      preview: formatDocumentNumber(rule, 1, now, timezone),
      updatedAt: existing?.updatedAt ? existing.updatedAt.toISOString() : null,
    };
  });

  return { items, timezone };
}

export async function updateDocumentNumberingConfigs(
  updates: readonly NumberingConfigItemInput[],
  actor: { id: number; username: string },
  db: AppDatabase = getDb()
): Promise<{ items: DocumentNumberingConfigView[]; timezone: string }> {
  // Reject duplicate docTypes in the payload itself
  const seenDocTypes = new Set<string>();
  for (const item of updates) {
    if (seenDocTypes.has(item.docType)) {
      throw new DocumentNumberingError(
        `Duplikasi jenis dokumen '${item.docType}' dalam permintaan.`,
        400
      );
    }
    seenDocTypes.add(item.docType);
  }

  await db.transaction(async (tx) => {
    const existingRows = await tx.select().from(documentNumberingConfig);
    const currentByType = new Map<DocumentNumberingType, DocumentNumberingRule>();

    for (const def of DEFAULT_DOCUMENT_NUMBERING_CONFIGS) {
      currentByType.set(def.docType, { ...def });
    }
    for (const row of existingRows) {
      const dt = row.docType as DocumentNumberingType;
      if (DOC_TYPE_METADATA[dt]) {
        currentByType.set(dt, {
          docType: dt,
          prefix: row.prefix,
          separator: row.separator as NumberingSeparator,
          dateToken: row.dateToken as NumberingDateToken,
          seqPadding: row.seqPadding,
          resetCadence: row.resetCadence as NumberingResetCadence,
          allowManual: row.allowManual,
        });
      }
    }

    // Merge updates prospectively to validate operational prefix uniqueness across all 8 operational types
    const mergedByType = new Map(currentByType);
    for (const item of updates) {
      const meta = DOC_TYPE_METADATA[item.docType];
      mergedByType.set(item.docType, {
        docType: item.docType,
        prefix: item.prefix,
        separator: item.separator,
        dateToken: item.dateToken,
        seqPadding: item.seqPadding,
        resetCadence: item.resetCadence,
        allowManual: meta.allowManual,
      });
    }

    const operationalPrefixes = new Map<string, DocumentNumberingType>();
    for (const [docType, rule] of mergedByType.entries()) {
      if (!isOperationalDocType(docType)) continue;
      const key = rule.prefix.trim().toUpperCase();
      const conflict = operationalPrefixes.get(key);
      if (conflict) {
        throw new DocumentNumberingError(
          `Prefix '${key}' duplikat antara dokumen ${conflict} dan ${docType}. Setiap dokumen operasional harus memiliki prefix unik.`,
          400
        );
      }
      operationalPrefixes.set(key, docType);
    }

    const diffs: string[] = [];
    const beforeMap: Record<string, string> = {};
    const afterMap: Record<string, string> = {};
    const now = new Date();

    for (const item of updates) {
      const prev = currentByType.get(item.docType)!;
      const next = mergedByType.get(item.docType)!;

      const prevDesc = `${prev.prefix}|${prev.separator}|${prev.dateToken}|pad:${prev.seqPadding}|${prev.resetCadence}`;
      const nextDesc = `${next.prefix}|${next.separator}|${next.dateToken}|pad:${next.seqPadding}|${next.resetCadence}`;

      beforeMap[item.docType] = prevDesc;
      afterMap[item.docType] = nextDesc;

      if (prevDesc !== nextDesc) {
        diffs.push(`${item.docType}: ${prevDesc} -> ${nextDesc}`);
      }

      await tx
        .insert(documentNumberingConfig)
        .values({
          docType: next.docType,
          prefix: next.prefix,
          separator: next.separator,
          dateToken: next.dateToken,
          seqPadding: next.seqPadding,
          resetCadence: next.resetCadence,
          allowManual: next.allowManual,
          updatedAt: now,
          updatedBy: actor.id,
        })
        .onConflictDoUpdate({
          target: documentNumberingConfig.docType,
          set: {
            prefix: next.prefix,
            separator: next.separator,
            dateToken: next.dateToken,
            seqPadding: next.seqPadding,
            resetCadence: next.resetCadence,
            updatedAt: now,
            updatedBy: actor.id,
          },
        });
    }

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "SETTINGS_UPDATE",
        entityType: "SETTINGS",
        entityId: "penomoran_dokumen",
        metadata: buildSettingsDiffMetadata(
          "penomoran_dokumen",
          beforeMap,
          afterMap
        ),
        details:
          diffs.length > 0
            ? `Penomoran Dokumen: ${diffs.join("; ")}`
            : "Penomoran Dokumen: tidak ada perubahan",
      },
      tx
    );
  });

  return getDocumentNumberingConfigs(db);
}

export interface GeneratedDocumentNumber {
  documentNumber: string;
  periodKey: string;
  seq: number;
}

/**
 * Concurrency-safe PostgreSQL Nomor Dokumen generator.
 * Call inside the caller's transaction (`tx`) so counter increment participates
 * in the document creation transaction without collisions.
 */
export async function generateDocumentNumber(
  txOrDb: DbOrTx,
  docType: DocumentNumberingType,
  options?: { date?: Date; timezone?: string }
): Promise<GeneratedDocumentNumber> {
  const now = options?.date ?? new Date();
  const timezone =
    options?.timezone ?? (await resolveConfiguredTimezone(txOrDb));

  const [configRow] = await txOrDb
    .select()
    .from(documentNumberingConfig)
    .where(eq(documentNumberingConfig.docType, docType))
    .limit(1);

  const rule: DocumentNumberingRule = configRow
    ? {
        docType,
        prefix: configRow.prefix,
        separator: configRow.separator as NumberingSeparator,
        dateToken: configRow.dateToken as NumberingDateToken,
        seqPadding: configRow.seqPadding,
        resetCadence: configRow.resetCadence as NumberingResetCadence,
        allowManual: configRow.allowManual,
      }
    : getDefaultRule(docType);

  // Ensure config row exists so FK on document_numbering_counters succeeds even on truncated test tables
  if (!configRow) {
    await txOrDb
      .insert(documentNumberingConfig)
      .values({
        docType: rule.docType,
        prefix: rule.prefix,
        separator: rule.separator,
        dateToken: rule.dateToken,
        seqPadding: rule.seqPadding,
        resetCadence: rule.resetCadence,
        allowManual: rule.allowManual,
      })
      .onConflictDoNothing();
  }

  const periodKey = computePeriodKey(rule.resetCadence, now, timezone);

  const counterResult = await txOrDb.execute<{ last_seq: number }>(sql`
    INSERT INTO document_numbering_counters (doc_type, period_key, last_seq)
    VALUES (${docType}, ${periodKey}, 1)
    ON CONFLICT (doc_type, period_key)
    DO UPDATE SET last_seq = document_numbering_counters.last_seq + 1
    RETURNING last_seq
  `);

  const seq = Number(counterResult.rows[0]?.last_seq ?? 1);
  const documentNumber = formatDocumentNumber(rule, seq, now, timezone);

  return {
    documentNumber,
    periodKey,
    seq,
  };
}
