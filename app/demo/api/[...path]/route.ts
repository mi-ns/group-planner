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
import { sameOrigin, withPublicDemoSession } from "@/app/member-auth";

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

function failure(message: string, status: number, headers: Record<string, string> = {}) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

async function dispatch(request: Request, context: RouteContext) {
  const path = (await context.params).path.join("/");
  const handlers = routes.get(path);
  if (!handlers) return failure("공용 데모에서 제공하지 않는 기능입니다.", 404);

  const method = request.method === "HEAD" ? "GET" : request.method;
  const handler = handlers[method];
  if (!handler) {
    return failure("공용 데모에서 제공하지 않는 작업입니다.", 405, { Allow: Object.keys(handlers).join(", ") });
  }
  if (method !== "GET" && !await sameOrigin(request, true)) return failure("요청 출처를 확인해 주세요.", 403);
  // Device submissions use their own bearer credentials on the regular Shortcut API.
  if (path === "watch-link" && request.headers.has("authorization")) {
    return failure("기기 데이터는 단축어 전용 주소로 전송해 주세요.", 403);
  }

  const user = await getPublicDemoMember();
  if (!user) return failure("시연 계정을 사용할 수 없습니다.", 403);

  const response = await withPublicDemoSession(user, () => handler(request));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export { dispatch as GET, dispatch as POST, dispatch as PUT, dispatch as PATCH, dispatch as DELETE };

