import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { satuan, storeSettings, users } from "@/db/schema";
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
}

export async function isSetupComplete(): Promise<boolean> {
  const db = getDb();
  const [adminUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "ADMIN"), eq(users.isActive, true)))
    .limit(1);

  if (!adminUser) {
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
): Promise<{ adminUserId: number }> {
  const db = getDb();
  const passwordHash = hashPassword(input.password);

  return db.transaction(async (tx) => {
    // Serialize concurrent setup requests across transactions
    await tx.execute(sql`SELECT pg_advisory_xact_lock(711001)`);

    const [existingAdmin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "ADMIN"))
      .limit(1);

    const [existingSettings] = await tx
      .select({ id: storeSettings.id })
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1);

    if (existingAdmin || existingSettings) {
      throw new SetupAlreadyCompletedError();
    }

    const [createdAdmin] = await tx
      .insert(users)
      .values({
        username: input.username,
        email: input.email,
        passwordHash,
        role: "ADMIN",
        isActive: true,
      })
      .returning({ id: users.id });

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

    return { adminUserId: createdAdmin.id };
  });
}
