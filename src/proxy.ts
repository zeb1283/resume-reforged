import { NextResponse, type NextRequest } from "next/server";

import { checkLocalRequest } from "@/lib/http/request-guard";

// Local-only request guard; the policy lives in checkLocalRequest.
export function proxy(request: NextRequest) {
  const verdict = checkLocalRequest({
    method: request.method,
    host: request.headers.get("host"),
    origin: request.headers.get("origin"),
    secFetchSite: request.headers.get("sec-fetch-site"),
  });
  if (!verdict.ok) {
    return new NextResponse(verdict.reason, {
      status: 403,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
