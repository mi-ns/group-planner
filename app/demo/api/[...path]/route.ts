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
import { isLegacyDemoRecordRequest, sameOrigin, withPublicDemoSession, type MemberSession } from "@/app/member-auth";
import { canUseDemoBrowserSession, verifyDemoBrowserProof } from "@/lib/demo-browser-session";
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

async function verifyDemoWrite(request: Request, user: MemberSession, boardSave: boolean, at: (stage: string) => void): Promise<Request | Response> {
  at("browser.session");
  const hasBrowserProof = request.headers.has("X-Planner-Demo-Proof") && canUseDemoBrowserSession(request);
  if (hasBrowserProof && await verifyDemoBrowserProof(request, user)) return request;

  // Older clients and browsers without cookies may still have a self-record ticket.
  at("ticket.verify");
  const body = boardSave ? await readTicketBody(request) : null;
  if (!body || (body._demoRecordTicket === undefined && !isLegacyDemoRecordRequest(request))) {
    if (hasBrowserProof) return renewSession();
    return failure("요청 출처를 확인하지 못했습니다. 브라우저에서 공용 데모 주소를 직접 연 뒤 다시 시도해 주세요.", 403, {}, "DEMO_ORIGIN");
  }
  if (!isSelfRecord(body, user)) {
    if (hasBrowserProof) return renewSession();
    if (body._demoRecordTicket === undefined) {
      return failure("이 데모 화면의 연결을 확인할 수 없습니다. 새로고침한 뒤 다시 시도해 주세요.", 403, {}, "DEMO_ORIGIN");
    }
    return failure("공용 데모 계정 본인의 기록만 저장할 수 있습니다.", 403, {}, "DEMO_RECORD_SCOPE");
  }
  if (body._demoRecordTicket !== undefined) {
    const ticket = await verifyDemoRecordTicket(body._demoRecordTicket, user);
    if (ticket === "expired") return failure("저장 권한이 만료되었습니다.", 403, {}, "DEMO_RECORD_TICKET_EXPIRED");
    if (ticket !== "valid") return failure("저장 권한을 확인해 주세요.", 403, {}, "DEMO_RECORD_TICKET_INVALID");
  }
  delete body._demoRecordTicket;
  return new Request(request.url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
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
  // Device submissions use their own bearer credentials on the regular Shortcut API.
  if (path === "watch-link" && request.headers.has("authorization")) {
    return failure("기기 데이터는 단축어 전용 주소로 전송해 주세요.", 403);
  }

  at("demo.member");
  const user = await getPublicDemoMember(request);
  if (!user) return failure("데모 복사본을 찾을 수 없습니다. 쿠키를 허용하고 데모를 다시 열어 주세요.", 403);

  if (!originApproved) {
    const checked = await verifyDemoWrite(request, user, boardSave, at);
    if (checked instanceof Response) return checked;
    request = checked;
  }
  at("handler");
  // Share the completed CSRF check only with the same request in this demo handler.
  const response = await withPublicDemoSession(user, () => handler(request), method === "GET" ? undefined : request, new URL(request.url).searchParams.get("tab"));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

function renewSession() {
  return failure("데모 연결을 갱신하지 못했습니다. 공식 데모를 새 탭에서 열고 다시 시도해 주세요.", 403, {}, "DEMO_SESSION_RENEW");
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

