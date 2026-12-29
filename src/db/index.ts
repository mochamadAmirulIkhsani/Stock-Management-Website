import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __pgPool?: Pool;
  __pgPoolUrl?: string;
};

export function getPool(connectionString?: string): Pool {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  if (globalForDb.__pgPool && globalForDb.__pgPoolUrl === url) {
    return globalForDb.__pgPool;
  }

  const pool = new Pool({ connectionString: url });
  if (!connectionString) {
    globalForDb.__pgPool = pool;
    globalForDb.__pgPoolUrl = url;
  }
  return pool;
}

export function getDb(connectionString?: string): AppDatabase {
  return drizzle(getPool(connectionString), { schema });
}

export async function closePool(): Promise<void> {
  if (globalForDb.__pgPool) {
    await globalForDb.__pgPool.end();
    globalForDb.__pgPool = undefined;
    globalForDb.__pgPoolUrl = undefined;
  }
}
