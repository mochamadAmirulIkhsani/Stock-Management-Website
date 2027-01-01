import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { getUploadsDir } from "@/lib/uploads";

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

const DEFAULT_MAX_RESTORE_BYTES = 100 * 1024 * 1024; // 100 MB
const PG_DUMP_SIGNATURE_MARKERS = [
  "PostgreSQL database dump",
  "SET statement_timeout",
  "CREATE TABLE",
];

export type BackupFormat = "sql.gz" | "tar.gz";

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupValidationError";
  }
}

export class RestoreInProgressError extends Error {
  constructor(
    message = "Proses pemulihan lain sedang berjalan. Silakan coba lagi beberapa saat."
  ) {
    super(message);
    this.name = "RestoreInProgressError";
  }
}

declare global {
  var __stockRestoreInProgress: boolean | undefined;
}

export function isRestoreInProgress(): boolean {
  return Boolean(globalThis.__stockRestoreInProgress);
}

export function setRestoreLockForTest(locked: boolean): void {
  globalThis.__stockRestoreInProgress = locked;
}

export function getBackupsDir(): string {
  return process.env.BACKUP_DIR ?? path.resolve(process.cwd(), "backups");
}

export function getMaxRestoreBytes(): number {
  const configured = Number(process.env.BACKUP_MAX_RESTORE_BYTES);
  if (Number.isFinite(configured) && configured > 0) {
    return Math.floor(configured);
  }
  return DEFAULT_MAX_RESTORE_BYTES;
}

export function resolvePgBinary(name: "pg_dump" | "psql"): string {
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
    const candidate = path.join(dir, `${name}${ext}`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return name;
}

export function formatBackupFilename(
  date: Date = new Date(),
  format: BackupFormat = "sql.gz",
  prefix = "backup-stok"
): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${prefix}-${yyyy}${mm}${dd}-${hh}${min}${ss}.${format}`;
}

export function detectBackupFormat(filename: string): BackupFormat | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".sql.gz")) return "sql.gz";
  if (lower.endsWith(".tar.gz")) return "tar.gz";
  return null;
}

export async function createCompressedDbBackup(
  connectionString?: string
): Promise<{ buffer: Buffer; filename: string }> {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const pgDump = resolvePgBinary("pg_dump");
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
    filename: formatBackupFilename(new Date(), "sql.gz"),
  };
}

export async function createFullArchiveBackup(options?: {
  connectionString?: string;
  uploadsDir?: string;
}): Promise<{ buffer: Buffer; filename: string }> {
  const { buffer: dbGzBuffer } = await createCompressedDbBackup(
    options?.connectionString
  );
  const uploadsSource = options?.uploadsDir ?? getUploadsDir();
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "stock-backup-"));

  try {
    const stagingDir = path.join(tempRoot, "stage");
    const stagedUploads = path.join(stagingDir, "uploads");
    await fsp.mkdir(stagedUploads, { recursive: true });
    await fsp.writeFile(path.join(stagingDir, "db.sql.gz"), dbGzBuffer);

    if (fs.existsSync(uploadsSource)) {
      await fsp.cp(uploadsSource, stagedUploads, { recursive: true });
    }

    const archivePath = path.join(tempRoot, "archive.tar.gz");
    await execFileAsync("tar", [
      "-czf",
      archivePath,
      "-C",
      stagingDir,
      "db.sql.gz",
      "uploads",
    ]);

    const buffer = await fsp.readFile(archivePath);
    return {
      buffer,
      filename: formatBackupFilename(new Date(), "tar.gz"),
    };
  } finally {
    await fsp.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

function validateSqlDumpSignature(sqlBuffer: Buffer): void {
  const headerSample = sqlBuffer.subarray(0, 16 * 1024).toString("utf8");
  const hasMarker = PG_DUMP_SIGNATURE_MARKERS.some((marker) =>
    headerSample.includes(marker)
  );
  if (!hasMarker) {
    throw new BackupValidationError(
      "File tidak memiliki tanda dump PostgreSQL yang valid."
    );
  }
  if (/(^|\r?\n)\s*\\!/.test(sqlBuffer.toString("utf8"))) {
    throw new BackupValidationError(
      "File dump SQL ditolak karena mengandung perintah shell meta-command (\\!) yang tidak diizinkan."
    );
  }
}

function assertSafeArchiveEntryPath(entry: string): void {
  if (!entry || entry.includes("\0")) {
    throw new BackupValidationError("Arsip berisi entri path yang tidak valid.");
  }
  if (
    entry.startsWith("/") ||
    entry.startsWith("\\") ||
    /^[A-Za-z]:/.test(entry)
  ) {
    throw new BackupValidationError(
      "Arsip ditolak karena mengandung path absolut."
    );
  }
  const segments = entry.split(/[/\\]+/);
  if (segments.some((seg) => seg === "..")) {
    throw new BackupValidationError(
      "Arsip ditolak karena mengandung path traversal (..)."
    );
  }
}

async function validateTarArchiveEntries(archivePath: string): Promise<string[]> {
  let listStdout: string;
  let verboseStdout: string;
  try {
    const [listRes, verboseRes] = await Promise.all([
      execFileAsync("tar", ["-tzf", archivePath], {
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
      }),
      execFileAsync("tar", ["-tvzf", archivePath], {
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
      }),
    ]);
    listStdout = listRes.stdout;
    verboseStdout = verboseRes.stdout;
  } catch {
    throw new BackupValidationError(
      "Arsip .tar.gz rusak atau tidak dapat dibaca."
    );
  }

  const entries = listStdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new BackupValidationError("Arsip .tar.gz kosong.");
  }

  for (const entry of entries) {
    assertSafeArchiveEntryPath(entry);
  }

  const verboseLines = verboseStdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of verboseLines) {
    if (line.startsWith("l") || line.startsWith("h")) {
      throw new BackupValidationError(
        "Arsip ditolak karena mengandung symbolic link atau hard link."
      );
    }
  }

  return entries;
}

async function runPsqlRestore(
  sqlBuffer: Buffer,
  connectionString: string
): Promise<void> {
  const psql = resolvePgBinary("psql");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(psql, ["-v", "ON_ERROR_STOP=1", connectionString], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `psql gagal dengan kode keluar ${code}: ${stderr.slice(0, 500)}`
          )
        );
      }
    });

    child.stdin.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code !== "EPIPE") {
        reject(err);
      }
    });
    child.stdin.write(sqlBuffer);
    child.stdin.end();
  });
}

async function copyUploadsSafely(
  sourceDir: string,
  targetDir: string
): Promise<number> {
  const resolvedTarget = path.resolve(targetDir);
  await fsp.mkdir(resolvedTarget, { recursive: true });
  let count = 0;

  async function walk(currentSrc: string, relDir: string): Promise<void> {
    const items = await fsp.readdir(currentSrc, { withFileTypes: true });
    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      const srcPath = path.join(currentSrc, item.name);
      const nextRel = relDir ? path.join(relDir, item.name) : item.name;
      const destPath = path.resolve(resolvedTarget, nextRel);

      if (
        destPath !== resolvedTarget &&
        !destPath.startsWith(resolvedTarget + path.sep)
      ) {
        throw new BackupValidationError(
          "Path file uploads keluar dari direktori tujuan."
        );
      }

      if (item.isDirectory()) {
        await fsp.mkdir(destPath, { recursive: true });
        await walk(srcPath, nextRel);
      } else if (item.isFile()) {
        await fsp.mkdir(path.dirname(destPath), { recursive: true });
        await fsp.copyFile(srcPath, destPath);
        count += 1;
      }
    }
  }

  await walk(sourceDir, "");
  return count;
}

export interface RestoreBackupInput {
  fileBuffer: Buffer;
  filename: string;
  connectionString?: string;
  uploadsDir?: string;
  backupsDir?: string;
  afterRestore?: (result: RestoreBackupResult) => Promise<void>;
}

export interface RestoreBackupResult {
  format: BackupFormat;
  safetySnapshotFilename: string;
  safetySnapshotPath: string;
  restoredUploadsCount: number;
}

export async function executeRestoreBackup(
  input: RestoreBackupInput
): Promise<RestoreBackupResult> {
  if (globalThis.__stockRestoreInProgress) {
    throw new RestoreInProgressError();
  }

  const format = detectBackupFormat(input.filename);
  if (!format) {
    throw new BackupValidationError(
      "Ekstensi file tidak didukung. Gunakan file cadangan .sql.gz atau .tar.gz."
    );
  }

  const maxBytes = getMaxRestoreBytes();
  if (input.fileBuffer.length === 0) {
    throw new BackupValidationError("File cadangan kosong.");
  }
  if (input.fileBuffer.length > maxBytes) {
    throw new BackupValidationError(
      `Ukuran file cadangan melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`
    );
  }

  const url = input.connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  globalThis.__stockRestoreInProgress = true;
  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "stock-restore-"));

  try {
    let sqlBuffer: Buffer;
    let uploadsSourceDir: string | null = null;
    const maxOutputLength = Math.min(maxBytes * 10, 500 * 1024 * 1024);

    if (format === "sql.gz") {
      try {
        sqlBuffer = await gunzipAsync(input.fileBuffer, { maxOutputLength });
      } catch {
        throw new BackupValidationError(
          "File .sql.gz rusak atau tidak dapat didekompresi."
        );
      }
      validateSqlDumpSignature(sqlBuffer);
    } else {
      const archivePath = path.join(tempRoot, "upload.tar.gz");
      const extractDir = path.join(tempRoot, "extracted");
      await fsp.mkdir(extractDir, { recursive: true });
      await fsp.writeFile(archivePath, input.fileBuffer);

      await validateTarArchiveEntries(archivePath);
      await execFileAsync("tar", ["-xzf", archivePath, "-C", extractDir]);

      const dbGzPath = path.join(extractDir, "db.sql.gz");
      if (!fs.existsSync(dbGzPath) || !(await fsp.lstat(dbGzPath)).isFile()) {
        throw new BackupValidationError(
          "File db.sql.gz tidak ditemukan di dalam arsip .tar.gz."
        );
      }

      try {
        sqlBuffer = await gunzipAsync(await fsp.readFile(dbGzPath), {
          maxOutputLength,
        });
      } catch {
        throw new BackupValidationError(
          "File db.sql.gz di dalam arsip rusak atau tidak dapat didekompresi."
        );
      }
      validateSqlDumpSignature(sqlBuffer);

      const directUploadsDir = path.join(extractDir, "uploads");
      const innerUploadsTar = path.join(extractDir, "uploads.tar.gz");
      if (
        fs.existsSync(directUploadsDir) &&
        (await fsp.lstat(directUploadsDir)).isDirectory()
      ) {
        uploadsSourceDir = directUploadsDir;
      } else if (
        fs.existsSync(innerUploadsTar) &&
        (await fsp.lstat(innerUploadsTar)).isFile()
      ) {
        // Also support archives generated by scripts/backup.sh
        await validateTarArchiveEntries(innerUploadsTar);
        const innerUploadsDir = path.join(tempRoot, "inner-uploads");
        await fsp.mkdir(innerUploadsDir, { recursive: true });
        await execFileAsync("tar", ["-xzf", innerUploadsTar, "-C", innerUploadsDir]);
        uploadsSourceDir = innerUploadsDir;
      }
    }

    // Create automatic local pre-restore safety snapshot before modifying DB
    const backupsDir = input.backupsDir ?? getBackupsDir();
    await fsp.mkdir(backupsDir, { recursive: true });
    const safetySnapshot = await createCompressedDbBackup(url);
    const safetySnapshotFilename = formatBackupFilename(
      new Date(),
      "sql.gz",
      "pre-restore"
    );
    const safetySnapshotPath = path.join(backupsDir, safetySnapshotFilename);
    await fsp.writeFile(safetySnapshotPath, safetySnapshot.buffer);

    // Execute PostgreSQL restore
    await runPsqlRestore(sqlBuffer, url);

    // Restore uploads directory if present in .tar.gz
    let restoredUploadsCount = 0;
    if (uploadsSourceDir) {
      restoredUploadsCount = await copyUploadsSafely(
        uploadsSourceDir,
        input.uploadsDir ?? getUploadsDir()
      );
    }

    const result: RestoreBackupResult = {
      format,
      safetySnapshotFilename,
      safetySnapshotPath,
      restoredUploadsCount,
    };

    if (input.afterRestore) {
      await input.afterRestore(result);
    }

    return result;
  } finally {
    globalThis.__stockRestoreInProgress = false;
    await fsp.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}
