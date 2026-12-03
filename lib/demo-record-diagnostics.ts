import { DEMO_BOARD_HEADER } from "./planner-path";

function classifySource(value: string | null, targets: Set<string>) {
  if (!value) return "missing";
  if (value === "null") return "opaque";
  try {
    return targets.has(new URL(value).origin) ? "matches" : "different";
  } catch {
    return "invalid";
  }
}

// Keep URLs, tickets, cookies, submitted values and other personal data out of logs.
export async function recordDemoFailure(request: Request, response: Response): Promise<Response> {
  if (response.ok) return response;
  const requestId = crypto.randomUUID();
  const url = new URL(request.url);
  const host = (process.env.VERCEL && request.headers.get("x-forwarded-host")) || request.headers.get("host") || url.host;
  const targets = new Set([url.origin, (process.env.VERCEL ? "https:" : url.protocol) + "//" + host]);
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    targets.add("https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  }

  const body = await response.json().catch(() => null);
  const code = typeof body?.code === "string" && /^DEMO_[A-Z_]{1,48}$/.test(body.code) ? body.code : undefined;
  const fetchSite = request.headers.get("sec-fetch-site");
  const knownSites = ["same-origin", "same-site", "cross-site", "none"];
  const siteCategory = fetchSite && !knownSites.includes(fetchSite) ? "other" : fetchSite;
  console.warn("[demo-board-save-failed]", {
    requestId, status: response.status, code: code ?? "BOARD_ERROR",
    origin: classifySource(request.headers.get("origin"), targets),
    referer: classifySource(request.headers.get("referer"), targets),
    fetchSite: siteCategory || "missing",
    hasDemoHeader: request.headers.get(DEMO_BOARD_HEADER) === "1",
  });
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Request-Id", requestId);
  return Response.json({
    error: typeof body?.error === "string" ? body.error : "기록을 저장하지 못했습니다.",
    ...(code && { code }),
    requestId,
  }, { status: response.status, headers });
}
