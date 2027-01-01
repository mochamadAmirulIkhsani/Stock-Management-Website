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
  barangKeluar,
  gudang,
  penyesuaianStok,
  permintaanPembelian,
  persetujuanHistory,
  persetujuanRequests,
  pesananPembelian,
  stokOpname,
  transferStok,
  users,
} from "@/db/schema";
import { recordAuditLog } from "@/lib/audit";
import { notifyApprovalDecidedInTx } from "@/lib/notifications";
import {
  BarangKeluarError,
  executePostBarangKeluarInTx,
  getBarangKeluarById,
} from "@/lib/barang-keluar";
import { BARANG_KELUAR_REASON_LABELS } from "@/lib/barang-keluar-constants";
import { MutasiStokError } from "@/lib/mutasi-stok";
import {
  executePostPenyesuaianInTx,
  getPenyesuaianStokById,
  PenyesuaianStokError,
} from "@/lib/penyesuaian-stok";
import {
  approvePermintaanPembelianInTx,
  getPermintaanPembelianById,
  PermintaanPembelianError,
} from "@/lib/permintaan-pembelian";
import {
  approvePesananPembelianInTx,
  getPesananPembelianById,
  PesananPembelianError,
} from "@/lib/pesanan-pembelian";
import {
  APPROVAL_DOC_TYPE_LABELS,
  APPROVAL_DOCUMENT_TYPES,
  APPROVAL_DOMAINS,
  APPROVAL_HISTORY_ACTIONS,
  APPROVAL_TABS,
  getApprovalDocumentHref,
  type ApprovalDocumentType,
  type ApprovalDomain,
  type ApprovalHistoryAction,
  type ApprovalStatus,
  type ApprovalTab,
  type PersetujuanDetailView,
  type PersetujuanDocumentPreview,
  type PersetujuanHistoryItemView,
  type PersetujuanRequestListItem,
} from "@/lib/persetujuan-constants";
import {
  PersetujuanError,
  type ApprovalTx,
} from "@/lib/persetujuan-core";
import { SYSTEM_ROLE_SLUGS, type PermissionCode } from "@/lib/rbac";
import { escapeIlike } from "@/lib/sql-utils";
import {
  executeFinalizeStokOpnameInTx,
  getStokOpnameDetail,
  StokOpnameError,
} from "@/lib/stok-opname";
import {
  executeDispatchTransferInTx,
  getTransferStokDetail,
  TransferStokError,
} from "@/lib/transfer-stok";
import { formatIdrCurrency } from "@/lib/valuasi-stok-constants";

export { PersetujuanError };

export interface ApprovalActor {
  id: number;
  username: string;
  roleSlug: string;
  isSuperAdmin: boolean;
  permissions: readonly PermissionCode[];
}

export const approveBodySchema = z
  .object({
    note: z
      .union([z.string(), z.null()])
      .optional()
      .transform((v) => {
        if (v === undefined || v === null) return null;
        const t = v.trim();
        return t.length > 0 ? t : null;
      })
      .refine((v) => v === null || v.length <= 500, {
        message: "Catatan persetujuan maksimal 500 karakter.",
      }),
  })
  .optional();

export const rejectBodySchema = z
  .object({
    note: z.string().optional(),
    reason: z.string().optional(),
  })
  .transform((v) => ({
    note: (v.note ?? v.reason ?? "").trim(),
  }))
  .refine((v) => v.note.length > 0, {
    message: "Alasan penolakan wajib diisi.",
    path: ["note"],
  })
  .refine((v) => v.note.length <= 500, {
    message: "Alasan penolakan maksimal 500 karakter.",
    path: ["note"],
  });

export const withdrawBodySchema = z
  .object({
    note: z
      .union([z.string(), z.null()])
      .optional()
      .transform((v) => {
        if (v === undefined || v === null) return null;
        const t = v.trim();
        return t.length > 0 ? t : null;
      })
      .refine((v) => v === null || v.length <= 500, {
        message: "Catatan penarikan maksimal 500 karakter.",
      }),
  })
  .optional();

function actorHasPermission(
  actor: ApprovalActor,
  perm: PermissionCode
): boolean {
  if (actor.isSuperAdmin || actor.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return true;
  }
  return actor.permissions.includes(perm);
}

function getDomainApprovePermission(domain: ApprovalDomain): PermissionCode {
  return domain === "PEMBELIAN"
    ? "persetujuan_pembelian:approve"
    : "persetujuan_inventaris:approve";
}

function getVisibleDomainsForActor(actor: ApprovalActor): ApprovalDomain[] {
  const domains: ApprovalDomain[] = [];
  if (actorHasPermission(actor, "persetujuan_pembelian:approve")) {
    domains.push("PEMBELIAN");
  }
  if (actorHasPermission(actor, "persetujuan_inventaris:approve")) {
    domains.push("INVENTARIS");
  }
  return domains;
}

async function countOtherActiveEligibleApproversInTx(
  tx: Pick<AppDatabase, "execute">,
  domain: ApprovalDomain,
  excludeUserId: number
): Promise<number> {
  const requiredPerm = getDomainApprovePermission(domain);
  const res = await tx.execute<{ count: number }>(sql`
    SELECT COUNT(DISTINCT u.id)::int AS count
    FROM users u
    INNER JOIN roles r ON r.id = u.role_id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id
    LEFT JOIN permissions p ON p.id = rp.permission_id
    WHERE u.is_active = true
      AND u.id <> ${excludeUserId}
      AND (
        r.slug = ${SYSTEM_ROLE_SLUGS.SUPER_ADMIN}
        OR p.code = ${requiredPerm}
      )
  `);
  return Number(res.rows[0]?.count ?? 0);
}

async function evaluateApproverEligibility(
  tx: Pick<AppDatabase, "execute">,
  request: { domain: ApprovalDomain; submittedBy: number },
  actor: ApprovalActor
): Promise<{
  allowed: boolean;
  isSelfSubmission: boolean;
  reason: string | null;
}> {
  const requiredPerm = getDomainApprovePermission(request.domain);
  if (!actorHasPermission(actor, requiredPerm)) {
    return {
      allowed: false,
      isSelfSubmission: actor.id === request.submittedBy,
      reason: `Anda tidak memiliki hak akses ${requiredPerm} untuk memproses persetujuan domain ini.`,
    };
  }

  const isSelf = actor.id === request.submittedBy;
  if (!isSelf) {
    return { allowed: true, isSelfSubmission: false, reason: null };
  }

  const isSuper =
    actor.isSuperAdmin || actor.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN;
  if (!isSuper) {
    return {
      allowed: false,
      isSelfSubmission: true,
      reason:
        "Anda tidak dapat menyetujui atau menolak dokumen yang Anda ajukan sendiri.",
    };
  }

  const otherCount = await countOtherActiveEligibleApproversInTx(
    tx,
    request.domain,
    actor.id
  );
  if (otherCount > 0) {
    return {
      allowed: false,
      isSelfSubmission: true,
      reason:
        "Anda tidak dapat menyetujui atau menolak dokumen yang Anda ajukan sendiri karena masih terdapat penyetuju aktif lain pada domain ini.",
    };
  }

  return { allowed: true, isSelfSubmission: true, reason: null };
}

function parseDateStart(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDateEnd(raw?: string): Date | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T23:59:59.999Z`)
    : new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface ListPersetujuanFilters {
  tab?: ApprovalTab;
  q?: string;
  documentType?: string;
  domain?: string;
  action?: string;
  actorId?: number;
  submittedBy?: number;
  decidedBy?: number;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export async function listPersetujuan(
  filters: ListPersetujuanFilters,
  actor: ApprovalActor,
  db: AppDatabase = getDb()
): Promise<{
  tab: ApprovalTab;
  items: PersetujuanRequestListItem[] | PersetujuanHistoryItemView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    menunggu: number;
    disetujui: number;
    ditolak: number;
  };
}> {
  const tab: ApprovalTab =
    filters.tab && (APPROVAL_TABS as readonly string[]).includes(filters.tab)
      ? filters.tab
      : "menunggu";
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const visibleDomains = getVisibleDomainsForActor(actor);

  const buildRequestVisibilityCondition = (): SQL => {
    if (visibleDomains.length === 2) {
      return sql`true`;
    }
    if (visibleDomains.length === 1) {
      return or(
        eq(persetujuanRequests.domain, visibleDomains[0]!),
        eq(persetujuanRequests.submittedBy, actor.id)
      )!;
    }
    return eq(persetujuanRequests.submittedBy, actor.id);
  };

  const visibilityCond = buildRequestVisibilityCondition();

  const countRows = await db
    .select({
      status: persetujuanRequests.status,
      count: sql<number>`count(*)::int`,
    })
    .from(persetujuanRequests)
    .where(visibilityCond)
    .groupBy(persetujuanRequests.status);

  const counts = {
    menunggu: 0,
    disetujui: 0,
    ditolak: 0,
  };
  for (const r of countRows) {
    if (r.status === "MENUNGGU") counts.menunggu = Number(r.count);
    if (r.status === "DISETUJUI") counts.disetujui = Number(r.count);
    if (r.status === "DITOLAK") counts.ditolak = Number(r.count);
  }

  if (tab === "riwayat") {
    const conditions: SQL[] = [];
    if (visibleDomains.length === 1) {
      conditions.push(
        or(
          eq(persetujuanHistory.domain, visibleDomains[0]!),
          eq(persetujuanRequests.submittedBy, actor.id),
          eq(persetujuanHistory.actorId, actor.id)
        )!
      );
    } else if (visibleDomains.length === 0) {
      conditions.push(
        or(
          eq(persetujuanRequests.submittedBy, actor.id),
          eq(persetujuanHistory.actorId, actor.id)
        )!
      );
    }

    const q = (filters.q ?? "").trim();
    if (q) {
      const pattern = `%${escapeIlike(q)}%`;
      conditions.push(
        or(
          ilike(persetujuanHistory.documentNumber, pattern),
          ilike(persetujuanHistory.note, pattern)
        )!
      );
    }
    if (
      filters.documentType &&
      (APPROVAL_DOCUMENT_TYPES as readonly string[]).includes(
        filters.documentType
      )
    ) {
      conditions.push(eq(persetujuanHistory.documentType, filters.documentType));
    }
    if (
      filters.domain &&
      (APPROVAL_DOMAINS as readonly string[]).includes(filters.domain)
    ) {
      conditions.push(eq(persetujuanHistory.domain, filters.domain));
    }
    if (
      filters.action &&
      (APPROVAL_HISTORY_ACTIONS as readonly string[]).includes(filters.action)
    ) {
      conditions.push(eq(persetujuanHistory.action, filters.action));
    }
    if (filters.actorId) {
      conditions.push(eq(persetujuanHistory.actorId, filters.actorId));
    }
    if (filters.submittedBy) {
      conditions.push(eq(persetujuanRequests.submittedBy, filters.submittedBy));
    }
    if (filters.decidedBy) {
      conditions.push(eq(persetujuanRequests.decidedBy, filters.decidedBy));
    }
    const fromDate = parseDateStart(filters.from);
    if (fromDate) {
      conditions.push(gte(persetujuanHistory.createdAt, fromDate));
    }
    const toDate = parseDateEnd(filters.to);
    if (toDate) {
      conditions.push(lte(persetujuanHistory.createdAt, toDate));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(persetujuanHistory)
      .innerJoin(
        persetujuanRequests,
        eq(persetujuanHistory.requestId, persetujuanRequests.id)
      )
      .where(whereClause);

    const total = Number(totalRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const rows = await db
      .select({
        id: persetujuanHistory.id,
        requestId: persetujuanHistory.requestId,
        documentType: persetujuanHistory.documentType,
        documentId: persetujuanHistory.documentId,
        documentNumber: persetujuanHistory.documentNumber,
        domain: persetujuanHistory.domain,
        cycleNumber: persetujuanHistory.cycleNumber,
        action: persetujuanHistory.action,
        actorId: persetujuanHistory.actorId,
        actorUsername: users.username,
        actorNama: users.namaLengkap,
        note: persetujuanHistory.note,
        createdAt: persetujuanHistory.createdAt,
      })
      .from(persetujuanHistory)
      .innerJoin(
        persetujuanRequests,
        eq(persetujuanHistory.requestId, persetujuanRequests.id)
      )
      .innerJoin(users, eq(persetujuanHistory.actorId, users.id))
      .where(whereClause)
      .orderBy(desc(persetujuanHistory.createdAt), desc(persetujuanHistory.id))
      .limit(pageSize)
      .offset(offset);

    const items: PersetujuanHistoryItemView[] = rows.map((r) => ({
      id: r.id,
      requestId: r.requestId,
      documentType: r.documentType as ApprovalDocumentType,
      documentId: r.documentId,
      documentNumber: r.documentNumber,
      domain: r.domain as ApprovalDomain,
      cycleNumber: r.cycleNumber,
      action: r.action as ApprovalHistoryAction,
      actorId: r.actorId,
      actorUsername: r.actorUsername,
      actorName: r.actorNama?.trim() || r.actorUsername,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    }));

    return { tab, items, total, page, pageSize, totalPages, counts };
  }

  const statusMap: Record<Exclude<ApprovalTab, "riwayat">, ApprovalStatus> = {
    menunggu: "MENUNGGU",
    disetujui: "DISETUJUI",
    ditolak: "DITOLAK",
  };
  const targetStatus = statusMap[tab];

  const conditions: SQL[] = [
    visibilityCond,
    eq(persetujuanRequests.status, targetStatus),
  ];

  const q = (filters.q ?? "").trim();
  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(persetujuanRequests.documentNumber, pattern),
        ilike(persetujuanRequests.decisionNote, pattern)
      )!
    );
  }
  if (
    filters.documentType &&
    (APPROVAL_DOCUMENT_TYPES as readonly string[]).includes(
      filters.documentType
    )
  ) {
    conditions.push(eq(persetujuanRequests.documentType, filters.documentType));
  }
  if (
    filters.domain &&
    (APPROVAL_DOMAINS as readonly string[]).includes(filters.domain)
  ) {
    conditions.push(eq(persetujuanRequests.domain, filters.domain));
  }
  if (filters.submittedBy) {
    conditions.push(eq(persetujuanRequests.submittedBy, filters.submittedBy));
  }
  if (filters.decidedBy) {
    conditions.push(eq(persetujuanRequests.decidedBy, filters.decidedBy));
  }
  const fromDate = parseDateStart(filters.from);
  if (fromDate) {
    conditions.push(gte(persetujuanRequests.submittedAt, fromDate));
  }
  const toDate = parseDateEnd(filters.to);
  if (toDate) {
    conditions.push(lte(persetujuanRequests.submittedAt, toDate));
  }

  const whereClause = and(...conditions);

  const [totalRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(persetujuanRequests)
    .where(whereClause);

  const total = Number(totalRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .select({
      id: persetujuanRequests.id,
      documentType: persetujuanRequests.documentType,
      documentId: persetujuanRequests.documentId,
      documentNumber: persetujuanRequests.documentNumber,
      domain: persetujuanRequests.domain,
      status: persetujuanRequests.status,
      cycleNumber: persetujuanRequests.cycleNumber,
      submittedBy: persetujuanRequests.submittedBy,
      submittedAt: persetujuanRequests.submittedAt,
      decidedBy: persetujuanRequests.decidedBy,
      decidedAt: persetujuanRequests.decidedAt,
      decisionNote: persetujuanRequests.decisionNote,
      summaryAmountIdr: persetujuanRequests.summaryAmountIdr,
      gudangId: persetujuanRequests.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
    })
    .from(persetujuanRequests)
    .leftJoin(gudang, eq(persetujuanRequests.gudangId, gudang.id))
    .where(whereClause)
    .orderBy(desc(persetujuanRequests.submittedAt), desc(persetujuanRequests.id))
    .limit(pageSize)
    .offset(offset);

  const userIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.submittedBy, r.decidedBy])
        .filter((id): id is number => id !== null)
    )
  );
  const userRows =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            username: users.username,
            namaLengkap: users.namaLengkap,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const userById = new Map(userRows.map((u) => [u.id, u]));

  const items: PersetujuanRequestListItem[] = rows.map((r) => {
    const sub = userById.get(r.submittedBy);
    const dec = r.decidedBy ? userById.get(r.decidedBy) : null;
    return {
      id: r.id,
      documentType: r.documentType as ApprovalDocumentType,
      documentId: r.documentId,
      documentNumber: r.documentNumber,
      domain: r.domain as ApprovalDomain,
      status: r.status as ApprovalStatus,
      cycleNumber: r.cycleNumber,
      submittedBy: r.submittedBy,
      submittedByUsername: sub?.username ?? "-",
      submittedByName: sub?.namaLengkap?.trim() || sub?.username || "-",
      submittedAt: r.submittedAt.toISOString(),
      decidedBy: r.decidedBy,
      decidedByUsername: dec?.username ?? null,
      decidedByName: dec ? dec.namaLengkap?.trim() || dec.username : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      decisionNote: r.decisionNote,
      summaryAmountIdr: r.summaryAmountIdr ?? null,
      gudangId: r.gudangId,
      gudangKode: r.gudangKode ?? null,
      gudangNama: r.gudangNama ?? null,
    };
  });

  return { tab, items, total, page, pageSize, totalPages, counts };
}

async function buildDocumentPreview(
  docType: ApprovalDocumentType,
  documentId: number,
  db: AppDatabase
): Promise<PersetujuanDocumentPreview | null> {
  const href = getApprovalDocumentHref(docType, documentId);

  if (docType === "ADJ") {
    const detail = await getPenyesuaianStokById(documentId, db);
    if (!detail) return null;
    return {
      title: APPROVAL_DOC_TYPE_LABELS.ADJ,
      documentNumber: detail.documentNumber,
      documentHref: href,
      gudangLabel: `${detail.gudangKode} — ${detail.gudangNama}`,
      subtitle: `Alasan: ${detail.reasonName}`,
      notes: detail.note,
      totalLabel: `${detail.items.length} baris barang`,
      lines: detail.items.map((l) => ({
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityLabel: `${Number(l.quantityDelta) > 0 ? "+" : ""}${l.quantityDelta} ${l.satuanName}`,
        note: l.note,
      })),
    };
  }

  if (docType === "OPN") {
    const detail = await getStokOpnameDetail(documentId, db);
    if (!detail) return null;
    const counted = detail.items.filter((i) => i.countedStok !== null);
    return {
      title: APPROVAL_DOC_TYPE_LABELS.OPN,
      documentNumber: detail.documentNumber,
      documentHref: href,
      gudangLabel: `${detail.kodeGudang} — ${detail.namaGudang}`,
      subtitle: `${detail.countedItems}/${detail.totalItems} barang dihitung (${detail.varianceItems} berselisih)`,
      notes: detail.notes,
      totalLabel: `${counted.length} baris dihitung`,
      lines: counted.slice(0, 50).map((l) => ({
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityLabel: `Sistem ${l.systemStokSnapshot} → Fisik ${l.countedStok} (Selisih ${l.variance ?? "0.00"})`,
        note: l.notes,
      })),
    };
  }

  if (docType === "TRF") {
    const detail = await getTransferStokDetail(db, documentId);
    if (!detail) return null;
    return {
      title: APPROVAL_DOC_TYPE_LABELS.TRF,
      documentNumber: detail.documentNumber,
      documentHref: href,
      gudangLabel: `${detail.sourceGudangKode} → ${detail.destGudangKode}`,
      subtitle: `${detail.sourceGudangNama} ke ${detail.destGudangNama}`,
      notes: detail.notes,
      totalLabel: `${detail.itemCount} baris (Total ${detail.totalQuantity})`,
      lines: detail.items.map((l) => ({
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityLabel: `${l.quantity} ${l.satuanName}`,
        note: l.notes,
      })),
    };
  }

  if (docType === "OUT") {
    const detail = await getBarangKeluarById(documentId, db);
    if (!detail) return null;
    return {
      title: APPROVAL_DOC_TYPE_LABELS.OUT,
      documentNumber: detail.documentNumber,
      documentHref: href,
      gudangLabel: `${detail.gudangKode} — ${detail.gudangNama}`,
      subtitle: detail.pelangganNama
        ? `${BARANG_KELUAR_REASON_LABELS[detail.reason]} · ${detail.pelangganNama}`
        : BARANG_KELUAR_REASON_LABELS[detail.reason],
      notes: detail.notes,
      totalLabel: detail.totalNilaiJual
        ? `Nilai Jual: ${formatIdrCurrency(detail.totalNilaiJual)}`
        : `${detail.items.length} baris (Total ${detail.totalQuantity})`,
      lines: detail.items.map((l) => ({
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityLabel: `${l.quantity} ${l.satuanName}`,
        amountLabel: l.subtotalJual ? formatIdrCurrency(l.subtotalJual) : null,
        note: l.notes,
      })),
    };
  }

  if (docType === "PR") {
    const detail = await getPermintaanPembelianById(documentId, db);
    if (!detail) return null;
    return {
      title: APPROVAL_DOC_TYPE_LABELS.PR,
      documentNumber: detail.documentNumber,
      documentHref: href,
      gudangLabel: `${detail.gudangKode} — ${detail.gudangNama}`,
      subtitle: detail.suggestedPemasokNama
        ? `Pemasok saran: ${detail.suggestedPemasokNama}`
        : `${detail.items.length} baris barang`,
      notes: detail.notes,
      totalLabel: `Estimasi: ${formatIdrCurrency(detail.totalEstimatedIdr)}`,
      lines: detail.items.map((l) => ({
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityLabel: `${l.quantityRequested} ${l.satuanName}`,
        amountLabel: l.estimatedSubtotal
          ? formatIdrCurrency(l.estimatedSubtotal)
          : null,
        note: l.notes,
      })),
    };
  }

  if (docType === "PO") {
    const detail = await getPesananPembelianById(documentId, db);
    if (!detail) return null;
    return {
      title: APPROVAL_DOC_TYPE_LABELS.PO,
      documentNumber: detail.documentNumber,
      documentHref: href,
      gudangLabel: `${detail.gudangKode} — ${detail.gudangNama}`,
      subtitle: `Pemasok: ${detail.pemasokNama} · PPN ${detail.ppnPercent}%`,
      notes: detail.notes,
      totalLabel: `Grand Total: ${formatIdrCurrency(detail.grandTotal)}`,
      lines: detail.items.map((l) => ({
        kodeSku: l.kodeSku,
        namaBarang: l.namaBarang,
        satuanName: l.satuanName,
        quantityLabel: `${l.quantityOrdered} ${l.satuanName} @ ${formatIdrCurrency(l.netUnitPrice)}`,
        amountLabel: formatIdrCurrency(l.lineSubtotalNet),
        note: l.notes,
      })),
    };
  }

  return null;
}

export async function getPersetujuanDetail(
  requestId: number,
  actor: ApprovalActor,
  db: AppDatabase = getDb()
): Promise<PersetujuanDetailView | null> {
  const [row] = await db
    .select({
      id: persetujuanRequests.id,
      documentType: persetujuanRequests.documentType,
      documentId: persetujuanRequests.documentId,
      documentNumber: persetujuanRequests.documentNumber,
      domain: persetujuanRequests.domain,
      status: persetujuanRequests.status,
      cycleNumber: persetujuanRequests.cycleNumber,
      submittedBy: persetujuanRequests.submittedBy,
      submittedAt: persetujuanRequests.submittedAt,
      decidedBy: persetujuanRequests.decidedBy,
      decidedAt: persetujuanRequests.decidedAt,
      decisionNote: persetujuanRequests.decisionNote,
      summaryAmountIdr: persetujuanRequests.summaryAmountIdr,
      gudangId: persetujuanRequests.gudangId,
      gudangKode: gudang.kodeGudang,
      gudangNama: gudang.namaGudang,
    })
    .from(persetujuanRequests)
    .leftJoin(gudang, eq(persetujuanRequests.gudangId, gudang.id))
    .where(eq(persetujuanRequests.id, requestId))
    .limit(1);

  if (!row) return null;

  const visibleDomains = getVisibleDomainsForActor(actor);
  const canSee =
    visibleDomains.includes(row.domain as ApprovalDomain) ||
    row.submittedBy === actor.id;
  if (!canSee) {
    throw new PersetujuanError(
      "Anda tidak memiliki akses untuk melihat permintaan persetujuan ini.",
      403
    );
  }

  const userIds = Array.from(
    new Set(
      [row.submittedBy, row.decidedBy].filter((v): v is number => v !== null)
    )
  );
  const userRows =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            username: users.username,
            namaLengkap: users.namaLengkap,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const userById = new Map(userRows.map((u) => [u.id, u]));

  const historyRows = await db
    .select({
      id: persetujuanHistory.id,
      requestId: persetujuanHistory.requestId,
      documentType: persetujuanHistory.documentType,
      documentId: persetujuanHistory.documentId,
      documentNumber: persetujuanHistory.documentNumber,
      domain: persetujuanHistory.domain,
      cycleNumber: persetujuanHistory.cycleNumber,
      action: persetujuanHistory.action,
      actorId: persetujuanHistory.actorId,
      actorUsername: users.username,
      actorNama: users.namaLengkap,
      note: persetujuanHistory.note,
      createdAt: persetujuanHistory.createdAt,
    })
    .from(persetujuanHistory)
    .innerJoin(users, eq(persetujuanHistory.actorId, users.id))
    .where(
      and(
        eq(persetujuanHistory.documentType, row.documentType),
        eq(persetujuanHistory.documentId, row.documentId)
      )
    )
    .orderBy(asc(persetujuanHistory.createdAt), asc(persetujuanHistory.id));

  const [preview, eligibility] = await Promise.all([
    buildDocumentPreview(
      row.documentType as ApprovalDocumentType,
      row.documentId,
      db
    ),
    evaluateApproverEligibility(
      db,
      {
        domain: row.domain as ApprovalDomain,
        submittedBy: row.submittedBy,
      },
      actor
    ),
  ]);

  const isPending = row.status === "MENUNGGU";
  const sub = userById.get(row.submittedBy);
  const dec = row.decidedBy ? userById.get(row.decidedBy) : null;

  return {
    request: {
      id: row.id,
      documentType: row.documentType as ApprovalDocumentType,
      documentId: row.documentId,
      documentNumber: row.documentNumber,
      domain: row.domain as ApprovalDomain,
      status: row.status as ApprovalStatus,
      cycleNumber: row.cycleNumber,
      submittedBy: row.submittedBy,
      submittedByUsername: sub?.username ?? "-",
      submittedByName: sub?.namaLengkap?.trim() || sub?.username || "-",
      submittedAt: row.submittedAt.toISOString(),
      decidedBy: row.decidedBy,
      decidedByUsername: dec?.username ?? null,
      decidedByName: dec ? dec.namaLengkap?.trim() || dec.username : null,
      decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
      decisionNote: row.decisionNote,
      summaryAmountIdr: row.summaryAmountIdr ?? null,
      gudangId: row.gudangId,
      gudangKode: row.gudangKode ?? null,
      gudangNama: row.gudangNama ?? null,
    },
    preview,
    history: historyRows.map((h) => ({
      id: h.id,
      requestId: h.requestId,
      documentType: h.documentType as ApprovalDocumentType,
      documentId: h.documentId,
      documentNumber: h.documentNumber,
      domain: h.domain as ApprovalDomain,
      cycleNumber: h.cycleNumber,
      action: h.action as ApprovalHistoryAction,
      actorId: h.actorId,
      actorUsername: h.actorUsername,
      actorName: h.actorNama?.trim() || h.actorUsername,
      note: h.note,
      createdAt: h.createdAt.toISOString(),
    })),
    permissions: {
      canApprove: isPending && eligibility.allowed,
      canReject: isPending && eligibility.allowed,
      canWithdraw:
        isPending && (row.submittedBy === actor.id || actor.isSuperAdmin),
      isSelfSubmission: eligibility.isSelfSubmission,
      selfApprovalBlockedReason:
        isPending && !eligibility.allowed ? eligibility.reason : null,
    },
  };
}

export async function approvePersetujuan(
  requestId: number,
  note: string | null,
  actor: ApprovalActor,
  db: AppDatabase = getDb()
): Promise<PersetujuanDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_type: ApprovalDocumentType;
      document_id: number;
      document_number: string;
      domain: ApprovalDomain;
      status: ApprovalStatus;
      cycle_number: number;
      submitted_by: number;
    }>(sql`
      SELECT id, document_type, document_id, document_number, domain, status, cycle_number, submitted_by
      FROM persetujuan_requests
      WHERE id = ${requestId}
      FOR UPDATE
    `);

    const reqRow = lockRes.rows[0];
    if (!reqRow) {
      throw new PersetujuanError(
        "Permintaan persetujuan tidak ditemukan.",
        404
      );
    }
    if (reqRow.status !== "MENUNGGU") {
      throw new PersetujuanError(
        "Permintaan persetujuan ini sudah diproses dan tidak lagi berstatus Menunggu.",
        409
      );
    }

    const eligibility = await evaluateApproverEligibility(
      tx,
      { domain: reqRow.domain, submittedBy: reqRow.submitted_by },
      actor
    );
    if (!eligibility.allowed) {
      throw new PersetujuanError(
        eligibility.reason ??
          "Anda tidak berwenang menyetujui permintaan persetujuan ini.",
        403
      );
    }

    try {
      switch (reqRow.document_type) {
        case "ADJ":
          await executePostPenyesuaianInTx(tx, reqRow.document_id, actor, {
            allowedStatuses: ["MENUNGGU_PERSETUJUAN"],
          });
          break;
        case "OPN":
          await executeFinalizeStokOpnameInTx(tx, reqRow.document_id, actor, {
            allowedStatuses: ["MENUNGGU_PERSETUJUAN"],
          });
          break;
        case "TRF":
          await executeDispatchTransferInTx(tx, reqRow.document_id, actor, {
            directReceive: false,
            allowedStatuses: ["MENUNGGU_PERSETUJUAN"],
          });
          break;
        case "OUT":
          await executePostBarangKeluarInTx(tx, reqRow.document_id, actor, {
            allowedStatuses: ["MENUNGGU_PERSETUJUAN"],
          });
          break;
        case "PR":
          await approvePermintaanPembelianInTx(tx, reqRow.document_id, actor);
          break;
        case "PO":
          await approvePesananPembelianInTx(tx, reqRow.document_id, actor);
          break;
      }
    } catch (err) {
      if (err instanceof StokOpnameError) {
        throw new PersetujuanError(err.message, err.status, err.conflicts);
      }
      if (
        err instanceof PenyesuaianStokError ||
        err instanceof TransferStokError ||
        err instanceof BarangKeluarError ||
        err instanceof PermintaanPembelianError ||
        err instanceof PesananPembelianError ||
        err instanceof MutasiStokError
      ) {
        throw new PersetujuanError(err.message, err.status);
      }
      throw err;
    }

    const now = new Date();
    const trimmedNote = note?.trim() || null;

    await tx
      .update(persetujuanRequests)
      .set({
        status: "DISETUJUI",
        decidedBy: actor.id,
        decidedAt: now,
        decisionNote: trimmedNote,
        updatedAt: now,
      })
      .where(eq(persetujuanRequests.id, reqRow.id));

    await tx.insert(persetujuanHistory).values({
      requestId: reqRow.id,
      documentType: reqRow.document_type,
      documentId: reqRow.document_id,
      documentNumber: reqRow.document_number,
      domain: reqRow.domain,
      cycleNumber: reqRow.cycle_number,
      action: "DISETUJUI",
      actorId: actor.id,
      note: trimmedNote,
      createdAt: now,
    });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PERSETUJUAN_APPROVE",
        details: `Menyetujui ${reqRow.document_type} ${reqRow.document_number} (siklus #${reqRow.cycle_number})${trimmedNote ? `. Catatan: ${trimmedNote}` : ""}`,
      },
      tx
    );

    await notifyApprovalDecidedInTx(tx, {
      decision: "DISETUJUI",
      documentType: reqRow.document_type,
      documentId: reqRow.document_id,
      documentNumber: reqRow.document_number,
      submittedBy: reqRow.submitted_by,
      decidedByUsername: actor.username,
      note: trimmedNote,
      cycleNumber: reqRow.cycle_number,
    });
  });

  const detail = await getPersetujuanDetail(requestId, actor, db);
  if (!detail) {
    throw new PersetujuanError("Permintaan persetujuan tidak ditemukan.", 404);
  }
  return detail;
}

async function markDocumentRejectedInTx(
  tx: ApprovalTx,
  docType: ApprovalDocumentType,
  documentId: number,
  reason: string
): Promise<void> {
  const now = new Date();
  switch (docType) {
    case "ADJ":
      await tx
        .update(penyesuaianStok)
        .set({ status: "DITOLAK", rejectedReason: reason, updatedAt: now })
        .where(
          and(
            eq(penyesuaianStok.id, documentId),
            eq(penyesuaianStok.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "OPN":
      await tx
        .update(stokOpname)
        .set({ status: "DITOLAK", rejectedReason: reason, updatedAt: now })
        .where(
          and(
            eq(stokOpname.id, documentId),
            eq(stokOpname.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "TRF":
      await tx
        .update(transferStok)
        .set({ status: "DITOLAK", rejectedReason: reason, updatedAt: now })
        .where(
          and(
            eq(transferStok.id, documentId),
            eq(transferStok.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "OUT":
      await tx
        .update(barangKeluar)
        .set({ status: "DITOLAK", rejectedReason: reason, updatedAt: now })
        .where(
          and(
            eq(barangKeluar.id, documentId),
            eq(barangKeluar.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "PR":
      await tx
        .update(permintaanPembelian)
        .set({ status: "DITOLAK", rejectedReason: reason, updatedAt: now })
        .where(
          and(
            eq(permintaanPembelian.id, documentId),
            eq(permintaanPembelian.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "PO":
      await tx
        .update(pesananPembelian)
        .set({ status: "DITOLAK", rejectedReason: reason, updatedAt: now })
        .where(
          and(
            eq(pesananPembelian.id, documentId),
            eq(pesananPembelian.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
  }
}

async function revertDocumentToDraftInTx(
  tx: ApprovalTx,
  docType: ApprovalDocumentType,
  documentId: number
): Promise<void> {
  const now = new Date();
  switch (docType) {
    case "ADJ":
      await tx
        .update(penyesuaianStok)
        .set({ status: "DRAFT", updatedAt: now })
        .where(
          and(
            eq(penyesuaianStok.id, documentId),
            eq(penyesuaianStok.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "OPN":
      await tx
        .update(stokOpname)
        .set({ status: "DRAFT", updatedAt: now })
        .where(
          and(
            eq(stokOpname.id, documentId),
            eq(stokOpname.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "TRF":
      await tx
        .update(transferStok)
        .set({ status: "DRAFT", updatedAt: now })
        .where(
          and(
            eq(transferStok.id, documentId),
            eq(transferStok.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "OUT":
      await tx
        .update(barangKeluar)
        .set({ status: "DRAFT", updatedAt: now })
        .where(
          and(
            eq(barangKeluar.id, documentId),
            eq(barangKeluar.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "PR":
      await tx
        .update(permintaanPembelian)
        .set({ status: "DRAFT", updatedAt: now })
        .where(
          and(
            eq(permintaanPembelian.id, documentId),
            eq(permintaanPembelian.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
    case "PO":
      await tx
        .update(pesananPembelian)
        .set({ status: "DRAFT", updatedAt: now })
        .where(
          and(
            eq(pesananPembelian.id, documentId),
            eq(pesananPembelian.status, "MENUNGGU_PERSETUJUAN")
          )
        );
      break;
  }
}

export async function rejectPersetujuan(
  requestId: number,
  reason: string,
  actor: ApprovalActor,
  db: AppDatabase = getDb()
): Promise<PersetujuanDetailView> {
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new PersetujuanError("Alasan penolakan wajib diisi.", 400);
  }

  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_type: ApprovalDocumentType;
      document_id: number;
      document_number: string;
      domain: ApprovalDomain;
      status: ApprovalStatus;
      cycle_number: number;
      submitted_by: number;
    }>(sql`
      SELECT id, document_type, document_id, document_number, domain, status, cycle_number, submitted_by
      FROM persetujuan_requests
      WHERE id = ${requestId}
      FOR UPDATE
    `);

    const reqRow = lockRes.rows[0];
    if (!reqRow) {
      throw new PersetujuanError(
        "Permintaan persetujuan tidak ditemukan.",
        404
      );
    }
    if (reqRow.status !== "MENUNGGU") {
      throw new PersetujuanError(
        "Permintaan persetujuan ini sudah diproses dan tidak lagi berstatus Menunggu.",
        409
      );
    }

    const eligibility = await evaluateApproverEligibility(
      tx,
      { domain: reqRow.domain, submittedBy: reqRow.submitted_by },
      actor
    );
    if (!eligibility.allowed) {
      throw new PersetujuanError(
        eligibility.reason ??
          "Anda tidak berwenang menolak permintaan persetujuan ini.",
        403
      );
    }

    await markDocumentRejectedInTx(
      tx,
      reqRow.document_type,
      reqRow.document_id,
      trimmedReason
    );

    const now = new Date();
    await tx
      .update(persetujuanRequests)
      .set({
        status: "DITOLAK",
        decidedBy: actor.id,
        decidedAt: now,
        decisionNote: trimmedReason,
        updatedAt: now,
      })
      .where(eq(persetujuanRequests.id, reqRow.id));

    await tx.insert(persetujuanHistory).values({
      requestId: reqRow.id,
      documentType: reqRow.document_type,
      documentId: reqRow.document_id,
      documentNumber: reqRow.document_number,
      domain: reqRow.domain,
      cycleNumber: reqRow.cycle_number,
      action: "DITOLAK",
      actorId: actor.id,
      note: trimmedReason,
      createdAt: now,
    });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PERSETUJUAN_REJECT",
        details: `Menolak ${reqRow.document_type} ${reqRow.document_number} (siklus #${reqRow.cycle_number}). Alasan: ${trimmedReason}`,
      },
      tx
    );

    await notifyApprovalDecidedInTx(tx, {
      decision: "DITOLAK",
      documentType: reqRow.document_type,
      documentId: reqRow.document_id,
      documentNumber: reqRow.document_number,
      submittedBy: reqRow.submitted_by,
      decidedByUsername: actor.username,
      note: trimmedReason,
      cycleNumber: reqRow.cycle_number,
    });
  });

  const detail = await getPersetujuanDetail(requestId, actor, db);
  if (!detail) {
    throw new PersetujuanError("Permintaan persetujuan tidak ditemukan.", 404);
  }
  return detail;
}

export async function withdrawPersetujuanByRequestId(
  requestId: number,
  note: string | null,
  actor: ApprovalActor,
  db: AppDatabase = getDb()
): Promise<PersetujuanDetailView> {
  await db.transaction(async (tx) => {
    const lockRes = await tx.execute<{
      id: number;
      document_type: ApprovalDocumentType;
      document_id: number;
      document_number: string;
      domain: ApprovalDomain;
      status: ApprovalStatus;
      cycle_number: number;
      submitted_by: number;
    }>(sql`
      SELECT id, document_type, document_id, document_number, domain, status, cycle_number, submitted_by
      FROM persetujuan_requests
      WHERE id = ${requestId}
      FOR UPDATE
    `);

    const reqRow = lockRes.rows[0];
    if (!reqRow) {
      throw new PersetujuanError(
        "Permintaan persetujuan tidak ditemukan.",
        404
      );
    }
    if (reqRow.status !== "MENUNGGU") {
      throw new PersetujuanError(
        "Hanya permintaan persetujuan berstatus Menunggu yang dapat ditarik kembali.",
        409
      );
    }
    if (reqRow.submitted_by !== actor.id && !actor.isSuperAdmin) {
      throw new PersetujuanError(
        "Hanya pengaju dokumen yang dapat menarik kembali permintaan persetujuan ini.",
        403
      );
    }

    const now = new Date();
    const trimmedNote = note?.trim() || null;

    await revertDocumentToDraftInTx(tx, reqRow.document_type, reqRow.document_id);

    await tx
      .update(persetujuanRequests)
      .set({
        status: "DITARIK_KEMBALI",
        decidedBy: actor.id,
        decidedAt: now,
        decisionNote: trimmedNote,
        updatedAt: now,
      })
      .where(eq(persetujuanRequests.id, reqRow.id));

    await tx.insert(persetujuanHistory).values({
      requestId: reqRow.id,
      documentType: reqRow.document_type,
      documentId: reqRow.document_id,
      documentNumber: reqRow.document_number,
      domain: reqRow.domain,
      cycleNumber: reqRow.cycle_number,
      action: "DITARIK_KEMBALI",
      actorId: actor.id,
      note: trimmedNote,
      createdAt: now,
    });

    await recordAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: "PERSETUJUAN_WITHDRAW",
        details: `Menarik kembali ${reqRow.document_type} ${reqRow.document_number} ke Draft.`,
      },
      tx
    );
  });

  const detail = await getPersetujuanDetail(requestId, actor, db);
  if (!detail) {
    throw new PersetujuanError("Permintaan persetujuan tidak ditemukan.", 404);
  }
  return detail;
}
