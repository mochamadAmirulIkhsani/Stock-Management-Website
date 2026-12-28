import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closePool, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  permissions,
  rolePermissions,
  roles,
  storeSettings,
  users,
} from "@/db/schema";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/password";
import { generateDocumentNumber } from "@/lib/document-numbering";
import { POST as postLogin } from "@/app/api/auth/login/route";
import {
  GET as getNumbering,
  PATCH as patchNumbering,
} from "@/app/api/pengaturan/penomoran-dokumen/route";
import { startTestDatabase, type TestDatabase } from "../helpers/pg-test-harness";
import { getSystemRoleIds } from "../helpers/rbac-test-helper";

function extractCookiePair(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

async function signInAs(identifier: string, password: string): Promise<string> {
  const res = await postLogin(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
    })
  );
  if (res.status !== 200) {
    throw new Error(`Failed to sign in as ${identifier}: ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing set-cookie header");
  return extractCookiePair(setCookie);
}

describe("Document Numbering Engine & Pengaturan Penomoran Dokumen (#44)", () => {
  let testDb: TestDatabase;
  let superAdminCookie: string;
  let viewOnlyCookie: string;
  let stafCookie: string;

  beforeAll(async () => {
    delete process.env.DATABASE_URL;
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.connectionString;
    process.env.AUTH_SECRET = "test-auth-secret-doc-numbering";
    await runMigrations(testDb.connectionString);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      `TRUNCATE TABLE audit_log, document_numbering_counters, store_settings, users RESTART IDENTITY CASCADE`
    );
    await testDb.pool.query(
      `DELETE FROM roles WHERE is_system = false`
    );
    // Reset numbering configs to defaults
    await testDb.pool.query(`
      UPDATE document_numbering_config
      SET
        prefix = doc_type,
        separator = '-',
        date_token = CASE WHEN doc_type IN ('SUP', 'CUS') THEN 'NONE' ELSE 'YYYYMM' END,
        seq_padding = 4,
        reset_cadence = CASE WHEN doc_type IN ('SUP', 'CUS') THEN 'NEVER' ELSE 'MONTHLY' END,
        updated_by = NULL
    `);
    await testDb.pool.query(`
      INSERT INTO system_settings (key, value)
      VALUES ('umum', '{"currency":"IDR","timezone":"Asia/Jakarta","dateFormat":"DD/MM/YYYY","supportContact":null}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
    `);

    const db = getDb();
    const roleIds = await getSystemRoleIds();

    // Custom role with pengaturan:view only
    const [viewRole] = await db
      .insert(roles)
      .values({
        slug: "settings_viewer",
        name: "Pemantau Pengaturan",
        isSystem: false,
      })
      .returning();
    const [permView] = await db
      .select({ id: permissions.id })
      .from(permissions)
      .where(eq(permissions.code, "pengaturan:view"))
      .limit(1);
    await db.insert(rolePermissions).values({
      roleId: viewRole!.id,
      permissionId: permView!.id,
    });

    await db.insert(storeSettings).values({
      businessName: "Toko Uji Penomoran",
      setupCompletedAt: new Date(),
    });
    await db.insert(users).values([
      {
        username: "super_admin",
        email: "super@toko.id",
        passwordHash: hashPassword("AdminSandi123!"),
        roleId: roleIds.super_admin,
        isActive: true,
      },
      {
        username: "settings_view_user",
        email: "view@toko.id",
        passwordHash: hashPassword("ViewSandi123!"),
        roleId: viewRole!.id,
        isActive: true,
      },
      {
        username: "staf_gudang",
        email: "staf@toko.id",
        passwordHash: hashPassword("StafSandi123!"),
        roleId: roleIds.warehouse_staff,
        isActive: true,
      },
    ]);

    superAdminCookie = await signInAs("super_admin", "AdminSandi123!");
    viewOnlyCookie = await signInAs("settings_view_user", "ViewSandi123!");
    stafCookie = await signInAs("staf_gudang", "StafSandi123!");
  });

  afterAll(async () => {
    await closePool();
    await testDb.cleanup();
    delete process.env.DATABASE_URL;
  });

  it("generates strictly unique, gap-free sequential numbers under 25 concurrent PostgreSQL calls", async () => {
    const db = getDb();
    const fixedDate = new Date("2026-06-15T10:00:00.000Z"); // 2026-06 in Asia/Jakarta

    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        db.transaction((tx) =>
          generateDocumentNumber(tx, "ADJ", { date: fixedDate })
        )
      )
    );

    const docNumbers = results.map((r) => r.documentNumber).sort();
    const expected = Array.from(
      { length: 25 },
      (_, i) => `ADJ-202606-${String(i + 1).padStart(4, "0")}`
    );
    expect(docNumbers).toEqual(expected);
    expect(new Set(docNumbers).size).toBe(25);
  });

  it("honors configured timezone for period_key and formats master codes SUP/CUS without date token", async () => {
    const db = getDb();
    // 2026-06-30T18:00:00Z is 2026-07-01 01:00:00 in Asia/Jakarta (+7)
    const boundaryDate = new Date("2026-06-30T18:00:00.000Z");

    const wibResult = await db.transaction((tx) =>
      generateDocumentNumber(tx, "TRF", { date: boundaryDate })
    );
    expect(wibResult.periodKey).toBe("2026-07");
    expect(wibResult.documentNumber).toBe("TRF-202607-0001");

    // Switch Umum timezone to UTC -> same instant is 2026-06
    await testDb.pool.query(`
      INSERT INTO system_settings (key, value)
      VALUES ('umum', '{"currency":"IDR","timezone":"UTC","dateFormat":"DD/MM/YYYY","supportContact":null}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
    `);
    const utcResult = await db.transaction((tx) =>
      generateDocumentNumber(tx, "TRF", { date: boundaryDate })
    );
    expect(utcResult.periodKey).toBe("2026-06");
    expect(utcResult.documentNumber).toBe("TRF-202606-0001");

    // Master codes SUP & CUS use NEVER/NONE
    const sup1 = await db.transaction((tx) => generateDocumentNumber(tx, "SUP"));
    const sup2 = await db.transaction((tx) => generateDocumentNumber(tx, "SUP"));
    const cus1 = await db.transaction((tx) => generateDocumentNumber(tx, "CUS"));
    expect(sup1.documentNumber).toBe("SUP-0001");
    expect(sup2.documentNumber).toBe("SUP-0002");
    expect(cus1.documentNumber).toBe("CUS-0001");
  });

  it("enforces RBAC on GET and PATCH /api/pengaturan/penomoran-dokumen and returns live previews", async () => {
    const unauth = await getNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen")
    );
    expect(unauth.status).toBe(401);

    const stafRes = await getNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
        headers: { Cookie: stafCookie },
      })
    );
    expect(stafRes.status).toBe(403);

    const viewRes = await getNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
        headers: { Cookie: viewOnlyCookie },
      })
    );
    expect(viewRes.status).toBe(200);
    const viewBody = await viewRes.json();
    expect(viewBody.items).toHaveLength(10);
    expect(viewBody.items.find((i: { docType: string }) => i.docType === "SUP")?.preview).toBe(
      "SUP-0001"
    );
    expect(viewBody.items.find((i: { docType: string }) => i.docType === "ADJ")?.preview).toMatch(
      /^ADJ-\d{6}-0001$/
    );

    // view-only cannot PATCH
    const viewPatch = await patchNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: viewOnlyCookie },
        body: JSON.stringify({
          items: [
            {
              docType: "ADJ",
              prefix: "PENY",
              separator: "/",
              dateToken: "YYYY",
              seqPadding: 5,
              resetCadence: "YEARLY",
            },
          ],
        }),
      })
    );
    expect(viewPatch.status).toBe(403);
  });

  it("rejects duplicate prefixes across the 8 operational document types and invalid dateToken/resetCadence pairs", async () => {
    // Duplicate prefix across ADJ and TRF (case-insensitive)
    const dupRes = await patchNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: superAdminCookie },
        body: JSON.stringify({
          items: [
            {
              docType: "ADJ",
              prefix: "DOC",
              separator: "-",
              dateToken: "YYYYMM",
              seqPadding: 4,
              resetCadence: "MONTHLY",
            },
            {
              docType: "TRF",
              prefix: "doc",
              separator: "-",
              dateToken: "YYYYMM",
              seqPadding: 4,
              resetCadence: "MONTHLY",
            },
          ],
        }),
      })
    );
    expect(dupRes.status).toBe(400);

    // Conflict with an existing untouched operational doc type (e.g. changing ADJ prefix to INB)
    const conflictExistingRes = await patchNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: superAdminCookie },
        body: JSON.stringify({
          items: [
            {
              docType: "ADJ",
              prefix: "INB",
              separator: "-",
              dateToken: "YYYYMM",
              seqPadding: 4,
              resetCadence: "MONTHLY",
            },
          ],
        }),
      })
    );
    expect(conflictExistingRes.status).toBe(400);

    // Invalid dateToken / resetCadence pairs
    const invalidPairs = [
      { dateToken: "YYYY", resetCadence: "MONTHLY" },
      { dateToken: "NONE", resetCadence: "MONTHLY" },
      { dateToken: "NONE", resetCadence: "YEARLY" },
    ] as const;

    for (const pair of invalidPairs) {
      const badRes = await patchNumbering(
        new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: superAdminCookie },
          body: JSON.stringify({
            items: [
              {
                docType: "OPN",
                prefix: "OPN",
                separator: "-",
                dateToken: pair.dateToken,
                seqPadding: 4,
                resetCadence: pair.resetCadence,
              },
            ],
          }),
        })
      );
      expect(badRes.status).toBe(400);
    }
  });

  it("applies numbering edits prospectively and records before/after details in audit_log", async () => {
    const db = getDb();
    const date = new Date("2026-08-10T05:00:00.000Z");

    const before = await db.transaction((tx) =>
      generateDocumentNumber(tx, "ADJ", { date })
    );
    expect(before.documentNumber).toBe("ADJ-202608-0001");

    const patchRes = await patchNumbering(
      new Request("http://localhost/api/pengaturan/penomoran-dokumen", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: superAdminCookie },
        body: JSON.stringify({
          items: [
            {
              docType: "ADJ",
              prefix: "PENY",
              separator: "/",
              dateToken: "YYYY",
              seqPadding: 5,
              resetCadence: "YEARLY",
            },
          ],
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    const adjItem = patchBody.items.find(
      (i: { docType: string }) => i.docType === "ADJ"
    );
    expect(adjItem).toMatchObject({
      prefix: "PENY",
      separator: "/",
      dateToken: "YYYY",
      seqPadding: 5,
      resetCadence: "YEARLY",
    });

    const after = await db.transaction((tx) =>
      generateDocumentNumber(tx, "ADJ", { date })
    );
    expect(after.documentNumber).toBe("PENY/2026/00001");

    const auditRows = await testDb.pool.query<{
      action: string;
      actor_username: string;
      details: string;
    }>(`SELECT action, actor_username, details FROM audit_log WHERE action = 'SETTINGS_UPDATE'`);
    expect(auditRows.rows).toHaveLength(1);
    expect(auditRows.rows[0]?.actor_username).toBe("super_admin");
    expect(auditRows.rows[0]?.details).toContain("ADJ");
    expect(auditRows.rows[0]?.details).toContain("PENY");
  });
});
