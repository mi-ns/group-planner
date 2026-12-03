import * as activity from "@/app/api/activity/route";
import * as activityPhoto from "@/app/api/activity/photo/route";
import * as board from "@/app/api/board/route";
import * as comments from "@/app/api/comments/route";
import { GET as member } from "@/app/api/member/route";
import * as posts from "@/app/api/posts/route";
import * as postPhoto from "@/app/api/posts/photo/route";
import * as reports from "@/app/api/reports/route";
import * as trash from "@/app/api/trash/route";
import * as watchLink from "@/app/api/watch-link/route";
import { getPublicDemoMember } from "@/app/demo-group";
import { sameOrigin, withPublicDemoSession, type MemberSession } from "@/app/member-auth";
import { withDemoDiagnostics } from "@/lib/demo-record-diagnostics";
import { verifyDemoRecordTicket } from "@/lib/demo-record-ticket";
import { Buffer } from "node:buffer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Handler = (request: Request) => Promise<Response>;
type RouteContext = { params: Promise<{ path: string[] }> };

const routes = new Map<string, Record<string, Handler>>([
  ["activity", { GET: activity.GET, POST: activity.POST, DELETE: activity.DELETE }],
  ["activity/photo", { GET: activityPhoto.GET }],
  ["board", { GET: board.GET, POST: board.POST }],
  ["comments", { GET: comments.GET, POST: comments.POST, PATCH: comments.PATCH, DELETE: comments.DELETE }],
  ["member", { GET: member }],
  ["posts", { GET: posts.GET, POST: posts.POST, PUT: posts.PUT, PATCH: posts.PATCH, DELETE: posts.DELETE }],
  ["posts/photo", { GET: postPhoto.GET }],
  ["reports", { POST: reports.POST }],
  ["trash", { GET: trash.GET, POST: trash.POST }],
  ["watch-link", { GET: watchLink.GET, POST: watchLink.POST, PATCH: watchLink.PATCH, DELETE: watchLink.DELETE }],
]);

function failure(message: string, status: number, headers: Record<string, string> = {}, code?: string) {
  return Response.json({ error: message, code }, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

type RecordBody = Record<string, unknown>;

function isObject(value: unknown): value is RecordBody {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isSelfRecord(body: RecordBody, member: MemberSession) {
  if (body.groupId !== member.groupId || (body.userId !== undefined && body.userId !== member.userId)) return false;
  if (body.action === "setSharedRecord" || body.action === "setPersonalRecord") return true;
  return body.action === "saveDayRecords" && body.userId === member.userId &&
    Array.isArray(body.entries) && body.entries.length > 0 && body.entries.length <= 100 &&
    body.entries.every(entry => isObject(entry) &&
      (entry.userId === undefined || entry.userId === member.userId) &&
      (entry.groupId === undefined || entry.groupId === member.groupId));
}

async function readTicketBody(request: Request): Promise<RecordBody | null> {
  const maxBytes = 64 * 1024;
  if (!request.body || Number(request.headers.get("content-length")) > maxBytes) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
    return isObject(body) ? body : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function publicApi(request: Request, path: string, at: (stage: string) => void) {
  const handlers = routes.get(path);
  if (!handlers) return failure("공용 데모에서 제공하지 않는 기능입니다.", 404);

  const method = request.method === "HEAD" ? "GET" : request.method;
  const handler = handlers[method];
  if (!handler) {
    return failure("공용 데모에서 제공하지 않는 작업입니다.", 405, { Allow: Object.keys(handlers).join(", ") });
  }
  const boardSave = path === "board" && method === "POST";
  at("origin");
  const originApproved = method === "GET" || await sameOrigin(request, true);
  let body: RecordBody | null = null;
  if (!originApproved) {
    if (boardSave) body = await readTicketBody(request);
    if (!body || body._demoRecordTicket === undefined) {
      return failure("요청 출처를 확인하지 못했습니다. 브라우저에서 공용 데모 주소를 직접 연 뒤 다시 시도해 주세요.", 403, {}, "DEMO_ORIGIN");
    }
  }
  // Device submissions use their own bearer credentials on the regular Shortcut API.
  if (path === "watch-link" && request.headers.has("authorization")) {
    return failure("기기 데이터는 단축어 전용 주소로 전송해 주세요.", 403);
  }

  at("demo.member");
  const user = await getPublicDemoMember();
  if (!user) return failure("시연 계정을 사용할 수 없습니다.", 403);

  if (body) {
    at("ticket.verify");
    if (!isSelfRecord(body, user)) {
      return failure("공용 데모 계정 본인의 기록만 저장할 수 있습니다.", 403, {}, "DEMO_RECORD_SCOPE");
    }
    const proof = await verifyDemoRecordTicket(body._demoRecordTicket, user);
    if (proof === "expired") return failure("저장 권한이 만료되었습니다.", 403, {}, "DEMO_RECORD_TICKET_EXPIRED");
    if (proof !== "valid") return failure("저장 권한을 확인해 주세요.", 403, {}, "DEMO_RECORD_TICKET_INVALID");
    // Reuse board.POST's complete validation and pass only the exact approved request through its origin guard.
    delete body._demoRecordTicket;
    request = new Request(request.url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  }
  at("handler");
  const response = await withPublicDemoSession(user, () => handler(request), boardSave ? request : undefined);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function dispatch(request: Request, context: RouteContext) {
  const path = (await context.params).path.join("/");
  const boardSave = path === "board" && request.method === "POST";
  return withDemoDiagnostics(request, routes.has(path) ? path : "unknown",
    at => publicApi(request, path, at),
    () => boardSave
      ? failure("기록을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", 503, {}, "DEMO_RECORD_UNAVAILABLE")
      : failure("공용 데모 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500),
  );
}

export { dispatch as GET, dispatch as POST, dispatch as PUT, dispatch as PATCH, dispatch as DELETE };

