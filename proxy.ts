import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { demoVisitCookieName, readDemoVisit, secureVisitCookie } from "@/lib/demo-visit";

const setupFlag = "demo_setup";
const privateHeaders = { "Cache-Control": "private, no-store" };

export function proxy(request: NextRequest) {
  if (request.method !== "GET") return NextResponse.next();
  const name = demoVisitCookieName(request.headers, new URL(request.url));
  if (!name) return NextResponse.next();
  const visit = readDemoVisit(request.headers, name);
  const destination = request.nextUrl.clone();
  if (destination.searchParams.has(setupFlag)) {
    // A blocked/invalid cookie reaches the page's retry screen, with no room allocation or redirect loop.
    if (!visit) return NextResponse.next();
    destination.searchParams.delete(setupFlag);
    return NextResponse.redirect(destination, { status: 307, headers: privateHeaders });
  }
  if (visit) return NextResponse.next();
  if (request.headers.has("next-router-prefetch") || request.headers.has("next-router-segment-prefetch") ||
      /prefetch/i.test([request.headers.get("purpose"), request.headers.get("sec-purpose")].join(" "))) {
    return new NextResponse(null, { status: 204, headers: privateHeaders });
  }

  // Confirm the browser retained its cookie before the server renders and materializes a copy.
  destination.searchParams.set(setupFlag, "1");
  const response = NextResponse.redirect(destination, { status: 307, headers: privateHeaders });
  response.cookies.set(name, randomBytes(32).toString("hex"), {
    httpOnly: true, secure: name === secureVisitCookie, sameSite: "lax", path: "/", maxAge: 30 * 24 * 60 * 60,
  });
  return response;
}

export const config = {
  matcher: ["/demo", "/demo/calendar", "/demo/activity", "/demo/analysis", "/demo/achievements", "/demo/watch-link"],
};
