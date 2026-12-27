import { asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles, users } from "@/db/schema";
import {
  ALL_PERMISSION_CODES,
  PERMISSION_CATALOG,
  SYSTEM_ROLE_SLUGS,
  type PermissionCode,
} from "@/lib/rbac";

export interface RoleSummary {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isWildcard: boolean;
  userCount: number;
  permissions: PermissionCode[];
  createdAt: string;
  updatedAt: string;
}

export interface PermissionItem {
  id: number;
  code: PermissionCode;
  module: string;
  description: string;
}

export interface PermissionGroup {
  module: string;
  permissions: PermissionItem[];
}

export async function listRolesWithCounts(): Promise<RoleSummary[]> {
  const db = getDb();
  const [roleRows, userCountRows, rpRows] = await Promise.all([
    db.select().from(roles).orderBy(asc(roles.id)),
    db
      .select({
        roleId: users.roleId,
        count: sql<number>`count(*)::int`,
      })
      .from(users)
      .groupBy(users.roleId),
    db
      .select({
        roleId: rolePermissions.roleId,
        code: permissions.code,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id)),
  ]);

  const userCountByRoleId = new Map<number, number>();
  for (const row of userCountRows) {
    userCountByRoleId.set(row.roleId, Number(row.count));
  }

  const permsByRoleId = new Map<number, PermissionCode[]>();
  for (const row of rpRows) {
    const existing = permsByRoleId.get(row.roleId) ?? [];
    existing.push(row.code as PermissionCode);
    permsByRoleId.set(row.roleId, existing);
  }

  return roleRows.map((role) => {
    const isWildcard = role.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN;
    return {
      id: role.id,
      slug: role.slug,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      isWildcard,
      userCount: userCountByRoleId.get(role.id) ?? 0,
      permissions: isWildcard
        ? [...ALL_PERMISSION_CODES]
        : (permsByRoleId.get(role.id) ?? []),
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    };
  });
}

export async function getRoleWithDetailsById(
  roleId: number
): Promise<RoleSummary | null> {
  const db = getDb();
  const [role] = await db
    .select()
    .from(roles)
    .where(eq(roles.id, roleId))
    .limit(1);

  if (!role) return null;

  const isWildcard = role.slug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN;
  const [[countRow], rpRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.roleId, role.id)),
    isWildcard
      ? Promise.resolve([])
      : db
          .select({ code: permissions.code })
          .from(rolePermissions)
          .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
          .where(eq(rolePermissions.roleId, role.id)),
  ]);

  return {
    id: role.id,
    slug: role.slug,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    isWildcard,
    userCount: Number(countRow?.count ?? 0),
    permissions: isWildcard
      ? [...ALL_PERMISSION_CODES]
      : rpRows.map((r) => r.code as PermissionCode),
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

export async function getGroupedPermissionsCatalog(): Promise<{
  permissions: PermissionItem[];
  groups: PermissionGroup[];
}> {
  const db = getDb();
  const dbPerms = await db.select().from(permissions).orderBy(asc(permissions.id));
  const byCode = new Map(dbPerms.map((p) => [p.code, p]));

  const orderedItems: PermissionItem[] = [];
  const groupsMap = new Map<string, PermissionItem[]>();

  for (const catalogEntry of PERMISSION_CATALOG) {
    const dbRow = byCode.get(catalogEntry.code);
    if (!dbRow) continue;
    const item: PermissionItem = {
      id: dbRow.id,
      code: dbRow.code as PermissionCode,
      module: dbRow.module,
      description: dbRow.description,
    };
    orderedItems.push(item);
    const list = groupsMap.get(item.module) ?? [];
    list.push(item);
    groupsMap.set(item.module, list);
  }

  const groups: PermissionGroup[] = Array.from(groupsMap.entries()).map(
    ([module, perms]) => ({
      module,
      permissions: perms,
    })
  );

  return { permissions: orderedItems, groups };
}
