import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { roles, satuan, storeSettings, users } from "@/db/schema";
import { SYSTEM_ROLE_SLUGS } from "@/lib/rbac";
import { hashPassword } from "./password";

export const DEFAULT_INDONESIAN_SATUAN = [
  "pcs",
  "dus",
  "pack",
  "lusin",
  "kg",
  "gram",
  "liter",
  "meter",
] as const;

export class SetupAlreadyCompletedError extends Error {
  constructor() {
    super("Pengaturan awal sudah selesai dan terkunci permanen.");
    this.name = "SetupAlreadyCompletedError";
  }
}

export interface CompleteSetupInput {
  businessName: string;
  addressContact: string | null;
  logoPath: string | null;
  username: string;
  email: string;
  password: string;
  namaLengkap?: string | null;
}

export async function isSetupComplete(): Promise<boolean> {
  const db = getDb();
  const [superAdminUser] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(
      and(
        eq(roles.slug, SYSTEM_ROLE_SLUGS.SUPER_ADMIN),
        eq(users.isActive, true)
      )
    )
    .limit(1);

  if (!superAdminUser) {
    return false;
  }

  const [settings] = await db
    .select({ id: storeSettings.id })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return Boolean(settings);
}

export async function completeInitialSetup(
  input: CompleteSetupInput
): Promise<{ adminUserId: number; sessionVersion: number }> {
  const db = getDb();
  const passwordHash = hashPassword(input.password);

  return db.transaction(async (tx) => {
    // Serialize concurrent setup requests across transactions
    await tx.execute(sql`SELECT pg_advisory_xact_lock(711001)`);

    const [superAdminRole] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.slug, SYSTEM_ROLE_SLUGS.SUPER_ADMIN))
      .limit(1);

    if (!superAdminRole) {
      throw new Error(
        "Peran sistem 'Super Admin' belum tersedia. Jalankan migrasi database terlebih dahulu."
      );
    }

    const [existingSuperAdmin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.roleId, superAdminRole.id))
      .limit(1);

    const [existingSettings] = await tx
      .select({ id: storeSettings.id })
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1);

    if (existingSuperAdmin || existingSettings) {
      throw new SetupAlreadyCompletedError();
    }

    const [createdAdmin] = await tx
      .insert(users)
      .values({
        username: input.username,
        email: input.email,
        namaLengkap: input.namaLengkap ?? null,
        passwordHash,
        roleId: superAdminRole.id,
        isActive: true,
        sessionVersion: 1,
      })
      .returning({ id: users.id, sessionVersion: users.sessionVersion });

    await tx.insert(storeSettings).values({
      businessName: input.businessName,
      addressContact: input.addressContact,
      logoPath: input.logoPath,
      setupCompletedAt: new Date(),
    });

    await tx
      .insert(satuan)
      .values(DEFAULT_INDONESIAN_SATUAN.map((name) => ({ name })))
      .onConflictDoNothing();

    return {
      adminUserId: createdAdmin.id,
      sessionVersion: createdAdmin.sessionVersion,
    };
  });
}
