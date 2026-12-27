import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(zlib.gzip);

function resolvePgDumpBinary(): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  const candidates = [
    process.env.PG_BIN_DIR,
    ...(process.platform === "win32"
      ? [
          "C:\\Program Files\\PostgreSQL\\18\\bin",
          "C:\\Program Files\\PostgreSQL\\17\\bin",
          "C:\\Program Files\\PostgreSQL\\16\\bin",
        ]
      : []),
  ].filter((v): v is string => Boolean(v));

  for (const dir of candidates) {
    const candidate = path.join(dir, `pg_dump${ext}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return "pg_dump";
}

export function formatBackupFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `backup-stok-${yyyy}${mm}${dd}-${hh}${min}${ss}.sql.gz`;
}

export async function createCompressedDbBackup(
  connectionString?: string
): Promise<{ buffer: Buffer; filename: string }> {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const pgDump = resolvePgDumpBinary();
  const { stdout } = await execFileAsync(
    pgDump,
    ["--no-owner", "--no-privileges", "--clean", "--if-exists", url],
    {
      encoding: "buffer",
      maxBuffer: 100 * 1024 * 1024,
    }
  );

  const gzBuffer = await gzipAsync(stdout);
  return {
    buffer: gzBuffer,
    filename: formatBackupFilename(),
  };
}
