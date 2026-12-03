import { sameOrigin } from "@/app/member-auth";
import { postDb as DB, postMember, visiblePost } from "@/lib/posts-server";
import { captureDemoFailure } from "@/lib/demo-record-diagnostics";
const json = (value: unknown, status = 200) => Response.json(value, { status });
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const member = await postMember();
    const params = new URL(request.url).searchParams, postId = params.get("postId") ?? "";
    if (!member || !await visiblePost(postId, member.groupId)) return json({ error: "게시물을 볼 수 없습니다." }, 403);
    const cursor = params.get("after")?.split("|"), after = cursor?.[0] ?? null, afterId = cursor?.[1] ?? "";
    const rows = await DB.prepare(`SELECT c.id, c.user_id AS userId, c.body, c.created_at AS createdAt, c.updated_at AS updatedAt, m.name, m.avatar FROM post_comments c JOIN members m ON m.user_id = c.user_id AND m.group_id = ? WHERE c.post_id = ? AND (? IS NULL OR c.created_at > ? OR (c.created_at = ? AND c.id > ?)) ORDER BY c.created_at, c.id LIMIT 31`).bind(member.groupId, postId, after, after, after, afterId).all<{id: string; createdAt: string}>();
    const comments = rows.results.slice(0, 30);
    const count = await DB.prepare("SELECT COUNT(*) AS count FROM post_comments WHERE post_id = ?").bind(postId).first<{count: number}>();
    return json({ comments, count: count?.count ?? 0, nextCursor: rows.results.length > 30 ? `${comments.at(-1)?.createdAt}|${comments.at(-1)?.id}` : null });
  } catch (error) {
    if (!captureDemoFailure("comments-read", error)) console.error(error);
    return json({ error: "댓글을 불러오지 못했습니다." }, 503);
  }
}
async function mutate(request: Request, method: string) {
  if (!await sameOrigin(request)) return json({ error: "잘못된 요청입니다." }, 403);
  try {
    const member = await postMember();
    const data = await request.json() as {id?: unknown; postId?: unknown; body?: unknown};
    if (!member || typeof data.postId !== "string" || !await visiblePost(data.postId, member.groupId)) return json({ error: "게시물을 볼 수 없습니다." }, 403);
    if (typeof data.id !== "string" || !/^[a-f0-9-]{36}$/.test(data.id)) return json({ error: "댓글을 확인해 주세요." }, 400);
    const body = typeof data.body === "string" ? data.body.trim() : "";
    if (method !== "DELETE" && (!body || body.length > 500)) return json({ error: "댓글은 1~500자로 입력해 주세요." }, 400);
    if (method === "POST") {
      const existing = await DB.prepare("SELECT post_id AS postId, user_id AS userId FROM post_comments WHERE id = ?").bind(data.id).first<{postId:string; userId:string}>();
      if (existing && (existing.postId !== data.postId || existing.userId !== member.userId)) return json({ error: "잘못된 댓글입니다." }, 403);
      if (!existing) await DB.prepare("INSERT INTO post_comments (id, post_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)").bind(data.id, data.postId, member.userId, body, new Date().toISOString()).run();
    } else {
      const result = method === "PATCH" ? await DB.prepare("UPDATE post_comments SET body = ?, updated_at = ? WHERE id = ? AND post_id = ? AND user_id = ?").bind(body, new Date().toISOString(), data.id, data.postId, member.userId).run() : await DB.prepare("DELETE FROM post_comments WHERE id = ? AND post_id = ? AND user_id = ?").bind(data.id, data.postId, member.userId).run();
      if (!result.meta.changes) return json({ error: "내 댓글만 수정·삭제할 수 있습니다." }, 403);
    }
    const comment = method === "DELETE" ? null : await DB.prepare("SELECT c.id, c.user_id AS userId, c.body, c.created_at AS createdAt, c.updated_at AS updatedAt, m.name, m.avatar FROM post_comments c JOIN members m ON m.user_id = c.user_id AND m.group_id = ? WHERE c.id = ? AND c.post_id = ?").bind(member.groupId, data.id, data.postId).first();
    const count = await DB.prepare("SELECT COUNT(*) AS count FROM post_comments WHERE post_id = ?").bind(data.postId).first<{count:number}>();
    return json({ ok: true, comment, count: count?.count ?? 0 });
  } catch (error) {
    if (!captureDemoFailure("comments-write", error)) console.error(error);
    return json({ error: "댓글을 저장하지 못했습니다. 다시 시도해 주세요." }, 503);
  }
}
export const POST = (r: Request) => mutate(r, "POST");
export const PATCH = (r: Request) => mutate(r, "PATCH");
export const DELETE = (r: Request) => mutate(r, "DELETE");
