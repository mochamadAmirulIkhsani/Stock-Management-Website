import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { runMigrations } from "@/db/migrate";

const REPO_ROOT = process.cwd();

function findBash(): string {
  const candidates = [
    process.env.BASH_BIN,
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "/bin/bash",
    "/usr/bin/bash",
  ].filter((v): v is string => Boolean(v));

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "bash";
}

function findPgBinDir(): string {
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
    if (fs.existsSync(path.join(dir, process.platform === "win32" ? "pg_dump.exe" : "pg_dump"))) {
      return dir;
    }
  }
  return "";
}

function toBashPath(p: string): string {
  if (process.platform !== "win32") return p;
  return p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
}

describe("Handover Scripts & Packaging (#19)", () => {
  const bashBin = findBash();
  const pgBinDir = findPgBinDir();
  let testDb: TestDatabase;
  let tempRoot: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    await runMigrations(testDb.connectionString);
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "stock-t19-scripts-"));
  });

  afterAll(async () => {
    if (tempRoot && fs.existsSync(tempRoot)) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
    await testDb.cleanup();
  });

  it("init-env.sh generates unique random AUTH_SECRET and PostgreSQL credentials and refuses overwrite without --force", () => {
    const dirA = path.join(tempRoot, "env-a");
    const dirB = path.join(tempRoot, "env-b");
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });

    const examplePath = path.join(REPO_ROOT, ".env.example");
    fs.copyFileSync(examplePath, path.join(dirA, ".env.example"));
    fs.copyFileSync(examplePath, path.join(dirB, ".env.example"));

    const scriptPath = toBashPath(path.join(REPO_ROOT, "scripts", "init-env.sh"));

    execFileSync(bashBin, [scriptPath], { cwd: dirA, stdio: "pipe" });
    execFileSync(bashBin, [scriptPath], { cwd: dirB, stdio: "pipe" });

    const envA = fs.readFileSync(path.join(dirA, ".env"), "utf8");
    const envB = fs.readFileSync(path.join(dirB, ".env"), "utf8");

    const secretA = envA.match(/^AUTH_SECRET=(.+)$/m)?.[1]?.trim() ?? "";
    const secretB = envB.match(/^AUTH_SECRET=(.+)$/m)?.[1]?.trim() ?? "";
    const passA = envA.match(/^POSTGRES_PASSWORD=(.+)$/m)?.[1]?.trim() ?? "";
    const passB = envB.match(/^POSTGRES_PASSWORD=(.+)$/m)?.[1]?.trim() ?? "";

    expect(secretA.length).toBeGreaterThanOrEqual(32);
    expect(secretB.length).toBeGreaterThanOrEqual(32);
    expect(secretA).not.toBe(secretB);
    expect(passA.length).toBeGreaterThanOrEqual(16);
    expect(passA).not.toBe(passB);
    expect(envA).toContain(`:${passA}@`);

    // Refuses overwrite without --force
    expect(() => execFileSync(bashBin, [scriptPath], { cwd: dirA, stdio: "pipe" })).toThrow();
  });

  it("backup.sh and restore.sh create compressed DB+uploads archives, prune old backups, and restore real PostgreSQL data", async () => {
    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, setup_completed_at)
       VALUES ('Toko Backup Restore', 'Jl. Restore No. 1', NOW())`
    );

    const workDir = path.join(tempRoot, "backup-restore-work");
    const backupsDir = path.join(workDir, "backups");
    const uploadsDir = path.join(workDir, "uploads");
    const shimBinDir = path.join(workDir, "bin");
    const dockerLog = path.join(workDir, "docker.log");

    fs.mkdirSync(backupsDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.mkdirSync(shimBinDir, { recursive: true });

    fs.writeFileSync(path.join(uploadsDir, "logo-uji.txt"), "logo-binary-content");

    // Old backup (20 days ago) should be pruned when retention is 14 days
    const oldBackup = path.join(backupsDir, "backup-20200101-000000.tar.gz");
    fs.writeFileSync(oldBackup, "old");
    const twentyDaysAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    fs.utimesSync(oldBackup, twentyDaysAgo, twentyDaysAgo);

    // Docker shim that records docker compose invocations
    fs.writeFileSync(
      path.join(shimBinDir, "docker"),
      `#!/usr/bin/env bash
echo "$*" >> "${toBashPath(dockerLog)}"
exit 0
`,
      { mode: 0o755 }
    );

    const env = {
      ...process.env,
      PATH: `${toBashPath(shimBinDir)}:${pgBinDir ? `${toBashPath(pgBinDir)}:` : ""}${process.env.PATH ?? ""}`,
      DATABASE_URL: testDb.connectionString,
      BACKUP_DIR: toBashPath(backupsDir),
      UPLOADS_DIR: toBashPath(uploadsDir),
      BACKUP_RETENTION_DAYS: "14",
    };

    const backupScript = toBashPath(path.join(REPO_ROOT, "scripts", "backup.sh"));
    execFileSync(bashBin, [backupScript], { cwd: workDir, env, stdio: "pipe" });

    expect(fs.existsSync(oldBackup)).toBe(false);

    const createdArchives = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith("backup-") && f.endsWith(".tar.gz"));
    expect(createdArchives).toHaveLength(1);

    const archivePath = path.join(backupsDir, createdArchives[0]);

    // Mutate DB & uploads to simulate data loss
    await testDb.pool.query("TRUNCATE TABLE store_settings RESTART IDENTITY CASCADE");
    fs.rmSync(path.join(uploadsDir, "logo-uji.txt"));

    const restoreScript = toBashPath(path.join(REPO_ROOT, "scripts", "restore.sh"));
    execFileSync(bashBin, [restoreScript, toBashPath(archivePath), "--yes"], {
      cwd: workDir,
      env,
      stdio: "pipe",
    });

    const restoredSettings = await testDb.pool.query<{ business_name: string }>(
      "SELECT business_name FROM store_settings"
    );
    expect(restoredSettings.rows).toHaveLength(1);
    expect(restoredSettings.rows[0].business_name).toBe("Toko Backup Restore");
    expect(fs.readFileSync(path.join(uploadsDir, "logo-uji.txt"), "utf8")).toBe(
      "logo-binary-content"
    );

    const dockerCalls = fs.readFileSync(dockerLog, "utf8");
    expect(dockerCalls).toContain("compose stop app");
    expect(dockerCalls).toContain("compose start app");
  });

  it("update.sh validates SemVer tag, runs pre-update backup, pulls image, runs idempotent migrate, and restarts app", () => {
    const workDir = path.join(tempRoot, "update-work");
    const backupsDir = path.join(workDir, "backups");
    const uploadsDir = path.join(workDir, "uploads");
    const shimBinDir = path.join(workDir, "bin");
    const dockerLog = path.join(workDir, "docker.log");

    fs.mkdirSync(backupsDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.mkdirSync(shimBinDir, { recursive: true });

    fs.copyFileSync(path.join(REPO_ROOT, ".env.example"), path.join(workDir, ".env"));

    fs.writeFileSync(
      path.join(shimBinDir, "docker"),
      `#!/usr/bin/env bash
echo "$*" >> "${toBashPath(dockerLog)}"
exit 0
`,
      { mode: 0o755 }
    );

    const env = {
      ...process.env,
      PATH: `${toBashPath(shimBinDir)}:${pgBinDir ? `${toBashPath(pgBinDir)}:` : ""}${process.env.PATH ?? ""}`,
      DATABASE_URL: testDb.connectionString,
      BACKUP_DIR: toBashPath(backupsDir),
      UPLOADS_DIR: toBashPath(uploadsDir),
      BACKUP_SCRIPT: toBashPath(path.join(REPO_ROOT, "scripts", "backup.sh")),
    };

    const updateScript = toBashPath(path.join(REPO_ROOT, "scripts", "update.sh"));

    // Rejects missing tag or 'latest'
    expect(() => execFileSync(bashBin, [updateScript], { cwd: workDir, env, stdio: "pipe" })).toThrow();
    expect(() =>
      execFileSync(bashBin, [updateScript, "latest"], { cwd: workDir, env, stdio: "pipe" })
    ).toThrow();

    // Accepts explicit SemVer tag
    execFileSync(bashBin, [updateScript, "v1.2.3"], { cwd: workDir, env, stdio: "pipe" });

    const updatedEnv = fs.readFileSync(path.join(workDir, ".env"), "utf8");
    expect(updatedEnv).toContain("APP_VERSION=v1.2.3");

    const dockerCalls = fs.readFileSync(dockerLog, "utf8").trim().split(/\r?\n/);
    expect(dockerCalls).toEqual(
      expect.arrayContaining([
        "compose pull app",
        "compose run --rm app npm run db:migrate",
        "compose up -d app",
      ])
    );

    // Pre-update backup was created
    const backups = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith("backup-") && f.endsWith(".tar.gz"));
    expect(backups.length).toBeGreaterThanOrEqual(1);
  });

  it("routes backup.sh, restore.sh, and update.sh to docker compose exec -T db when .env sets @db:5432 on host", () => {
    const workDir = path.join(tempRoot, "vps-host-db-routing");
    const backupsDir = path.join(workDir, "backups");
    const uploadsDir = path.join(workDir, "uploads");
    const shimBinDir = path.join(workDir, "bin");
    const dockerLog = path.join(workDir, "docker.log");

    fs.mkdirSync(backupsDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.mkdirSync(shimBinDir, { recursive: true });

    fs.copyFileSync(path.join(REPO_ROOT, ".env.example"), path.join(workDir, ".env"));
    fs.writeFileSync(path.join(uploadsDir, "sample.txt"), "ok");

    // Docker shim that records calls and produces valid gzipped SQL output for pg_dump
    fs.writeFileSync(
      path.join(shimBinDir, "docker"),
      `#!/usr/bin/env bash
echo "$*" >> "${toBashPath(dockerLog)}"
if [[ "$*" == *"pg_dump"* ]]; then
  echo "-- mock sql dump"
fi
exit 0
`,
      { mode: 0o755 }
    );

    // Fail-fast shims for host pg_dump/psql so we prove they are NOT invoked for @db:5432
    for (const cmd of ["pg_dump", "psql"]) {
      fs.writeFileSync(
        path.join(shimBinDir, cmd),
        `#!/usr/bin/env bash
echo "ERROR: host ${cmd} should not be called for .env @db:5432" >&2
exit 99
`,
        { mode: 0o755 }
      );
    }

    const hostEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${toBashPath(shimBinDir)}:${process.env.PATH ?? ""}`,
      BACKUP_DIR: toBashPath(backupsDir),
      UPLOADS_DIR: toBashPath(uploadsDir),
      BACKUP_SCRIPT: toBashPath(path.join(REPO_ROOT, "scripts", "backup.sh")),
    };
    delete hostEnv.DATABASE_URL;
    delete hostEnv.PGHOST;

    const backupScript = toBashPath(path.join(REPO_ROOT, "scripts", "backup.sh"));
    execFileSync(bashBin, [backupScript], { cwd: workDir, env: hostEnv, stdio: "pipe" });

    const createdArchives = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith("backup-") && f.endsWith(".tar.gz"));
    expect(createdArchives).toHaveLength(1);

    const restoreScript = toBashPath(path.join(REPO_ROOT, "scripts", "restore.sh"));
    execFileSync(
      bashBin,
      [restoreScript, toBashPath(path.join(backupsDir, createdArchives[0])), "--yes"],
      { cwd: workDir, env: hostEnv, stdio: "pipe" }
    );

    const updateScript = toBashPath(path.join(REPO_ROOT, "scripts", "update.sh"));
    execFileSync(bashBin, [updateScript, "v1.2.4"], {
      cwd: workDir,
      env: hostEnv,
      stdio: "pipe",
    });

    const dockerCalls = fs.readFileSync(dockerLog, "utf8");
    expect(dockerCalls).toContain("compose exec -T db pg_dump");
    expect(dockerCalls).toContain("compose exec -T db psql");
  });

  it("includes Dockerfile, docker-compose.yml, Caddyfile, .env.example, entrypoint.sh, and 3 Indonesian handover guides with 5-point checklist", () => {
    const requiredFiles = [
      "Dockerfile",
      "docker-compose.yml",
      "Caddyfile",
      ".env.example",
      "scripts/entrypoint.sh",
      "scripts/init-env.sh",
      "scripts/backup.sh",
      "scripts/restore.sh",
      "scripts/update.sh",
      "docs/handover/PANDUAN-DEPLOY-DAN-SERAH-TERIMA.md",
      "docs/handover/PANDUAN-PENGGUNA.md",
      "docs/handover/OPERASIONAL-VPS.md",
    ];

    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(REPO_ROOT, rel)), `Missing ${rel}`).toBe(true);
    }

    const compose = fs.readFileSync(path.join(REPO_ROOT, "docker-compose.yml"), "utf8");
    expect(compose).toContain("ghcr.io");
    expect(compose).toContain("postgres");
    expect(compose).toContain("caddy");
    expect(compose).toContain("uploads_data");
    expect(compose).toContain("pg_data");

    const opsGuide = fs.readFileSync(
      path.join(REPO_ROOT, "docs/handover/OPERASIONAL-VPS.md"),
      "utf8"
    );
    expect(opsGuide).toMatch(/5[\s-]poin|checklist/i);
  });
});
