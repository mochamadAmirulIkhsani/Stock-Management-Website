import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";
import { runMigrations } from "@/db/migrate";
import { closePool } from "@/db";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { GET as getBackup } from "@/app/api/admin/backup/route";
import { GET as getBackupHistory } from "@/app/api/admin/backup/history/route";
import { POST as postRestore } from "@/app/api/admin/restore/route";
import { POST as postKategori } from "@/app/api/kategori/route";
import { setRestoreLockForTest } from "@/lib/backup";

function buildTarGzBuffer(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, Math.min(entry.name.length, 100), "utf8");
    header.write("0000644\0", 100, 8, "ascii");
    header.write("0000000\0", 108, 8, "ascii");
    header.write("0000000\0", 116, 8, "ascii");
    const sizeOctal = entry.content.length.toString(8).padStart(11, "0") + "\0";
    header.write(sizeOctal, 124, 12, "ascii");
    const mtimeOctal = Math.floor(Date.now() / 1000).toString(8).padStart(11, "0") + "\0";
    header.write(mtimeOctal, 136, 12, "ascii");
    header.write("        ", 148, 8, "ascii");
    header.write("0", 156, 1, "ascii");
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");

    blocks.push(header);
    blocks.push(entry.content);
    const remainder = entry.content.length % 512;
    if (remainder !== 0) {
      blocks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(blocks));
}

function makeRestoreRequest(options: {
  cookie?: string;
  file?: { name: string; content: Buffer; type?: string };
  confirmationText?: string;
  password?: string;
}): Request {
  const form = new FormData();
  if (options.file) {
    form.append(
      "file",
      new File([new Uint8Array(options.file.content)], options.file.name, {
        type: options.file.type ?? "application/gzip",
      })
    );
  }
  if (options.confirmationText !== undefined) {
    form.append("confirmationText", options.confirmationText);
  }
  if (options.password !== undefined) {
    form.append("password", options.password);
  }

  return new Request("http://localhost/api/admin/restore", {
    method: "POST",
    headers: options.cookie ? { cookie: options.cookie } : undefined,
    body: form,
  });
}

describe("M5.6 Cadangan & Pemulihan In-App (#72)", () => {
  let testDb: TestDatabase;
  let uploadsDir: string;
  let backupsDir: string;
  let adminId: number;
  let stafId: number;
  let adminCookie: string;
  let stafCookie: string;
  const adminPassword = "SandiSuperAdmin72!";

  beforeAll(async () => {
    process.env.AUTH_SECRET = "test-secret-m5-6-backup-restore";
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-m56-uploads-"));
    backupsDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-m56-backups-"));
    process.env.UPLOADS_DIR = uploadsDir;
    process.env.BACKUP_DIR = backupsDir;

    await testDb.pool.query(
      "TRUNCATE TABLE audit_log, mutasi_stok, barang, kategori, satuan, store_settings, users RESTART IDENTITY CASCADE"
    );

    const roleIds = await getSystemRoleIds();
    const pwHash = hashPassword(adminPassword);
    const adminRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active, session_version)
       VALUES ('admin72', 'admin72@example.id', $1, $2, true, 1)
       RETURNING id`,
      [pwHash, roleIds.super_admin]
    );
    adminId = adminRes.rows[0].id;

    const stafRes = await testDb.pool.query<{ id: number }>(
      `INSERT INTO users (username, email, password_hash, role_id, is_active, session_version)
       VALUES ('staf72', 'staf72@example.id', $1, $2, true, 1)
       RETURNING id`,
      [pwHash, roleIds.warehouse_staff]
    );
    stafId = stafRes.rows[0].id;

    adminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(adminId, 1)}`;
    stafCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(stafId, 1)}`;

    await testDb.pool.query(
      `INSERT INTO store_settings (business_name, address_contact, logo_path, setup_completed_at)
       VALUES ('Toko Cadangan M56', 'Jl. Cadangan No. 72', '/api/uploads/logo-uji.png', NOW())`
    );
    fs.writeFileSync(path.join(uploadsDir, "logo-uji.png"), Buffer.from("PNG_LOGO_CONTENT_72"));
  });

  afterEach(() => {
    fs.rmSync(uploadsDir, { recursive: true, force: true });
    fs.rmSync(backupsDir, { recursive: true, force: true });
  });

  afterAll(async () => {
    delete process.env.DATABASE_URL;
    delete process.env.UPLOADS_DIR;
    delete process.env.BACKUP_DIR;
    await closePool();
    await testDb.cleanup();
  });

  describe("Slice 1: Backup download (.sql.gz & .tar.gz) and history", () => {
    it("downloads .tar.gz full archive bundling db.sql.gz and uploads/ and logs BACKUP_DOWNLOAD", async () => {
      const res = await getBackup(
        new Request("http://localhost/api/admin/backup?format=tar.gz", {
          headers: { cookie: adminCookie },
        })
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/gzip");
      expect(res.headers.get("content-disposition")).toMatch(
        /attachment;\s*filename="backup-stok-.*\.tar\.gz"/
      );

      const archiveBuf = Buffer.from(await res.arrayBuffer());
      const inspectDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-m56-inspect-"));
      try {
        const archivePath = path.join(inspectDir, "full.tar.gz");
        fs.writeFileSync(archivePath, archiveBuf);
        const entries = execFileSync("tar", ["-tzf", archivePath], {
          encoding: "utf8",
        })
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);

        expect(entries.some((e) => e === "db.sql.gz" || e === "./db.sql.gz")).toBe(true);
        expect(entries.some((e) => e.includes("uploads/logo-uji.png"))).toBe(true);

        execFileSync("tar", ["-xzf", archivePath, "-C", inspectDir]);
        const sqlText = zlib
          .gunzipSync(fs.readFileSync(path.join(inspectDir, "db.sql.gz")))
          .toString("utf8");
        expect(sqlText).toContain("Toko Cadangan M56");
        expect(
          fs.readFileSync(path.join(inspectDir, "uploads", "logo-uji.png"), "utf8")
        ).toBe("PNG_LOGO_CONTENT_72");
      } finally {
        fs.rmSync(inspectDir, { recursive: true, force: true });
      }
    });

    it("rejects unsupported format query param with 400", async () => {
      const res = await getBackup(
        new Request("http://localhost/api/admin/backup?format=zip", {
          headers: { cookie: adminCookie },
        })
      );
      expect(res.status).toBe(400);
    });

    it("returns recent BACKUP_DOWNLOAD and BACKUP_RESTORE events from Log Sistem via GET /api/admin/backup/history", async () => {
      const unauthRes = await getBackupHistory(
        new Request("http://localhost/api/admin/backup/history")
      );
      expect(unauthRes.status).toBe(401);

      const stafRes = await getBackupHistory(
        new Request("http://localhost/api/admin/backup/history", {
          headers: { cookie: stafCookie },
        })
      );
      expect(stafRes.status).toBe(403);

      // Trigger one download first
      const dlRes = await getBackup(
        new Request("http://localhost/api/admin/backup?format=sql.gz", {
          headers: { cookie: adminCookie },
        })
      );
      expect(dlRes.status).toBe(200);

      // Insert an unrelated audit log to verify filtering
      await testDb.pool.query(
        `INSERT INTO audit_log (stream, actor_user_id, actor_username, action, details)
         VALUES ('USER_ACTIVITY', $1, 'admin72', 'LOGIN_SUCCESS', 'Login biasa')`,
        [adminId]
      );

      const historyRes = await getBackupHistory(
        new Request("http://localhost/api/admin/backup/history", {
          headers: { cookie: adminCookie },
        })
      );
      expect(historyRes.status).toBe(200);
      const body = (await historyRes.json()) as {
        items: Array<{ action: string; actorUsername: string; details: string | null }>;
      };
      expect(body.items).toHaveLength(1);
      expect(body.items[0].action).toBe("BACKUP_DOWNLOAD");
      expect(body.items[0].actorUsername).toBe("admin72");
    });
  });

  describe("Slice 2: Restore validation, auth, path traversal, and lock guards", () => {
    const validSqlGz = zlib.gzipSync(
      Buffer.from("-- PostgreSQL database dump\nSET statement_timeout = 0;\nCREATE TABLE dummy (id int);\n")
    );

    it("rejects unauthenticated (401) and non-cadangan:manage users (403)", async () => {
      const unauthRes = await postRestore(
        makeRestoreRequest({
          file: { name: "backup.sql.gz", content: validSqlGz },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(unauthRes.status).toBe(401);

      const stafRes = await postRestore(
        makeRestoreRequest({
          cookie: stafCookie,
          file: { name: "backup.sql.gz", content: validSqlGz },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(stafRes.status).toBe(403);
    });

    it("rejects wrong confirmation keyword (400) and wrong password (403) without modifying DB", async () => {
      const wrongKeywordRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "backup.sql.gz", content: validSqlGz },
          confirmationText: "RESTORE",
          password: adminPassword,
        })
      );
      expect(wrongKeywordRes.status).toBe(400);

      const wrongPassRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "backup.sql.gz", content: validSqlGz },
          confirmationText: "PULIHKAN",
          password: "SandiSalah999!",
        })
      );
      expect([401, 403]).toContain(wrongPassRes.status);

      // DB untouched
      const storeRow = await testDb.pool.query<{ business_name: string }>(
        "SELECT business_name FROM store_settings LIMIT 1"
      );
      expect(storeRow.rows[0].business_name).toBe("Toko Cadangan M56");
    });

    it("rejects invalid extension, corrupt gzip, non-PostgreSQL dump signature, and oversized file with 400", async () => {
      const badExtRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "backup.zip", content: validSqlGz },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(badExtRes.status).toBe(400);

      const corruptGzRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "corrupt.sql.gz", content: Buffer.from("not-a-gzip-stream") },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(corruptGzRes.status).toBe(400);

      const badSignatureRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: {
            name: "fake.sql.gz",
            content: zlib.gzipSync(Buffer.from("hello world not a pg dump")),
          },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(badSignatureRes.status).toBe(400);

      process.env.BACKUP_MAX_RESTORE_BYTES = "32";
      try {
        const tooBigRes = await postRestore(
          makeRestoreRequest({
            cookie: adminCookie,
            file: { name: "big.sql.gz", content: validSqlGz },
            confirmationText: "PULIHKAN",
            password: adminPassword,
          })
        );
        expect(tooBigRes.status).toBe(400);
      } finally {
        delete process.env.BACKUP_MAX_RESTORE_BYTES;
      }
    });

    it("rejects .tar.gz archives containing path traversal (..) or absolute paths with 400", async () => {
      const traversalArchive = buildTarGzBuffer([
        { name: "db.sql.gz", content: validSqlGz },
        { name: "uploads/../../evil.txt", content: Buffer.from("pwned") },
      ]);
      const traversalRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "evil-rel.tar.gz", content: traversalArchive },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(traversalRes.status).toBe(400);

      const absArchive = buildTarGzBuffer([
        { name: "db.sql.gz", content: validSqlGz },
        { name: "/etc/evil.txt", content: Buffer.from("pwned") },
      ]);
      const absRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "evil-abs.tar.gz", content: absArchive },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(absRes.status).toBe(400);
    });

    it("rejects SQL dump containing psql shell-escape meta-command (\\!) with 400", async () => {
      const evilSqlGz = zlib.gzipSync(
        Buffer.from(
          "-- PostgreSQL database dump\nSET statement_timeout = 0;\n\\! echo pwned\n"
        )
      );
      const evilRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "evil-meta.sql.gz", content: evilSqlGz },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(evilRes.status).toBe(400);
    });

    it("returns 503 when another restore is already in progress and blocks concurrent mutating APIs", async () => {
      setRestoreLockForTest(true);
      try {
        const lockedRes = await postRestore(
          makeRestoreRequest({
            cookie: adminCookie,
            file: { name: "backup.sql.gz", content: validSqlGz },
            confirmationText: "PULIHKAN",
            password: adminPassword,
          })
        );
        expect(lockedRes.status).toBe(503);

        const concurrentWriteRes = await postKategori(
          new Request("http://localhost/api/kategori", {
            method: "POST",
            headers: {
              cookie: adminCookie,
              "content-type": "application/json",
            },
            body: JSON.stringify({ name: "Blokir Saat Restore" }),
          })
        );
        expect(concurrentWriteRes.status).toBe(503);
      } finally {
        setRestoreLockForTest(false);
      }
    });
  });

  describe("Slice 3: Real end-to-end restore on isolated PostgreSQL database", () => {
    it("creates pre-restore safety snapshot, restores .tar.gz DB + uploads/, revokes all sessions, and logs BACKUP_RESTORE", async () => {
      // 1. Download a real .tar.gz backup of initial state
      const backupRes = await getBackup(
        new Request("http://localhost/api/admin/backup?format=tar.gz", {
          headers: { cookie: adminCookie },
        })
      );
      expect(backupRes.status).toBe(200);
      const archiveBuf = Buffer.from(await backupRes.arrayBuffer());

      // 2. Mutate live DB and uploads directory
      await testDb.pool.query(
        "UPDATE store_settings SET business_name = 'Toko Setelah Diubah'"
      );
      fs.writeFileSync(
        path.join(uploadsDir, "logo-uji.png"),
        Buffer.from("CORRUPTED_LOGO")
      );

      // 3. Execute controlled in-app restore
      const restoreRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "backup-stok-test.tar.gz", content: archiveBuf },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(restoreRes.status).toBe(200);
      const restoreBody = (await restoreRes.json()) as {
        ok: boolean;
        format: string;
        safetySnapshotFilename: string;
        restoredUploadsCount: number;
        sessionsRevoked: boolean;
      };
      expect(restoreBody.ok).toBe(true);
      expect(restoreBody.format).toBe("tar.gz");
      expect(restoreBody.sessionsRevoked).toBe(true);
      expect(restoreBody.restoredUploadsCount).toBeGreaterThanOrEqual(1);
      expect(restoreBody.safetySnapshotFilename).toMatch(
        /^pre-restore-\d{8}-\d{6}\.sql\.gz$/
      );

      // Caller's session cookie is cleared
      const setCookie = restoreRes.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie.toLowerCase()).toContain("max-age=0");

      // 4. Verify pre-restore safety snapshot on disk captured the pre-restore state
      const snapshotPath = path.join(backupsDir, restoreBody.safetySnapshotFilename);
      expect(fs.existsSync(snapshotPath)).toBe(true);
      const snapshotSql = zlib
        .gunzipSync(fs.readFileSync(snapshotPath))
        .toString("utf8");
      expect(snapshotSql).toContain("Toko Setelah Diubah");

      // 5. Verify DB and uploads/ were restored to the backup state
      const storeRow = await testDb.pool.query<{ business_name: string }>(
        "SELECT business_name FROM store_settings LIMIT 1"
      );
      expect(storeRow.rows[0].business_name).toBe("Toko Cadangan M56");
      expect(
        fs.readFileSync(path.join(uploadsDir, "logo-uji.png"), "utf8")
      ).toBe("PNG_LOGO_CONTENT_72");

      // 6. Verify all active sessions were revoked (session_version incremented)
      const userVersions = await testDb.pool.query<{
        username: string;
        session_version: number;
      }>("SELECT username, session_version FROM users ORDER BY id ASC");
      for (const row of userVersions.rows) {
        expect(row.session_version).toBeGreaterThan(1);
      }

      const staleSessionRes = await getBackupHistory(
        new Request("http://localhost/api/admin/backup/history", {
          headers: { cookie: adminCookie },
        })
      );
      expect(staleSessionRes.status).toBe(401);

      // 7. Verify BACKUP_RESTORE is recorded in Log Sistem and visible via history API
      const freshAdminVersion = userVersions.rows.find(
        (u) => u.username === "admin72"
      )!.session_version;
      const freshAdminCookie = `${SESSION_COOKIE_NAME}=${createSessionToken(
        adminId,
        freshAdminVersion
      )}`;
      const historyRes = await getBackupHistory(
        new Request("http://localhost/api/admin/backup/history", {
          headers: { cookie: freshAdminCookie },
        })
      );
      expect(historyRes.status).toBe(200);
      const historyBody = (await historyRes.json()) as {
        items: Array<{ action: string; actorUsername: string; details: string | null }>;
      };
      expect(historyBody.items[0].action).toBe("BACKUP_RESTORE");
      expect(historyBody.items[0].actorUsername).toBe("admin72");
      expect(historyBody.items[0].details).toContain(
        restoreBody.safetySnapshotFilename
      );
    });

    it("restores a .sql.gz database-only backup cleanly", async () => {
      const backupRes = await getBackup(
        new Request("http://localhost/api/admin/backup?format=sql.gz", {
          headers: { cookie: adminCookie },
        })
      );
      expect(backupRes.status).toBe(200);
      const sqlGzBuf = Buffer.from(await backupRes.arrayBuffer());

      await testDb.pool.query(
        "UPDATE store_settings SET business_name = 'Toko Sebelum Restore SQL'"
      );

      const restoreRes = await postRestore(
        makeRestoreRequest({
          cookie: adminCookie,
          file: { name: "backup-stok-only.sql.gz", content: sqlGzBuf },
          confirmationText: "PULIHKAN",
          password: adminPassword,
        })
      );
      expect(restoreRes.status).toBe(200);
      const body = (await restoreRes.json()) as {
        ok: boolean;
        format: string;
        restoredUploadsCount: number;
      };
      expect(body.ok).toBe(true);
      expect(body.format).toBe("sql.gz");
      expect(body.restoredUploadsCount).toBe(0);

      const storeRow = await testDb.pool.query<{ business_name: string }>(
        "SELECT business_name FROM store_settings LIMIT 1"
      );
      expect(storeRow.rows[0].business_name).toBe("Toko Cadangan M56");
    });
  });
});
