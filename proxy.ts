import type { NextRequest } from "next/server";
import { getAuth } from "@/lib/auth/server";

let handler: ((request: NextRequest) => Promise<Response>) | undefined;

export default function proxy(request: NextRequest) {
  handler ??= getAuth().middleware({ loginUrl: "/auth/sign-in" });
  return handler(request);
}

export const config = {
  matcher: ["/play/:path*"],
};
