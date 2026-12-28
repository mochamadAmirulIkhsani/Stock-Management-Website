import { and, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { pelanggan, pemasok } from "@/db/schema";
import { TIPE_PELANGGAN_VALUES } from "@/lib/counterparties-constants";
import { escapeIlike } from "@/lib/sql-utils";

export type CounterpartyFilterResult =
  | { ok: true; whereClause: SQL | undefined }
  | { ok: false; error: string };

export function buildPemasokFilters(
  searchParams: URLSearchParams
): CounterpartyFilterResult {
  const q = searchParams.get("q")?.trim() ?? "";
  const archivedParam = (
    searchParams.get("archived")?.trim() ?? "false"
  ).toLowerCase();

  const conditions: SQL[] = [];

  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(pemasok.kodePemasok, pattern),
        ilike(pemasok.namaPemasok, pattern),
        ilike(pemasok.contactPerson, pattern),
        ilike(pemasok.phone, pattern),
        ilike(pemasok.email, pattern)
      )!
    );
  }

  if (archivedParam === "true") {
    conditions.push(eq(pemasok.isArchived, true));
  } else if (archivedParam === "false") {
    conditions.push(eq(pemasok.isArchived, false));
  } else if (archivedParam !== "all") {
    return { ok: false, error: "Filter arsip tidak valid." };
  }

  return {
    ok: true,
    whereClause: conditions.length > 0 ? and(...conditions) : undefined,
  };
}

export function buildPelangganFilters(
  searchParams: URLSearchParams
): CounterpartyFilterResult {
  const q = searchParams.get("q")?.trim() ?? "";
  const tipeParam = (
    searchParams.get("tipePelanggan")?.trim() ?? ""
  ).toUpperCase();
  const archivedParam = (
    searchParams.get("archived")?.trim() ?? "false"
  ).toLowerCase();

  const conditions: SQL[] = [];

  if (q) {
    const pattern = `%${escapeIlike(q)}%`;
    conditions.push(
      or(
        ilike(pelanggan.kodePelanggan, pattern),
        ilike(pelanggan.namaPelanggan, pattern),
        ilike(pelanggan.contactPerson, pattern),
        ilike(pelanggan.phone, pattern),
        ilike(pelanggan.email, pattern)
      )!
    );
  }

  if (tipeParam === "NONE") {
    conditions.push(isNull(pelanggan.tipePelanggan));
  } else if (tipeParam && tipeParam !== "SEMUA") {
    if (!(TIPE_PELANGGAN_VALUES as readonly string[]).includes(tipeParam)) {
      return { ok: false, error: "Filter tipe pelanggan tidak valid." };
    }
    conditions.push(eq(pelanggan.tipePelanggan, tipeParam));
  }

  if (archivedParam === "true") {
    conditions.push(eq(pelanggan.isArchived, true));
  } else if (archivedParam === "false") {
    conditions.push(eq(pelanggan.isArchived, false));
  } else if (archivedParam !== "all") {
    return { ok: false, error: "Filter arsip tidak valid." };
  }

  return {
    ok: true,
    whereClause: conditions.length > 0 ? and(...conditions) : undefined,
  };
}

async function tableHasColumnReference(
  db: AppDatabase,
  tableName: string,
  columnName: string,
  id: number
): Promise<boolean> {
  const regResult = await db.execute<{ reg: string | null }>(
    sql`SELECT to_regclass(${`public.${tableName}`})::text AS reg`
  );
  if (!regResult.rows[0]?.reg) {
    return false;
  }

  const colResult = await db.execute<{ found: number }>(
    sql`SELECT 1 AS found FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${tableName} AND column_name = ${columnName} LIMIT 1`
  );
  if (colResult.rows.length === 0) {
    return false;
  }

  const refResult = await db.execute<{ found: number }>(
    sql`SELECT 1 AS found FROM ${sql.identifier(tableName)} WHERE ${sql.identifier(columnName)} = ${id} LIMIT 1`
  );
  return refResult.rows.length > 0;
}

export async function hasPemasokReferences(
  db: AppDatabase,
  pemasokId: number
): Promise<boolean> {
  const candidateTables = [
    { table: "barang_masuk", column: "pemasok_id" },
    { table: "pesanan_pembelian", column: "pemasok_id" },
    { table: "retur_pembelian", column: "pemasok_id" },
  ];

  for (const { table, column } of candidateTables) {
    if (await tableHasColumnReference(db, table, column, pemasokId)) {
      return true;
    }
  }
  return false;
}

export async function hasPelangganReferences(
  db: AppDatabase,
  pelangganId: number
): Promise<boolean> {
  const candidateTables = [{ table: "barang_keluar", column: "pelanggan_id" }];

  for (const { table, column } of candidateTables) {
    if (await tableHasColumnReference(db, table, column, pelangganId)) {
      return true;
    }
  }
  return false;
}
