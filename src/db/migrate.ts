import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "./schema";

export async function runMigrations(connectionString?: string): Promise<void> {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const pool = new Pool({ connectionString: url });
  try {
    const db = drizzle(pool, { schema });
    const migrationsFolder = path.resolve(process.cwd(), "drizzle");
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  typeof process !== "undefined" &&
  typeof process.argv[1] === "string" &&
  path.basename(process.argv[1]) === "migrate.ts";

if (isDirectExecution) {
  runMigrations()
    .then(() => {
      console.log("Database migrations completed.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Database migration failed:", err);
      process.exit(1);
    });
}
