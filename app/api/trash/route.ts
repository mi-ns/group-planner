import { env } from "@/lib/runtime";
import { sameOrigin } from "@/app/member-auth";
import { postDb as DB, postMember } from "@/lib/posts-server";
import { captureDemoFailure } from "@/lib/demo-record-diagnostics";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status });
type Kind = "shared" | "personal" | "post";
type Item = { kind: Kind; id: string; deletedAt: string };

export async function GET() {
  try {
    const member = await postMember(); if (!member) return json({ error: "이름과 PIN을 설정하면 휴지통을 사용할 수 있습니다." }, 403);
    const items = await DB.prepare(`SELECT * FROM (
      SELECT 'shared' AS kind, id, title, '모임 목표' AS detail, deleted_at AS deletedAt FROM shared_goals WHERE group_id = ? AND deleted_at IS NOT NULL
      UNION ALL
      SELECT 'personal' AS kind, id, title, CASE WHEN visibility = 'private' THEN '개인 목표 · 나만 보기' ELSE '개인 목표' END AS detail, deleted_at AS deletedAt FROM goals WHERE group_id = ? AND user_id = ? AND deleted_at IS NOT NULL
      UNION ALL
      SELECT 'post' AS kind, id, CASE WHEN body <> '' THEN substr(body, 1, 80) ELSE '사진 게시물' END AS title, '내 게시물' AS detail, deleted_at AS deletedAt FROM posts WHERE group_id = ? AND user_id = ? AND deleted_at IS NOT NULL
    ) ORDER BY deletedAt DESC`).bind(member.groupId, member.groupId, member.userId, member.groupId, member.userId).all();
    return json({ items: items.results });
  } catch (error) {
    if (!captureDemoFailure("trash-read", error)) console.error("Trash load failed", error);
    return json({ error: "휴지통을 불러오지 못했습니다." }, 503);
  }
}

export async function POST(request: Request) {
  if (!await sameOrigin(request)) return json({ error: "요청 출처를 확인해 주세요." }, 403);
  try {
    const member = await postMember(); if (!member) return json({ error: "모임 참여가 필요합니다." }, 403);
    const body = await request.json() as { action?: string; items?: Item[] };
    if (!['restore', 'restoreAll', 'empty'].includes(body.action ?? '') || !Array.isArray(body.items) || !body.items.length || body.items.length > 500 || (body.action === 'restore' && body.items.length !== 1)) return json({ error: "처리할 항목을 확인해 주세요." }, 400);
    const targets: { item: Item; table: string; filter: string; args: string[] }[] = [];
    const seen = new Set<string>();
    for (const item of body.items) {
      if (!item || !['shared','personal','post'].includes(item.kind) || typeof item.id !== 'string' || typeof item.deletedAt !== 'string' || item.id.length > 100 || item.deletedAt.length > 40 || seen.has(`${item.kind}:${item.id}`)) return json({ error: "휴지통 항목이 올바르지 않습니다." }, 400);
      seen.add(`${item.kind}:${item.id}`);
      const table = item.kind === 'shared' ? 'shared_goals' : item.kind === 'personal' ? 'goals' : 'posts';
      const filter = `id = ? AND group_id = ? AND deleted_at = ?${item.kind === 'shared' ? '' : ' AND user_id = ?'}`;
      const args = item.kind === 'shared' ? [item.id, member.groupId, item.deletedAt] : [item.id, member.groupId, item.deletedAt, member.userId];
      if (!await DB.prepare(`SELECT 1 FROM ${table} WHERE ${filter}`).bind(...args).first()) return json({ error: "휴지통이 변경됐습니다. 새로고침 후 다시 시도해 주세요." }, 409);
      targets.push({ item, table, filter, args });
    }
    if (body.action !== 'empty') {
      await DB.batch(targets.map(({ table, filter, args }) => DB.prepare(`UPDATE ${table} SET deleted_at = NULL WHERE ${filter}`).bind(...args)));
      return json({ ok: true });
    }
    // Delete dependents before parents; predicates also protect concurrently restored items.
    for (const { item, table, filter, args } of targets) {
      const selected = `SELECT id FROM ${table} WHERE ${filter}`;
      const statements = [];
      const keys: string[] = [];
      if (item.kind === 'post') {
        const row = await DB.prepare(`SELECT photo_key AS photoKey FROM posts WHERE ${filter}`).bind(...args).first<{photoKey: string | null}>();
        if (row?.photoKey) keys.push(row.photoKey);
        statements.push(DB.prepare(`DELETE FROM post_comments WHERE post_id IN (${selected})`).bind(...args));
        statements.push(DB.prepare(`DELETE FROM post_reactions WHERE post_id IN (${selected})`).bind(...args));
      } else {
        const relatedPosts = `SELECT id FROM posts WHERE goal_id IN (${selected}) AND scope = ?`;
        const photoRows = await DB.prepare(`SELECT photo_key AS photoKey FROM posts WHERE goal_id IN (${selected}) AND scope = ? AND photo_key IS NOT NULL UNION ALL SELECT photo_key AS photoKey FROM activity_media WHERE goal_id IN (${selected}) AND scope = ?`).bind(...args, item.kind, ...args, item.kind).all<{photoKey: string}>();
        keys.push(...photoRows.results.map(row => row.photoKey));
        statements.push(DB.prepare(`DELETE FROM post_comments WHERE post_id IN (${relatedPosts})`).bind(...args, item.kind));
        statements.push(DB.prepare(`DELETE FROM post_reactions WHERE post_id IN (${relatedPosts})`).bind(...args, item.kind));
        statements.push(DB.prepare(`DELETE FROM posts WHERE goal_id IN (${selected}) AND scope = ?`).bind(...args, item.kind));
        statements.push(DB.prepare(`DELETE FROM activity_media WHERE goal_id IN (${selected}) AND scope = ?`).bind(...args, item.kind));
        if (item.kind === 'shared') {
          statements.push(DB.prepare(`DELETE FROM shared_checkins WHERE goal_id IN (${selected})`).bind(...args));
          statements.push(DB.prepare(`DELETE FROM shared_participants WHERE goal_id IN (${selected})`).bind(...args));
        } else statements.push(DB.prepare(`DELETE FROM checkins WHERE goal_id IN (${selected})`).bind(...args));
      }
      statements.push(DB.prepare(`DELETE FROM ${table} WHERE ${filter}`).bind(...args));
      const results = await DB.batch(statements);
      if (results.at(-1)?.meta.changes) await Promise.all(keys.map(key => env.BUCKET!.delete(key).catch(error => console.error("Trash photo cleanup failed", error))));
    }
    return json({ ok: true });
  } catch (error) {
    if (!captureDemoFailure("trash-write", error)) console.error("Trash action failed", error);
    return json({ error: "처리하지 못했습니다. 새로고침 후 남은 항목을 확인해 주세요." }, 503);
  }
}
