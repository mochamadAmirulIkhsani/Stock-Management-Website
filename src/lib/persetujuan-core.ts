import { and, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { persetujuanHistory, persetujuanRequests } from "@/db/schema";
import { notifyApprovalSubmittedInTx } from "@/lib/notifications";
import {
  getApprovalDomain,
  type ApprovalDocumentType,
} from "@/lib/persetujuan-constants";

export type ApprovalTx = Pick<
  AppDatabase,
  "select" | "insert" | "update" | "execute"
>;

export class PersetujuanError extends Error {
  readonly status: number;
  readonly conflicts?: unknown;

  constructor(message: string, status: number, conflicts?: unknown) {
    super(message);
    this.name = "PersetujuanError";
    this.status = status;
    this.conflicts = conflicts;
  }
}

export interface CreateApprovalRequestInput {
  documentType: ApprovalDocumentType;
  documentId: number;
  documentNumber: string;
  submittedBy: number;
  gudangId?: number | null;
  summaryAmountIdr?: string | null;
  note?: string | null;
  isResubmission?: boolean;
}

export async function createApprovalRequestInTx(
  tx: ApprovalTx,
  input: CreateApprovalRequestInput
): Promise<{ id: number; cycleNumber: number }> {
  const domain = getApprovalDomain(input.documentType);

  const cycleRes = await tx.execute<{ max_cycle: number | null }>(sql`
    SELECT MAX(cycle_number)::int AS max_cycle
    FROM persetujuan_requests
    WHERE document_type = ${input.documentType}
      AND document_id = ${input.documentId}
  `);
  const nextCycle = Number(cycleRes.rows[0]?.max_cycle ?? 0) + 1;
  const action =
    input.isResubmission || nextCycle > 1 ? "DIAJUKAN_ULANG" : "DIAJUKAN";
  const now = new Date();

  const [req] = await tx
    .insert(persetujuanRequests)
    .values({
      documentType: input.documentType,
      documentId: input.documentId,
      documentNumber: input.documentNumber,
      domain,
      status: "MENUNGGU",
      cycleNumber: nextCycle,
      submittedBy: input.submittedBy,
      submittedAt: now,
      summaryAmountIdr: input.summaryAmountIdr ?? null,
      gudangId: input.gudangId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: persetujuanRequests.id });

  await tx.insert(persetujuanHistory).values({
    requestId: req!.id,
    documentType: input.documentType,
    documentId: input.documentId,
    documentNumber: input.documentNumber,
    domain,
    cycleNumber: nextCycle,
    action,
    actorId: input.submittedBy,
    note: input.note ?? null,
    createdAt: now,
  });

  await notifyApprovalSubmittedInTx(tx, {
    domain,
    documentType: input.documentType,
    documentId: input.documentId,
    documentNumber: input.documentNumber,
    submittedBy: input.submittedBy,
    cycleNumber: nextCycle,
    isResubmission: action === "DIAJUKAN_ULANG",
  });

  return { id: req!.id, cycleNumber: nextCycle };
}

export async function withdrawActiveApprovalInTx(
  tx: ApprovalTx,
  params: {
    documentType: ApprovalDocumentType;
    documentId: number;
    actor: { id: number; isSuperAdmin?: boolean };
    note?: string | null;
  }
): Promise<{ requestId: number; documentNumber: string }> {
  const lockRes = await tx.execute<{
    id: number;
    document_number: string;
    domain: string;
    cycle_number: number;
    submitted_by: number;
    status: string;
  }>(sql`
    SELECT id, document_number, domain, cycle_number, submitted_by, status
    FROM persetujuan_requests
    WHERE document_type = ${params.documentType}
      AND document_id = ${params.documentId}
      AND status = 'MENUNGGU'
    FOR UPDATE
  `);

  const active = lockRes.rows[0];
  if (!active) {
    throw new PersetujuanError(
      "Tidak ada permintaan persetujuan aktif yang dapat ditarik kembali.",
      409
    );
  }

  if (active.submitted_by !== params.actor.id && !params.actor.isSuperAdmin) {
    throw new PersetujuanError(
      "Hanya pengaju dokumen yang dapat menarik kembali permintaan persetujuan ini.",
      403
    );
  }

  const now = new Date();
  const trimmedNote = params.note?.trim() || null;

  await tx
    .update(persetujuanRequests)
    .set({
      status: "DITARIK_KEMBALI",
      decidedBy: params.actor.id,
      decidedAt: now,
      decisionNote: trimmedNote,
      updatedAt: now,
    })
    .where(
      and(
        eq(persetujuanRequests.id, active.id),
        eq(persetujuanRequests.status, "MENUNGGU")
      )
    );

  await tx.insert(persetujuanHistory).values({
    requestId: active.id,
    documentType: params.documentType,
    documentId: params.documentId,
    documentNumber: active.document_number,
    domain: active.domain,
    cycleNumber: active.cycle_number,
    action: "DITARIK_KEMBALI",
    actorId: params.actor.id,
    note: trimmedNote,
    createdAt: now,
  });

  return {
    requestId: active.id,
    documentNumber: active.document_number,
  };
}
