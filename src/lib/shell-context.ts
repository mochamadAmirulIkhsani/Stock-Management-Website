import { isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";

export async function getShellBusinessName(): Promise<string> {
  const db = getDb();
  const [settings] = await db
    .select({ businessName: storeSettings.businessName })
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return settings?.businessName ?? "Aplikasi Manajemen Stok";
}
