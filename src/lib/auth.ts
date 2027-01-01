import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissions, rolePermissions, roles, users } from "@/db/schema";
import { isRestoreInProgress, RestoreInProgressError } from "@/lib/backup";
import {
  ALL_PERMISSION_CODES,
  SYSTEM_ROLE_SLUGS,
  type PermissionCode,
} from "@/lib/rbac";
import { getKeamananSettings } from "@/lib/system-settings";

export const SESSION_COOKIE_NAME = "stock_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionPayload {
  userId: number;
  sessionVersion: number;
  exp: number;
}

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  namaLengkap: string | null;
  roleId: number;
  roleSlug: string;
  roleName: string;
  isSuperAdmin: boolean;
  permissions: PermissionCode[];
  sessionVersion: number;
}

export class UnauthorizedError extends Error {
  constructor(message = "Silakan masuk terlebih dahulu.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(
    message = "Akses ditolak. Anda tidak memiliki izin untuk tindakan ini."
  ) {
    super(message);
    this.name = "ForbiddenError";
  }
}

declare global {
  var __fallbackAuthSecret: string | undefined;
}

function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (!globalThis.__fallbackAuthSecret) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "AUTH_SECRET tidak disetel; menggunakan secret sementara untuk proses ini."
      );
    }
    globalThis.__fallbackAuthSecret = randomBytes(32).toString("hex");
  }
  return globalThis.__fallbackAuthSecret;
}

export function isHttpsRequest(req?: Request): boolean {
  if (!req) return false;
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function shouldUseSecureCookie(req?: Request): boolean {
  return process.env.NODE_ENV === "production" && isHttpsRequest(req);
}

function signPayload(encodedPayload: string): string {
  return createHmac("sha256", getAuthSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createSessionToken(
  userId: number,
  sessionVersion: number,
  ttlSeconds: number = SESSION_TTL_SECONDS
): string {
  const payload: SessionPayload = {
    userId,
    sessionVersion,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(
  token: string | undefined | null
): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = signPayload(encodedPayload);
  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (
    sigBuf.length !== expectedBuf.length ||
    !timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;

    if (
      typeof parsed.userId !== "number" ||
      !Number.isInteger(parsed.userId) ||
      typeof parsed.sessionVersion !== "number" ||
      !Number.isInteger(parsed.sessionVersion) ||
      parsed.sessionVersion < 1 ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return {
      userId: parsed.userId,
      sessionVersion: parsed.sessionVersion,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(
  res: NextResponse,
  userId: number,
  sessionVersion: number,
  req?: Request,
  ttlSeconds: number = SESSION_TTL_SECONDS
): void {
  const token = createSessionToken(userId, sessionVersion, ttlSeconds);
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(req),
    path: "/",
    maxAge: ttlSeconds,
  });
}

export function clearSessionCookie(res: NextResponse, req?: Request): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(req),
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
}

function parseCookieHeader(
  cookieHeader: string | null,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export async function getSessionTokenFromRequest(
  req?: Request
): Promise<string | undefined> {
  if (req) {
    return parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  }
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}

export async function loadSessionUserById(
  userId: number
): Promise<
  (SessionUser & { isActive: boolean; lastActivityAt: Date | null }) | null
> {
  const db = getDb();
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      namaLengkap: users.namaLengkap,
      roleId: users.roleId,
      roleSlug: roles.slug,
      roleName: roles.name,
      isActive: users.isActive,
      lastActivityAt: users.lastActivityAt,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (!row) {
    return null;
  }

  const isSuperAdmin = row.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN;
  let userPermissions: PermissionCode[];

  if (isSuperAdmin) {
    userPermissions = [...ALL_PERMISSION_CODES];
  } else {
    const permRows = await db
      .select({ code: permissions.code })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, row.roleId));
    userPermissions = permRows.map((p) => p.code as PermissionCode);
  }

  return {
    id: row.id,
    username: row.username,
    email: row.email,
    namaLengkap: row.namaLengkap,
    roleId: row.roleId,
    roleSlug: row.roleSlug,
    roleName: row.roleName,
    isSuperAdmin,
    permissions: userPermissions,
    sessionVersion: row.sessionVersion,
    isActive: row.isActive,
    lastActivityAt: row.lastActivityAt,
  };
}

export async function getSession(req?: Request): Promise<SessionUser | null> {
  const token = await getSessionTokenFromRequest(req);
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const user = await loadSessionUserById(payload.userId);
  if (!user || !user.isActive || user.sessionVersion !== payload.sessionVersion) {
    return null;
  }

  const now = new Date();
  const keamanan = await getKeamananSettings();
  const idleTimeoutMs = keamanan.idleTimeoutMinutes * 60_000;

  if (
    user.lastActivityAt !== null &&
    now.getTime() - user.lastActivityAt.getTime() > idleTimeoutMs
  ) {
    return null;
  }

  const db = getDb();
  await db
    .update(users)
    .set({ lastActivityAt: now })
    .where(eq(users.id, user.id));

  const {
    isActive: _isActive,
    lastActivityAt: _lastActivityAt,
    ...sessionUser
  } = user;
  void _isActive;
  void _lastActivityAt;
  return sessionUser;
}

export function hasPermission(
  user: Pick<SessionUser, "roleSlug" | "isSuperAdmin" | "permissions">,
  permission: PermissionCode
): boolean {
  if (user.isSuperAdmin || user.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return true;
  }
  return user.permissions.includes(permission);
}

export function hasAnyPermission(
  user: Pick<SessionUser, "roleSlug" | "isSuperAdmin" | "permissions">,
  required: readonly PermissionCode[]
): boolean {
  if (user.isSuperAdmin || user.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return true;
  }
  return required.some((perm) => user.permissions.includes(perm));
}

export function hasAllPermissions(
  user: Pick<SessionUser, "roleSlug" | "isSuperAdmin" | "permissions">,
  required: readonly PermissionCode[]
): boolean {
  if (user.isSuperAdmin || user.roleSlug === SYSTEM_ROLE_SLUGS.SUPER_ADMIN) {
    return true;
  }
  return required.every((perm) => user.permissions.includes(perm));
}

export async function requireAuth(req?: Request): Promise<SessionUser> {
  if (req && isRestoreInProgress()) {
    const method = req.method.toUpperCase();
    if (
      method === "POST" ||
      method === "PUT" ||
      method === "PATCH" ||
      method === "DELETE"
    ) {
      let pathname = "";
      try {
        pathname = new URL(req.url).pathname;
      } catch {
        pathname = "";
      }
      if (pathname !== "/api/admin/restore") {
        throw new RestoreInProgressError(
          "Sistem sedang melakukan pemulihan cadangan. Operasi perubahan data sementara diblokir."
        );
      }
    }
  }
  const user = await getSession(req);
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}

export async function requirePermission(
  permission: PermissionCode,
  req?: Request
): Promise<SessionUser> {
  const user = await requireAuth(req);
  if (!hasPermission(user, permission)) {
    throw new ForbiddenError();
  }
  return user;
}

export async function requireAnyPermission(
  required: readonly PermissionCode[],
  req?: Request
): Promise<SessionUser> {
  const user = await requireAuth(req);
  if (!hasAnyPermission(user, required)) {
    throw new ForbiddenError();
  }
  return user;
}

export async function requireAllPermissions(
  required: readonly PermissionCode[],
  req?: Request
): Promise<SessionUser> {
  const user = await requireAuth(req);
  if (!hasAllPermissions(user, required)) {
    throw new ForbiddenError();
  }
  return user;
}

export function authErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof RestoreInProgressError) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: err.message }, { status: 401 });
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: err.message }, { status: 403 });
  }
  return null;
}

export async function findUserByIdentifier(identifier: string) {
  const normalized = identifier.trim();
  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      namaLengkap: users.namaLengkap,
      passwordHash: users.passwordHash,
      roleId: users.roleId,
      roleSlug: roles.slug,
      roleName: roles.name,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      lastActivityAt: users.lastActivityAt,
      failedLoginCount: users.failedLoginCount,
      firstFailedLoginAt: users.firstFailedLoginAt,
      lockedUntil: users.lockedUntil,
      sessionVersion: users.sessionVersion,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(
      or(
        eq(users.username, normalized),
        eq(sql`lower(${users.email})`, normalized.toLowerCase())
      )
    )
    .limit(1);
  return user ?? null;
}
