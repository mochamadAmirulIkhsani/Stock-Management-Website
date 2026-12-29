import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { canAccessRoute, resolveLegacyRedirect } from "@/lib/navigation";
import { isSetupComplete } from "@/lib/setup";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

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

  if (setupCompleted) {
    const legacy = resolveLegacyRedirect(pathname, search);
    if (legacy) {
      return NextResponse.redirect(
        new URL(legacy.destination, request.url),
        legacy.status
      );
    }

    if (pathname !== "/login" && pathname !== "/setup" && pathname !== "/forbidden") {
      const user = await getSession(request);
      if (!user) {
        return NextResponse.redirect(new URL("/login", request.url));
      }

      if (!canAccessRoute(user, pathname)) {
        return NextResponse.rewrite(new URL("/forbidden", request.url), {
          status: 403,
        });
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
