import { env } from "@/lib/runtime";
import { clearMemberSession, createMemberSession, getMemberSession, hashPin, newSalt, sameOrigin } from "@/app/member-auth";
import {
  configuredShowcaseOwnerPin, isRetiredShowcaseInvite, isRetiredShowcasePin, isShowcaseSeedMember,
  matchesMemberVerifier, newGroupInviteCode, showcaseVerifier,
} from "@/lib/retired-showcase";
import { DEMO_SOURCE_GROUP, isDemoCopyGroup } from "@/lib/demo-copy-ids";

export const dynamic = "force-dynamic";
const DB = env.DB!;
const retiredPinMessage = "과거 공개된 시연 PIN은 사용할 수 없습니다. 다른 PIN을 설정해 주세요.";
const json = (data: unknown, status = 200) => Response.json(data, { status });
async function assignOwnerIfMissing(groupId: string, userId: string) {
  await DB.prepare("UPDATE groups SET owner_id = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM members m JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id WHERE m.group_id = groups.id AND m.user_id = groups.owner_id AND m.kicked_at IS NULL)").bind(userId, groupId).run();
}


// The caller has verified the submitted retired PIN against the current salted
// credential. Restrict the one-time repair to the active owner in the write too.
async function recoverRetiredOwner(groupId: string, userId: string, previousHash: string) {
  const privatePin = configuredShowcaseOwnerPin();
  if (!privatePin) return false;
  const salt = newSalt();
  const verifier = showcaseVerifier(groupId, userId, await hashPin(privatePin, salt));
  const [updated] = await DB.batch([
    DB.prepare(`UPDATE member_credentials SET pin_salt=?, pin_hash=?, failed_attempts=0, locked_until=NULL
      WHERE group_id=? AND user_id=? AND pin_hash=?
      AND EXISTS (SELECT 1 FROM groups g JOIN members m ON m.group_id=g.id AND m.user_id=g.owner_id
        WHERE g.id=? AND g.owner_id=? AND m.kicked_at IS NULL AND m.blocked_at IS NULL AND m.name NOT LIKE '방문자-%')`)
      .bind(salt, verifier, groupId, userId, previousHash, groupId, userId),
    DB.prepare(`DELETE FROM sessions WHERE group_id=? AND user_id=?
      AND EXISTS (SELECT 1 FROM member_credentials WHERE group_id=? AND user_id=? AND pin_salt=?)`)
      .bind(groupId, userId, groupId, userId, salt),
  ]);
  return Boolean(updated.meta.changes);
}

export async function GET() {
  const member = await getMemberSession();
  return json({ member });
}

export async function POST(request: Request) {
  if (!(await sameOrigin(request))) return json({ error: "요청 출처를 확인할 수 없습니다." }, 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "입력값을 확인해 주세요." }, 400); }
  const action = body.action;
  if (action === "changePin") {
    const current = await getMemberSession();
    if (!current) return json({ error: "다시 로그인해 주세요." }, 401);
    const oldPin = typeof body.currentPin === "string" ? body.currentPin : "";
    const nextPin = typeof body.newPin === "string" ? body.newPin : "";
    if (!/^\d{4,12}$/.test(oldPin) || !/^\d{4,12}$/.test(nextPin) || nextPin === oldPin) return json({ error: "현재 PIN과 다른 숫자 4~12자리 PIN을 입력해 주세요." }, 400);
    if (isRetiredShowcasePin(current.groupId, oldPin) || isRetiredShowcasePin(current.groupId, nextPin)) return json({ error: retiredPinMessage }, 400);
    const credential = await DB.prepare("SELECT pin_salt AS salt, pin_hash AS hash FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(current.groupId, current.userId).first<{salt: string; hash: string}>();
    if (!credential || !matchesMemberVerifier(current.groupId, current.userId, credential.hash, await hashPin(oldPin, credential.salt))) return json({ error: "현재 PIN이 맞지 않습니다." }, 403);
    const salt = newSalt();
    const result = await DB.batch([
      DB.prepare("UPDATE member_credentials SET pin_salt = ?, pin_hash = ? WHERE group_id = ? AND user_id = ? AND pin_hash = ?").bind(salt, showcaseVerifier(current.groupId, current.userId, await hashPin(nextPin, salt)), current.groupId, current.userId, credential.hash),
      DB.prepare("DELETE FROM sessions WHERE group_id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ? AND pin_salt = ?)").bind(current.groupId, current.userId, current.groupId, current.userId, salt),
    ]);
    if (!result[0].meta.changes) return json({ error: "PIN이 변경되었습니다. 다시 로그인해 주세요." }, 409);
    const token = await createMemberSession(current.groupId, current.userId);
    return json({ ok: true, token });
  }
  if (action === "logout") { await clearMemberSession(); return json({ member: null }); }
  if (action === "updateAvatar") {
    const current = await getMemberSession();
    if (!current || !(await DB.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(current.groupId, current.userId).first())) return json({ error: "프로필을 설정하려면 이름과 PIN을 등록해 주세요." }, 403);
    const avatar = body.avatar;
    if (avatar !== null && (typeof avatar !== "string" || !(["fox", "penguin", "bear", "rabbit", "cat", "dog", "otter", "initials"].includes(avatar) || /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/=]{1,90000}$/.test(avatar)))) return json({ error: "프로필 이미지를 확인해 주세요." }, 400);
    try {
      await DB.prepare("UPDATE members SET avatar = ? WHERE group_id = ? AND user_id = ?").bind(avatar, current.groupId, current.userId).run();
      return json({ ok: true });
    } catch (error) { console.error("Avatar update failed", error); return json({ error: "프로필을 저장하지 못했습니다." }, 503); }
  }
  if (action === "guest") {
    const current = await getMemberSession();
    if (current && !isDemoCopyGroup(current.groupId)) return json({ member: current });
    return json({ error: "첫 화면에서 ‘데모 모임 열기’를 선택해 주세요.", demoUrl: "/demo" }, 410);
  }
  if (action === "renameGuest") {
    const current = await getMemberSession();
    const nickname = typeof body.nickname === "string" ? body.nickname.trim() : "";
    const pin = typeof body.pin === "string" ? body.pin : "";
    if (!current || !current.name.startsWith("방문자-")) return json({ error: "이름을 변경할 수 없습니다." }, 403);
    if (!nickname || nickname.length > 20 || nickname.startsWith("방문자-") || !/^\d{4,12}$/.test(pin)) return json({ error: "이름(1~20자)과 숫자 PIN(4~12자리)을 확인해 주세요." }, 400);
    if (current.groupId === DEMO_SOURCE_GROUP) return json({ error: "시연 모임에 참여하려면 새 초대 코드로 로그인해 주세요." }, 403);
    const taken = await DB.prepare("SELECT 1 FROM members WHERE group_id = ? AND name = ? COLLATE NOCASE AND user_id <> ?").bind(current.groupId, nickname, current.userId).first();
    if (taken) return json({ error: "이미 사용 중인 이름입니다." }, 409);
    const salt = newSalt();
    const updated = await DB.prepare("UPDATE members SET name = ? WHERE group_id = ? AND user_id = ? AND (SELECT COUNT(*) FROM members WHERE group_id = ? AND name NOT LIKE '방문자-%' AND kicked_at IS NULL) < 6")
      .bind(nickname, current.groupId, current.userId, current.groupId).run();
    if (!updated.meta.changes) return json({ error: "모임은 최대 6명까지 참여할 수 있습니다." }, 409);
    await DB.prepare("INSERT INTO member_credentials (group_id, user_id, pin_salt, pin_hash) VALUES (?, ?, ?, ?)").bind(current.groupId, current.userId, salt, await hashPin(pin, salt)).run();
    await DB.prepare("UPDATE groups SET owner_id = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM members m JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id WHERE m.group_id = groups.id AND m.user_id = groups.owner_id AND m.kicked_at IS NULL)").bind(current.userId, current.groupId).run();
    return json({ member: { ...current, name: nickname } });
  }
  const name = typeof body.nickname === "string" ? body.nickname.trim() : "";
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (!name || name.length > 20 || !/^\d{4,12}$/.test(pin)) return json({ error: "닉네임(1~20자)과 숫자 PIN(4~12자리)을 확인해 주세요." }, 400);
  const now = new Date().toISOString();
  try {
    if (action === "create") {
      const groupName = typeof body.groupName === "string" ? body.groupName.trim() : "";
      if (!groupName || groupName.length > 40) return json({ error: "모임 이름은 1~40자로 입력해 주세요." }, 400);
      const groupId = crypto.randomUUID();
      const userId = crypto.randomUUID();
      const code = newGroupInviteCode();
      const salt = newSalt();
      await DB.batch([
        DB.prepare("INSERT INTO groups (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(groupId, groupName, code, userId, now),
        DB.prepare("INSERT INTO members (group_id, user_id, name, joined_at) VALUES (?, ?, ?, ?)").bind(groupId, userId, name, now),
        DB.prepare("INSERT INTO member_credentials (group_id, user_id, pin_salt, pin_hash) VALUES (?, ?, ?, ?)").bind(groupId, userId, salt, await hashPin(pin, salt)),
      ]);
      const token = await createMemberSession(groupId, userId);
      return json({ member: { groupId, userId, name }, token });
    }
    if (action !== "join") return json({ error: "지원하지 않는 작업입니다." }, 400);
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!/^[A-Z2-9]{8,10}$/.test(code)) return json({ error: "초대 코드를 확인해 주세요." }, 400);
    const retiredCode = isRetiredShowcaseInvite(code);
    let group = await DB.prepare("SELECT id FROM groups WHERE invite_code = ?").bind(code).first<{ id: string }>();
    // An owner who only knows the retired invitation can still sign in with a
    // private PIN. Rotating the replacement invitation ends this transition.
    if (!group && retiredCode) {
      group = await DB.prepare(`SELECT g.id FROM groups g JOIN retired_showcase_invites r
        ON r.group_id = g.id AND r.replacement_code = g.invite_code WHERE g.id = ?`)
        .bind(DEMO_SOURCE_GROUP).first<{ id: string }>();
    }
    if (!group) return json({ error: "초대 코드를 확인해 주세요." }, 404);
    if (isDemoCopyGroup(group.id)) return json({ error: "데모 모임은 첫 화면에서 ‘데모 모임 열기’로 입장해 주세요.", demoUrl: "/demo" }, 403);
    const existing = await DB.prepare("SELECT m.user_id AS userId, m.name, c.pin_salt AS salt, c.pin_hash AS hash, c.failed_attempts AS attempts, c.locked_until AS lockedUntil, m.kicked_at AS kickedAt, m.blocked_at AS blockedAt FROM members m LEFT JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id WHERE m.group_id = ? AND m.name = ? COLLATE NOCASE").bind(group.id, name).first<{ userId: string; name: string; salt: string | null; hash: string | null; attempts: number | null; lockedUntil: string | null; kickedAt: string | null; blockedAt: string | null }>();
    const retiredLogin = retiredCode && group.id === DEMO_SOURCE_GROUP;
    const retiredPin = isRetiredShowcasePin(group.id, pin);
    if (retiredLogin && (!existing?.salt || !existing.hash || existing.kickedAt || existing.blockedAt || existing.name.startsWith("방문자-"))) {
      return json({ error: "현재 초대 코드와 모임원 정보를 확인해 주세요." }, 403);
    }
    if (retiredPin && !existing?.hash) return json({ error: retiredPinMessage }, 400);
    if (existing) {
      if (existing.blockedAt) return json({ error: "이 모임에서 참여가 해제된 계정입니다." }, 403);
      if (!existing.salt || !existing.hash) {
        const salt = newSalt();
        const claimed = await DB.prepare("INSERT INTO member_credentials (group_id, user_id, pin_salt, pin_hash) VALUES (?, ?, ?, ?) ON CONFLICT(group_id, user_id) DO NOTHING")
          .bind(group.id, existing.userId, salt, showcaseVerifier(group.id, existing.userId, await hashPin(pin, salt))).run();
        if (!claimed.meta.changes) return json({ error: "이미 등록된 이름입니다. 설정한 PIN으로 다시 연결해 주세요." }, 409);
        await assignOwnerIfMissing(group.id, existing.userId);
        const token = await createMemberSession(group.id, existing.userId);
        return json({ member: { groupId: group.id, userId: existing.userId, name: existing.name }, token });
      }
      if (existing.lockedUntil && existing.lockedUntil > now) return json({ error: "PIN 입력 횟수를 초과했습니다. 15분 뒤 다시 시도해 주세요." }, 429);
      const candidate = await hashPin(pin, existing.salt);
      const matches = matchesMemberVerifier(group.id, existing.userId, existing.hash, candidate);
      if (retiredPin && matches && !existing.kickedAt && isShowcaseSeedMember(group.id, existing.userId)
          && await recoverRetiredOwner(group.id, existing.userId, existing.hash)) {
        return json({ error: retiredPinMessage }, 401);
      }
      if (retiredPin || !matches) {
        const attempts = (existing.attempts ?? 0) + 1;
        await DB.prepare("UPDATE member_credentials SET failed_attempts = ?, locked_until = ? WHERE group_id = ? AND user_id = ?")
          .bind(attempts >= 5 ? 0 : attempts, attempts >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null, group.id, existing.userId).run();
        return json({ error: "PIN이 일치하지 않습니다." }, 401);
      }
      if (existing.kickedAt) {
        const restored = await DB.prepare("UPDATE members SET kicked_at = NULL WHERE group_id = ? AND user_id = ? AND blocked_at IS NULL AND (SELECT COUNT(*) FROM members WHERE group_id = ? AND name NOT LIKE '방문자-%' AND kicked_at IS NULL) < 6").bind(group.id, existing.userId, group.id).run();
        if (!restored.meta.changes) return json({ error: "모임은 최대 6명까지 참여할 수 있습니다." }, 409);
      }
      await DB.prepare("UPDATE member_credentials SET failed_attempts = 0, locked_until = NULL WHERE group_id = ? AND user_id = ?").bind(group.id, existing.userId).run();
      if (!retiredLogin) await assignOwnerIfMissing(group.id, existing.userId);
      const token = await createMemberSession(group.id, existing.userId);
      return json({ member: { groupId: group.id, userId: existing.userId, name: existing.name }, token });
    }
    const userId = crypto.randomUUID();
    const salt = newSalt();
    const inserted = await DB.prepare("INSERT INTO members (group_id, user_id, name, joined_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM members WHERE group_id = ? AND name NOT LIKE '방문자-%' AND kicked_at IS NULL) < 6")
      .bind(group.id, userId, name, now, group.id).run();
    if (!inserted.meta.changes) return json({ error: "모임은 최대 6명까지 참여할 수 있습니다." }, 409);
    await DB.prepare("INSERT INTO member_credentials (group_id, user_id, pin_salt, pin_hash) VALUES (?, ?, ?, ?)").bind(group.id, userId, salt, await hashPin(pin, salt)).run();
    await assignOwnerIfMissing(group.id, userId);
    const token = await createMemberSession(group.id, userId);
    return json({ member: { groupId: group.id, userId, name }, token });
  } catch (error) {
    console.error("Member action failed", error);
    return json({ error: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 503);
  }
}
