import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";

export interface TestDatabase {
  connectionString: string;
  pool: Pool;
  cleanup: () => Promise<void>;
}

function findPgBinDir(): string {
  const candidates = [
    process.env.PG_BIN_DIR,
    "C:\\Program Files\\PostgreSQL\\18\\bin",
    "C:\\Program Files\\PostgreSQL\\17\\bin",
    "C:\\Program Files\\PostgreSQL\\16\\bin",
  ].filter((v): v is string => Boolean(v));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "initdb.exe")) || fs.existsSync(path.join(dir, "initdb"))) {
      return dir;
    }
  }
  return "";
}

function pgBin(binDir: string, name: string): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  return binDir ? path.join(binDir, `${name}${ext}`) : name;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error("Could not determine free port")));
      }
    });
  });
}

export async function startTestDatabase(): Promise<TestDatabase> {
  if (process.env.DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    return {
      connectionString: process.env.DATABASE_URL,
      pool,
      cleanup: async () => {
        await pool.end();
      },
    };
  }

  const binDir = findPgBinDir();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-pg-test-"));
  const port = await getFreePort();

  execFileSync(
    pgBin(binDir, "initdb"),
    ["-D", dataDir, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"],
    { stdio: "pipe" }
  );

  const logFile = path.join(dataDir, "postgres.log");
  execFileSync(
    pgBin(binDir, "pg_ctl"),
    [
      "-D",
      dataDir,
      "-l",
      logFile,
      "-w",
      "-o",
      `-p ${port} -h 127.0.0.1 -k ""`,
      "start",
    ],
    { stdio: "ignore" }
  );

  const adminConn = `postgresql://postgres@127.0.0.1:${port}/postgres`;
  const adminPool = new Pool({ connectionString: adminConn });
  await adminPool.query("CREATE DATABASE stock_test");
  await adminPool.end();

  const connectionString = `postgresql://postgres@127.0.0.1:${port}/stock_test`;
  const pool = new Pool({ connectionString });

  const cleanup = async () => {
    await pool.end();
    try {
      execFileSync(pgBin(binDir, "pg_ctl"), ["-D", dataDir, "-m", "fast", "stop"], {
        stdio: "ignore",
      });
    } catch {
      // ignore if already stopped
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  };

  return { connectionString, pool, cleanup };
}
