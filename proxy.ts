import { NextResponse, type NextRequest } from "next/server";
import { getAuth } from "@/lib/auth/server";

// Neon Auth's middleware completes OAuth (session verifier exchange) and refreshes
// session cookies. Every page is public, so its "redirect to login" for guests is
// turned back into a pass-through.
const GUEST_SENTINEL = "/__neon-auth-guest";

let handler: ((request: NextRequest) => Promise<Response>) | undefined;

export default async function proxy(request: NextRequest) {
  if (!process.env.NEON_AUTH_BASE_URL || !process.env.NEON_AUTH_COOKIE_SECRET) return NextResponse.next();
  handler ??= getAuth().middleware({ loginUrl: GUEST_SENTINEL });
  const response = await handler(request);
  const location = response.headers.get("location");
  if (location && new URL(location, request.url).pathname === GUEST_SENTINEL) {
    const next = NextResponse.next();
    for (const cookie of response.headers.getSetCookie()) next.headers.append("Set-Cookie", cookie);
    return next;
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icons/).*)"],
};
