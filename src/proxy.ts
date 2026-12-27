import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const setupCompleted = await isSetupComplete();

  if (!setupCompleted && pathname !== "/setup") {
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  if (setupCompleted && pathname !== "/login" && pathname !== "/setup") {
    const user = await getSession(request);
    if (!user) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
