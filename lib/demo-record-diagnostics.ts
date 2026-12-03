import { AsyncLocalStorage } from "node:async_hooks";
import { DEMO_BOARD_HEADER } from "./planner-path";

type DemoDiagnostics = {
  requestId: string;
  route: string;
  stage: string;
  cause?: string;
};

const requests = new AsyncLocalStorage<DemoDiagnostics>();
const knownCodes = new Set([
  "DEMO_ORIGIN", "DEMO_SESSION_RENEW", "DEMO_RECORD_SCOPE", "DEMO_RECORD_TICKET_EXPIRED", "DEMO_RECORD_TICKET_INVALID", "DEMO_RECORD_UNAVAILABLE",
]);
const errorCodes = new Set([
  "SQLITE_ERROR", "SQLITE_SCHEMA", "SQLITE_BUSY", "SQLITE_LOCKED", "SQLITE_READONLY",
  "SQLITE_CONSTRAINT", "SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_FOREIGNKEY", "SQLITE_CONSTRAINT_NOTNULL",
  "SQLITE_IOERR", "SQLITE_FULL", "SQLITE_CANTOPEN", "SQLITE_AUTH", "SQLITE_PERM",
  "SERVER_ERROR", "URL_INVALID", "URL_SCHEME_NOT_SUPPORTED", "HRANA_WEBSOCKET_ERROR",
  "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT",
]);

function classifyError(error: unknown): string {
  if (!error || typeof error !== "object") return "unknown_error";
  const outer = error as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown };
  const nested = outer.cause && typeof outer.cause === "object" ? outer.cause as typeof outer : undefined;
  for (const value of [outer, nested]) {
    if (typeof value?.message === "string" && /no such (?:table|column)\s*:|has no column named\s/i.test(value.message)) return "db_schema";
  }
  for (const value of [nested, outer]) {
    if (typeof value?.code === "string" && errorCodes.has(value.code)) return value.code;
  }
  if (typeof outer.message === "string" && /^(?:fetch failed|network error)$/i.test(outer.message)) return "network";
  if (outer.name === "AbortError" || outer.name === "TypeError" || outer.name === "RangeError" || outer.name === "SyntaxError") return outer.name;
  return "unknown_error";
}

// Callers pass a fixed stage name. Store only a classification, never the exception or its message.
export function captureDemoFailure(stage: string, error: unknown): boolean {
  const state = requests.getStore();
  if (!state) return false;
  state.stage = stage;
  state.cause = classifyError(error);
  return true;
}

function classifySource(value: string | null, targets: Set<string>) {
  if (!value) return "missing";
  if (value === "null") return "opaque";
  try {
    return targets.has(new URL(value).origin) ? "matches" : "different";
  } catch {
    return "invalid";
  }
}

async function recordFailure(request: Request, response: Response, state: DemoDiagnostics) {
  const url = new URL(request.url);
  const host = (process.env.VERCEL && request.headers.get("x-forwarded-host")) || request.headers.get("host") || url.host;
  const targets = new Set([url.origin, (process.env.VERCEL ? "https:" : url.protocol) + "//" + host]);
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    targets.add("https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  }

  const isJson = /\bjson\b/i.test(response.headers.get("content-type") ?? "");
  const body = isJson ? await response.json().catch(() => null) : null;
  const code = knownCodes.has(body?.code) ? body.code as string : undefined;
  const fetchSite = request.headers.get("sec-fetch-site");
  const knownSites = ["same-origin", "same-site", "cross-site", "none"];
  const knownMethods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
  const boardSave = state.route === "board" && request.method === "POST";
  console.warn(boardSave ? "[demo-board-save-failed]" : "[demo-api-failed]", {
    requestId: state.requestId, route: state.route,
    method: knownMethods.includes(request.method) ? request.method : "other",
    status: response.status, code: code ?? (boardSave ? "BOARD_ERROR" : "DEMO_API_ERROR"),
    stage: state.stage, cause: state.cause ?? (response.status < 500 ? "rejected" : "unclassified"),
    origin: classifySource(request.headers.get("origin"), targets),
    referer: classifySource(request.headers.get("referer"), targets),
    fetchSite: fetchSite && knownSites.includes(fetchSite) ? fetchSite : fetchSite ? "other" : "missing",
    hasDemoHeader: request.headers.get(DEMO_BOARD_HEADER) === "1",
  });
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Request-Id", state.requestId);
  const init = { status: response.status, statusText: response.statusText, headers };
  if (!isJson) return new Response(response.body, init);
  headers.delete("content-length");
  const message = typeof body?.error === "string" ? body.error : "공용 데모 요청을 처리하지 못했습니다.";
  return Response.json({ ...body, error: `${message} (문의 번호 ${state.requestId})`, requestId: state.requestId }, init);
}

// Route is a registered route name or "unknown", never a URL or an arbitrary path.
export function withDemoDiagnostics(
  request: Request,
  route: string,
  run: (at: (stage: string) => void) => Promise<Response>,
  unavailable: () => Response,
) {
  const state: DemoDiagnostics = { requestId: crypto.randomUUID(), route, stage: "dispatch" };
  return requests.run(state, async () => {
    let response: Response;
    try {
      response = await run(stage => { state.stage = stage; });
    } catch (error) {
      captureDemoFailure(state.stage, error);
      response = unavailable();
    }
    if (response.status >= 400) return recordFailure(request, response, state);
    if (state.cause) {
      console.warn("[demo-api-recovered]", {
        requestId: state.requestId, route: state.route, status: response.status, stage: state.stage, cause: state.cause,
      });
      response.headers.set("X-Request-Id", state.requestId);
    }
    return response;
  });
}
