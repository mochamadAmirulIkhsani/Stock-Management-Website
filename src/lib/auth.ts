import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users, type User } from "@/db/schema";

export const SESSION_COOKIE_NAME = "stock_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type UserRole = User["role"];

export interface SessionPayload {
  userId: number;
  role: UserRole;
  exp: number;
}

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  role: UserRole;
}

export class UnauthorizedError extends Error {
  constructor(message = "Silakan masuk terlebih dahulu.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "Akses ditolak. Anda tidak memiliki izin untuk tindakan ini.") {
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
      console.warn("AUTH_SECRET tidak disetel; menggunakan secret sementara untuk proses ini.");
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

export function createSessionToken(userId: number, role: UserRole): string {
  const payload: SessionPayload = {
    userId,
    role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = signPayload(encodedPayload);
  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;

    if (
      typeof parsed.userId !== "number" ||
      !Number.isInteger(parsed.userId) ||
      (parsed.role !== "ADMIN" && parsed.role !== "STAF") ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return {
      userId: parsed.userId,
      role: parsed.role,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(
  res: NextResponse,
  userId: number,
  role: UserRole,
  req?: Request
): void {
  const token = createSessionToken(userId, role);
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(req),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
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

function parseCookieHeader(cookieHeader: string | null, name: string): string | undefined {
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

export async function getSessionTokenFromRequest(req?: Request): Promise<string | undefined> {
  if (req) {
    return parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  }
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}

export async function getSession(req?: Request): Promise<SessionUser | null> {
  const token = await getSessionTokenFromRequest(req);
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.id, payload.userId))
    .limit(1);

  if (!user || !user.isActive) {
    return null;
  }

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
  };
}

export async function requireAuth(req?: Request): Promise<SessionUser> {
  const user = await getSession(req);
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}

export async function requireRole(
  allowedRoles: readonly UserRole[],
  req?: Request
): Promise<SessionUser> {
  const user = await requireAuth(req);
  if (!allowedRoles.includes(user.role)) {
    throw new ForbiddenError(
      allowedRoles.length === 1 && allowedRoles[0] === "ADMIN"
        ? "Akses ditolak. Hanya Admin yang diizinkan."
        : "Akses ditolak. Anda tidak memiliki izin untuk tindakan ini."
    );
  }
  return user;
}

export function authErrorResponse(err: unknown): NextResponse | null {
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
    .select()
    .from(users)
    .where(
      or(
        eq(users.username, normalized),
        eq(sql`lower(${users.email})`, normalized.toLowerCase())
      )
    )
    .limit(1);
  return user ?? null;
}
