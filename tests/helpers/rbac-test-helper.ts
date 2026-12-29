import { getDb } from "@/db";
import { roles } from "@/db/schema";

export interface SystemRoleIdMap {
  super_admin: number;
  admin: number;
  warehouse_manager: number;
  warehouse_staff: number;
  purchasing_staff: number;
  viewer: number;
}

export async function getSystemRoleIds(): Promise<SystemRoleIdMap> {
  const db = getDb();
  const rows = await db.select({ id: roles.id, slug: roles.slug }).from(roles);
  const map = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
  return {
    super_admin: map.super_admin,
    admin: map.admin,
    warehouse_manager: map.warehouse_manager,
    warehouse_staff: map.warehouse_staff,
    purchasing_staff: map.purchasing_staff,
    viewer: map.viewer,
  };
}
