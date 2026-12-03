import { env } from "@/lib/runtime";
import { isRetiredShowcasePin, newGroupInviteCode, showcaseVerifier } from "@/lib/retired-showcase";
import { getMemberSession, sameOrigin, hashPin, newSalt } from "@/app/member-auth";
export const dynamic = "force-dynamic";
const DB = env.DB!;
const json = (value: unknown, status = 200) => Response.json(value, {status});
export async function POST(request: Request) {
  try {
    if (!await sameOrigin(request)) return json({error: "요청 출처를 확인해 주세요."}, 403);
    const user = await getMemberSession();
    if (!user) return json({error: "모임에 다시 연결해 주세요."}, 401);
    const group = await DB.prepare("SELECT owner_id AS ownerId, deputy_id AS deputyId FROM groups WHERE id = ?").bind(user.groupId).first<{ownerId: string; deputyId: string | null}>();
    if (!group || !await DB.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(user.groupId, user.userId).first()) return json({error: "등록된 모임원만 사용할 수 있습니다."}, 403);
    let body: Record<string, unknown>;
    try {body = await request.json();} catch {return json({error: "요청 형식을 확인해 주세요."}, 400);}
    const isOwner = group.ownerId === user.userId;
    if (!isOwner && !(body.action === "notice" && group.deputyId === user.userId)) return json({error: "이 작업을 수행할 권한이 없습니다."}, 403);
    const now = new Date().toISOString();
    const ownerCheck = "EXISTS (SELECT 1 FROM groups WHERE id = ? AND owner_id = ?)";
    if (body.action === "notice") {
      const noticeCheck = "EXISTS (SELECT 1 FROM groups WHERE id = ? AND (owner_id = ? OR deputy_id = ?))";
      if (typeof body.body !== "string" || body.body.trim().length > 2000) return json({error: "공지는 2,000자 이내로 입력해 주세요."}, 400);
      const text = body.body.trim();
      const result = text ? await DB.prepare(`INSERT INTO group_notices(group_id, body, author_id, updated_at) SELECT ?, ?, ?, ? WHERE ${noticeCheck} ON CONFLICT(group_id) DO UPDATE SET body = excluded.body, author_id = excluded.author_id, updated_at = excluded.updated_at`).bind(user.groupId, text, user.userId, now, user.groupId, user.userId, user.userId).run()
        : await DB.prepare(`DELETE FROM group_notices WHERE group_id = ? AND ${noticeCheck}`).bind(user.groupId, user.groupId, user.userId, user.userId).run();
      if (text && !result.meta.changes) return json({error: "공지 관리 권한이 변경되었습니다."}, 409);
      return json({ok: true});
    }
    if (body.action === "rotateCode") {
      const code = newGroupInviteCode();
      const result = await DB.prepare("UPDATE groups SET invite_code = ? WHERE id = ? AND owner_id = ?").bind(code, user.groupId, user.userId).run();
      if (!result.meta.changes) return json({error: "방장 권한이 변경되었습니다."}, 409);
      return json({ok: true, inviteCode: code});
    }
    if (body.action === "setDeputy" && body.userId === null) {
      const result = await DB.prepare("UPDATE groups SET deputy_id = NULL WHERE id = ? AND owner_id = ?").bind(user.groupId, user.userId).run();
      return result.meta.changes ? json({ok: true}) : json({error: "방장 권한이 변경되었습니다."}, 409);
    }
    if (!["kick", "transfer", "setDeputy", "resetPin"].includes(String(body.action))) return json({error: "지원하지 않는 작업입니다."}, 400);
    const target = typeof body.userId === "string" ? body.userId : "";
    if (!target || target === user.userId) return json({error: "다른 모임원을 선택해 주세요."}, 400);
    if (!await DB.prepare("SELECT 1 FROM members m JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id WHERE m.group_id = ? AND m.user_id = ? AND m.kicked_at IS NULL AND m.name NOT LIKE '방문자-%'").bind(user.groupId, target).first()) return json({error: "현재 참여 중인 모임원만 선택할 수 있습니다."}, 400);
    if (body.action === "resetPin") {
      const pin = typeof body.newPin === "string" ? body.newPin : "";
      if (!/^\d{4,12}$/.test(pin)) return json({error: "새 PIN은 숫자 4~12자리로 입력해 주세요."}, 400);
      if (isRetiredShowcasePin(user.groupId, pin)) return json({error: "과거 공개된 시연 PIN은 사용할 수 없습니다. 다른 PIN을 설정해 주세요."}, 400);
      const salt = newSalt();
      const results = await DB.batch([
        DB.prepare(`UPDATE member_credentials SET pin_salt = ?, pin_hash = ? WHERE group_id = ? AND user_id = ? AND ${ownerCheck} AND EXISTS (SELECT 1 FROM members WHERE group_id = ? AND user_id = ? AND kicked_at IS NULL)`).bind(salt, showcaseVerifier(user.groupId, target, await hashPin(pin, salt)), user.groupId, target, user.groupId, user.userId, user.groupId, target),
        DB.prepare("DELETE FROM sessions WHERE group_id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ? AND pin_salt = ?)").bind(user.groupId, target, user.groupId, target, salt),
      ]);
      return results[0].meta.changes ? json({ok: true}) : json({error: "모임 상태가 변경되었습니다."}, 409);
    }
    if (body.action === "setDeputy") {
      const result = await DB.prepare("UPDATE groups SET deputy_id = ? WHERE id = ? AND owner_id = ? AND EXISTS (SELECT 1 FROM members WHERE group_id = ? AND user_id = ? AND kicked_at IS NULL)").bind(target, user.groupId, user.userId, user.groupId, target).run();
      return result.meta.changes ? json({ok: true}) : json({error: "모임 상태가 변경되었습니다."}, 409);
    }
    if (body.action === "transfer") {
      const result = await DB.prepare("UPDATE groups SET owner_id = ?, deputy_id = CASE WHEN deputy_id = ? THEN NULL ELSE deputy_id END WHERE id = ? AND owner_id = ? AND EXISTS (SELECT 1 FROM members WHERE group_id = ? AND user_id = ? AND kicked_at IS NULL)").bind(target, target, user.groupId, user.userId, user.groupId, target).run();
      if (!result.meta.changes) return json({error: "모임 상태가 변경되었습니다. 다시 확인해 주세요."}, 409);
      return json({ok: true});
    }
    const results = await DB.batch([
      DB.prepare(`UPDATE members SET kicked_at = ?, blocked_at = ? WHERE group_id = ? AND user_id = ? AND kicked_at IS NULL AND ${ownerCheck} AND user_id <> (SELECT owner_id FROM groups WHERE id = ?)`).bind(now, body.blockRejoin === true ? now : null, user.groupId, target, user.groupId, user.userId, user.groupId),
      DB.prepare("DELETE FROM sessions WHERE group_id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM members WHERE group_id = ? AND user_id = ? AND kicked_at IS NOT NULL)").bind(user.groupId, target, user.groupId, target),
      DB.prepare("UPDATE groups SET deputy_id = NULL WHERE id = ? AND owner_id = ? AND deputy_id = ? AND EXISTS (SELECT 1 FROM members WHERE group_id = ? AND user_id = ? AND kicked_at IS NOT NULL)").bind(user.groupId, user.userId, target, user.groupId, target),
    ]);
    if (!results[0].meta.changes) return json({error: "모임 상태가 변경되었습니다. 다시 확인해 주세요."}, 409);
    return json({ok: true});
  } catch (e) {console.error("Group management failed", e);return json({error: "변경하지 못했습니다. 잠시 후 다시 시도해 주세요."}, 503);}
}
