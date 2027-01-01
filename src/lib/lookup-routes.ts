import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, merek, satuan } from "@/db/schema";
import {
  extractClientIp,
  recordAuditLog,
  type AuditAction,
} from "@/lib/audit";
import {
  authErrorResponse,
  requireAnyPermission,
  requirePermission,
} from "@/lib/auth";
import type { PermissionCode } from "@/lib/rbac";
import { getPgErrorCode, masterNameSchema, parsePositiveIntId } from "@/lib/master-data";

export interface LookupTableConfig {
  table: typeof kategori | typeof satuan | typeof merek;
  barangFk: typeof barang.kategoriId | typeof barang.satuanId | typeof barang.merekId;
  labelCapitalized: "Kategori" | "Satuan" | "Merek";
  labelLower: "kategori" | "satuan" | "merek";
  managePermission: PermissionCode;
}

export const KATEGORI_LOOKUP_CONFIG: LookupTableConfig = {
  table: kategori,
  barangFk: barang.kategoriId,
  labelCapitalized: "Kategori",
  labelLower: "kategori",
  managePermission: "kategori:manage",
};

export const SATUAN_LOOKUP_CONFIG: LookupTableConfig = {
  table: satuan,
  barangFk: barang.satuanId,
  labelCapitalized: "Satuan",
  labelLower: "satuan",
  managePermission: "satuan:manage",
};

export const MEREK_LOOKUP_CONFIG: LookupTableConfig = {
  table: merek,
  barangFk: barang.merekId,
  labelCapitalized: "Merek",
  labelLower: "merek",
  managePermission: "merek:manage",
};

/**
 * Creates GET and POST route handlers for a master lookup table (kategori / satuan).
 */
export function createLookupCollectionHandlers(config: LookupTableConfig) {
  const { table, barangFk, labelLower, managePermission } = config;

  async function GET(req: Request) {
    try {
      await requireAnyPermission(["barang:view", managePermission], req);
      const db = getDb();
      const rows = await db
        .select({
          id: table.id,
          name: table.name,
          createdAt: table.createdAt,
          barangCount: count(barang.id),
        })
        .from(table)
        .leftJoin(barang, eq(barangFk, table.id))
        .groupBy(table.id)
        .orderBy(asc(table.name));

      return NextResponse.json({ items: rows }, { status: 200 });
    } catch (err) {
      const authRes = authErrorResponse(err);
      if (authRes) return authRes;
      throw err;
    }
  }

  async function POST(req: Request) {
    try {
      const actor = await requirePermission(managePermission, req);
      const body = await req.json().catch(() => null);
      const parsed = masterNameSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? `Data ${labelLower} tidak valid.` },
          { status: 400 }
        );
      }

      const db = getDb();
      const [existing] = await db
        .select({ id: table.id })
        .from(table)
        .where(eq(sql`lower(${table.name})`, parsed.data.name.toLowerCase()))
        .limit(1);

      if (existing) {
        return NextResponse.json(
          { error: `Nama ${labelLower} sudah digunakan.` },
          { status: 409 }
        );
      }

      const [created] = await db
        .insert(table)
        .values({ name: parsed.data.name })
        .returning();

      const entityUpper = config.labelLower.toUpperCase();
      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: `${entityUpper}_CREATE` as AuditAction,
        entityType: entityUpper,
        entityId: created.id,
        ipAddress: extractClientIp(req),
        metadata: { name: created.name },
        details: `Tambah ${config.labelCapitalized} "${created.name}".`,
      });

      return NextResponse.json({ item: created }, { status: 201 });
    } catch (err) {
      const authRes = authErrorResponse(err);
      if (authRes) return authRes;
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: `Nama ${labelLower} sudah digunakan.` },
          { status: 409 }
        );
      }
      throw err;
    }
  }

  return { GET, POST };
}

/**
 * Creates PATCH and DELETE route handlers for a single master lookup item (kategori / satuan).
 */
export function createLookupItemHandlers(config: LookupTableConfig) {
  const { table, barangFk, labelCapitalized, labelLower, managePermission } = config;

  async function PATCH(
    req: Request,
    context: { params: Promise<{ id: string }> }
  ) {
    try {
      const actor = await requirePermission(managePermission, req);
      const { id: rawId } = await context.params;
      const id = parsePositiveIntId(rawId);
      if (!id) {
        return NextResponse.json({ error: `ID ${labelLower} tidak valid.` }, { status: 400 });
      }

      const body = await req.json().catch(() => null);
      const parsed = masterNameSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? `Data ${labelLower} tidak valid.` },
          { status: 400 }
        );
      }

      const db = getDb();
      const [dup] = await db
        .select({ id: table.id })
        .from(table)
        .where(
          and(
            eq(sql`lower(${table.name})`, parsed.data.name.toLowerCase()),
            ne(table.id, id)
          )
        )
        .limit(1);

      if (dup) {
        return NextResponse.json(
          { error: `Nama ${labelLower} sudah digunakan.` },
          { status: 409 }
        );
      }

      const [updated] = await db
        .update(table)
        .set({ name: parsed.data.name })
        .where(eq(table.id, id))
        .returning();

      if (!updated) {
        return NextResponse.json(
          { error: `${labelCapitalized} tidak ditemukan.` },
          { status: 404 }
        );
      }

      const entityUpper = labelLower.toUpperCase();
      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: `${entityUpper}_UPDATE` as AuditAction,
        entityType: entityUpper,
        entityId: updated.id,
        ipAddress: extractClientIp(req),
        metadata: { name: updated.name },
        details: `Perbarui ${labelCapitalized} menjadi "${updated.name}".`,
      });

      return NextResponse.json({ item: updated }, { status: 200 });
    } catch (err) {
      const authRes = authErrorResponse(err);
      if (authRes) return authRes;
      if (getPgErrorCode(err) === "23505") {
        return NextResponse.json(
          { error: `Nama ${labelLower} sudah digunakan.` },
          { status: 409 }
        );
      }
      throw err;
    }
  }

  async function DELETE(
    req: Request,
    context: { params: Promise<{ id: string }> }
  ) {
    try {
      const actor = await requirePermission(managePermission, req);
      const { id: rawId } = await context.params;
      const id = parsePositiveIntId(rawId);
      if (!id) {
        return NextResponse.json({ error: `ID ${labelLower} tidak valid.` }, { status: 400 });
      }

      const db = getDb();
      const [inUse] = await db
        .select({ id: barang.id })
        .from(barang)
        .where(eq(barangFk, id))
        .limit(1);

      if (inUse) {
        return NextResponse.json(
          { error: `${labelCapitalized} tidak dapat dihapus karena masih digunakan oleh barang.` },
          { status: 409 }
        );
      }

      const [deleted] = await db
        .delete(table)
        .where(eq(table.id, id))
        .returning();

      if (!deleted) {
        return NextResponse.json(
          { error: `${labelCapitalized} tidak ditemukan.` },
          { status: 404 }
        );
      }

      const entityUpper = labelLower.toUpperCase();
      await recordAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        action: `${entityUpper}_DELETE` as AuditAction,
        entityType: entityUpper,
        entityId: deleted.id,
        ipAddress: extractClientIp(req),
        metadata: { name: deleted.name },
        details: `Hapus ${labelCapitalized} "${deleted.name}".`,
      });

      return NextResponse.json({ ok: true, item: deleted }, { status: 200 });
    } catch (err) {
      const authRes = authErrorResponse(err);
      if (authRes) return authRes;
      if (getPgErrorCode(err) === "23503") {
        return NextResponse.json(
          { error: `${labelCapitalized} tidak dapat dihapus karena masih digunakan oleh barang.` },
          { status: 409 }
        );
      }
      throw err;
    }
  }

  return { PATCH, DELETE };
}
