import { env } from "@/lib/runtime";
import { getMemberSession, sameOrigin } from "@/app/member-auth";

export const dynamic = "force-dynamic";
const DB = env.DB!;
const json = (data: unknown, status = 200) => Response.json(data, { status });
type Row = Record<string, string | number>;

async function removeActivityPhotos(scope: "shared" | "personal", goalId: string, userId?: string, date?: string) {
  const filter = userId && date ? " AND user_id = ? AND date = ?" : "";
  const values = userId && date ? [scope, goalId, userId, date] : [scope, goalId];
  const rows = await DB.prepare(`SELECT photo_key AS photoKey FROM activity_media WHERE scope = ? AND goal_id = ?${filter}`).bind(...values).all<{ photoKey: string }>();
  await DB.prepare(`DELETE FROM activity_media WHERE scope = ? AND goal_id = ?${filter}`).bind(...values).run();
  await Promise.all(rows.results.map(row => env.BUCKET?.delete(row.photoKey).catch(error => console.error("Photo cleanup failed", error))));
}

function validEventDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function todayKst() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
async function membership(groupId: string, userId: string) {
  return DB.prepare("SELECT 1 FROM members WHERE group_id = ? AND user_id = ? AND kicked_at IS NULL").bind(groupId, userId).first();
}

export async function GET(request: Request) {
  try {
    const user = await getMemberSession();
    if (!user) return json({ error: "로그인이 필요합니다." }, 401);
    const groupId = new URL(request.url).searchParams.get("groupId") || user.groupId;
    if (groupId !== user.groupId) return json({ error: "이 모임에 참여하지 않았습니다." }, 403);
    // Demo initialization and legacy repairs run through ensureDemoGroup at
    // sign-in. Reading the board must not repeat writes or PIN migration work.
    const requestedMonth = new URL(request.url).searchParams.get("month") || todayKst().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) return json({ error: "달력 월을 확인해 주세요." }, 400);
    const fullHistory = new URL(request.url).searchParams.get("history") === "all";
    const historyStart = fullHistory ? "0000-01-01" : new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    const monthStart = `${requestedMonth}-01`;
    const [year, month] = requestedMonth.split("-").map(Number);
    const monthEnd = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    const firstDay = new Date(`${monthStart}T00:00:00Z`);
    firstDay.setUTCDate(firstDay.getUTCDate() - ((firstDay.getUTCDay() + 6) % 7));
    const calendarStart = firstDay.toISOString().slice(0, 10);
    const [groupRows, notice, members, goals, checkins, sharedGoals, sharedParticipants, sharedCheckins, calendarShared, calendarPersonal, linkedMembers] = await Promise.all([
      DB.prepare("SELECT g.id, g.name, g.invite_code AS inviteCode, g.owner_id AS ownerId, g.deputy_id AS deputyId FROM groups g WHERE g.id = ?").bind(groupId).all<Row>(),
      DB.prepare("SELECT body, author_id AS authorId, updated_at AS updatedAt FROM group_notices WHERE group_id = ?").bind(groupId).first(),
      DB.prepare("SELECT user_id AS userId, name, avatar, stamp_shapes AS stampShapes FROM members WHERE group_id = ? AND kicked_at IS NULL ORDER BY joined_at").bind(groupId).all<Row>(),
      DB.prepare("SELECT id, user_id AS userId, title, icon, memo, period, COALESCE(target_value, target) AS target, unit, visibility, created_at AS createdAt FROM goals WHERE deleted_at IS NULL AND group_id = ? AND (visibility = 'group' OR user_id = ?) ORDER BY created_at DESC").bind(groupId, user.userId).all<Row>(),
      DB.prepare("SELECT c.goal_id AS goalId, c.date, c.amount, c.performed_at AS performedAt FROM checkins c JOIN goals g ON g.id = c.goal_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND (g.visibility = 'group' OR g.user_id = ?) AND c.date >= ?").bind(groupId, user.userId, historyStart).all<Row>(),
      DB.prepare("SELECT id, creator_id AS creatorId, title, icon, memo, period, event_date AS eventDate, COALESCE(target_value, target) AS target, unit, created_at AS createdAt FROM shared_goals WHERE deleted_at IS NULL AND group_id = ? ORDER BY created_at DESC").bind(groupId).all<Row>(),
      DB.prepare("SELECT p.goal_id AS goalId, p.user_id AS userId, COALESCE(p.target_value, p.target) AS target, p.joined_at AS joinedAt, m.name FROM shared_participants p JOIN shared_goals g ON g.id = p.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = p.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND m.kicked_at IS NULL ORDER BY p.joined_at").bind(groupId).all<Row>(),
      DB.prepare("SELECT c.goal_id AS goalId, c.user_id AS userId, c.date, c.amount, c.performed_at AS performedAt FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN shared_participants p ON p.goal_id = c.goal_id AND p.user_id = c.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND (g.period = 'meeting' OR c.date >= ?)").bind(groupId, historyStart).all<Row>(),
      DB.prepare("SELECT 'shared' AS scope, c.goal_id AS goalId, c.user_id AS userId, m.name, g.title, g.period, g.unit, c.date, c.amount, c.performed_at AS performedAt FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = c.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND c.date >= ? AND c.date < ? ORDER BY c.date, c.performed_at").bind(groupId, fullHistory ? "0000-01-01" : calendarStart, fullHistory ? `${todayKst()}T` : monthEnd).all<Row>(),
      DB.prepare("SELECT 'personal' AS scope, c.goal_id AS goalId, g.user_id AS userId, m.name, g.title, g.period, g.unit, c.date, c.amount, c.performed_at AS performedAt FROM checkins c JOIN goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = g.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND (g.visibility = 'group' OR g.user_id = ?) AND c.date >= ? AND c.date < ? ORDER BY c.date, c.performed_at").bind(groupId, user.userId, fullHistory ? "0000-01-01" : calendarStart, fullHistory ? `${todayKst()}T` : monthEnd).all<Row>(),
      DB.prepare("SELECT DISTINCT l.user_id AS userId FROM watch_links l JOIN members m ON m.group_id=l.group_id AND m.user_id=l.user_id JOIN goals g ON g.id=l.goal_id WHERE l.group_id=? AND l.expires_at>? AND m.kicked_at IS NULL AND m.blocked_at IS NULL AND g.deleted_at IS NULL").bind(groupId, new Date().toISOString()).all<{ userId: string }>(),
    ]);
    const starterAvatars: Record<string, string> = { "재호": "fox", "도윤": "penguin", "민준": "bear", "지호": "rabbit" };
    const characterOptions = ["fox", "penguin", "bear", "rabbit"];
    let memberIndex = 0;
    const visibleMembers = members.results.map<Record<string, unknown>>(member => {
      let stampShapes = null;
      try { stampShapes = member.stampShapes ? JSON.parse(String(member.stampShapes)) : null; } catch { /* Use default shapes for older preferences. */ }
      // Preserve the old avatar alias without modifying stored profiles on GET.
      member = { ...member, avatar: member.avatar === "snoopy" ? "dog" : member.avatar, stampShapes };
      if (String(member.name).startsWith("방문자-")) return member;
      const fallback = groupId === "2633d297-2490-45ef-85e5-a00602faea22"
        ? starterAvatars[String(member.name)]
        : characterOptions[memberIndex % characterOptions.length];
      memberIndex++;
      return { ...member, avatar: member.avatar || fallback || null };
    });
    // Keep join order within each role; sort after assigning fallback avatars.
    const groups = groupRows.results;
    const group = groups.find(group => group.id === groupId);
    const memberPriority = (userId: unknown) => userId === user.userId ? 0 : userId === group?.ownerId ? 1 : userId === group?.deputyId ? 2 : 3;
    visibleMembers.sort((a, b) => memberPriority(a.userId) - memberPriority(b.userId));
    const memberOrder = new Map(visibleMembers.map((member, index) => [member.userId, index]));
    sharedParticipants.results.sort((a, b) => (memberOrder.get(a.userId) ?? Infinity) - (memberOrder.get(b.userId) ?? Infinity));
    return json({ groups, notice, linkedUserIds: linkedMembers.results.map(m => m.userId), members: visibleMembers, goals: goals.results, checkins: checkins.results, sharedGoals: sharedGoals.results, sharedParticipants: sharedParticipants.results, sharedCheckins: sharedCheckins.results, calendarRecords: [...calendarShared.results, ...calendarPersonal.results], today: todayKst() });
  } catch (error) {
    console.error("Board load failed", error);
    return json({ error: "현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." }, 503);
  }
}

export async function POST(request: Request) {
  try {
  if (!(await sameOrigin(request))) return json({ error: "요청 출처를 확인할 수 없습니다." }, 403);
  const user = await getMemberSession();
  if (!user) return json({ error: "로그인이 필요합니다." }, 401);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "요청 형식이 올바르지 않습니다." }, 400); }
  const str = (key: string) => typeof body[key] === "string" ? String(body[key]).trim() : "";
  const validValue = (value: number) => Number.isFinite(value) && value > 0 && value <= 100000 && Math.abs(value * 1000 - Math.round(value * 1000)) < 0.000001;
  const validUnit = (value: string) => value.length >= 1 && value.length <= 12 && !/[\r\n\t<>]/.test(value);
  const validIcon = (value: string) => !value || ["auto", "book", "run", "study", "fitness", "music", "water", "habit"].includes(value) || /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/=]{1,90000}$/.test(value);
  const recordDate = str("date") || todayKst();
  const recordTime = str("time");
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(recordDate) && !Number.isNaN(Date.parse(`${recordDate}T00:00:00Z`)) && new Date(`${recordDate}T00:00:00Z`).toISOString().slice(0, 10) === recordDate && recordDate <= todayKst();
  const validTime = !recordTime || /^([01]\d|2[0-3]):[0-5]\d$/.test(recordTime);
  const performedAt = recordTime ? `${recordDate}T${recordTime}:00+09:00` : null;
  const now = new Date().toISOString();
    const groupId = str("groupId");
    if (!groupId || groupId !== user.groupId || !(await membership(groupId, user.userId))) return json({ error: "이 모임에 참여하지 않았습니다." }, 403);
    if (!(await DB.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(groupId, user.userId).first())) return json({ error: "먼저 닉네임과 PIN으로 모임 참여를 완료해 주세요." }, 403);
    if (body.action === "setStampShapes") {
      const targetUserId = str("userId");
      const shapes = body.stampShapes;
      const choices = ["check", "star", "heart", "circle", "square", "moon", "sun", "flower", "flame", "clover", "sparkles", "diamond", "hexagon"];
      if (!shapes || typeof shapes !== "object" || Array.isArray(shapes) || !["daily", "weekly", "monthly"].every(period => choices.includes(String((shapes as Record<string, unknown>)[period])))) return json({ error: "스탬프 모양을 확인해 주세요." }, 400);
      if (!await DB.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(groupId, targetUserId).first()) return json({ error: "이 모임의 참여자만 설정할 수 있습니다." }, 403);
      const requested = shapes as Record<string, unknown>;
      if (requested.meeting !== undefined && !choices.includes(String(requested.meeting))) return json({ error: "모임 스탬프 모양을 확인해 주세요." }, 400);
      const settings = Object.fromEntries(["daily", "weekly", "monthly", "meeting"].map(period => [period, requested[period] ?? "check"]));
      await DB.prepare("UPDATE members SET stamp_shapes = ? WHERE group_id = ? AND user_id = ?").bind(JSON.stringify(settings), groupId, targetUserId).run();
      return json({ ok: true });
    }
    const readParticipants = async (period: string, fallbackTarget: number) => {
      if (!Array.isArray(body.participants) || !body.participants.length || body.participants.length > 6) return null;
      if (!["daily", "weekly", "monthly", "meeting"].includes(period)) return null;
      const participants: { userId: string; target: number }[] = [];
      for (const item of body.participants) {
        if (!item || typeof item !== "object") return null;
        const row = item as Record<string, unknown>;
        const userId = typeof row.userId === "string" ? row.userId.trim() : "";
        const target = period === "meeting" ? 1 : row.target == null ? fallbackTarget : Number(row.target);
        if (!userId || participants.some(p => p.userId === userId) || !validValue(target) || !(await membership(groupId, userId))) return null;
        participants.push({ userId, target });
      }
      return participants;
    };
    if (body.action === "saveDayRecords") {
      const targetUserId = str("userId");
      if (!validDate || !targetUserId || !(await membership(groupId, targetUserId))) return json({ error: "기록 날짜와 참여자를 확인해 주세요." }, 400);
      if (!Array.isArray(body.entries) || body.entries.length < 1 || body.entries.length > 100) return json({ error: "저장할 목표를 확인해 주세요." }, 400);
      const seen = new Set<string>();
      const statements = [];
      for (const item of body.entries) {
        if (!item || typeof item !== "object") return json({ error: "기록 형식을 확인해 주세요." }, 400);
        const entry = item as Record<string, unknown>;
        const scope = entry.scope;
        const goalId = typeof entry.goalId === "string" ? entry.goalId.trim() : "";
        const key = `${scope}:${goalId}`;
        const time = typeof entry.time === "string" ? entry.time.trim() : "";
        const amount = entry.amount === null ? null : Number(entry.amount);
        if (!goalId || seen.has(key) || !["shared", "personal"].includes(String(scope)) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) || (amount !== null && !validValue(amount))) return json({ error: "기록량과 시간을 확인해 주세요." }, 400);
        seen.add(key);
        const goal = scope === "shared"
          ? await DB.prepare("SELECT g.created_at AS createdAt, p.joined_at AS joinedAt, g.event_date AS eventDate FROM shared_goals g JOIN shared_participants p ON p.goal_id = g.id AND p.user_id = ? WHERE g.deleted_at IS NULL AND g.id = ? AND g.group_id = ?").bind(targetUserId, goalId, groupId).first<{ createdAt: string; joinedAt: string; eventDate?: string }>()
          : targetUserId === user.userId ? await DB.prepare("SELECT created_at AS createdAt FROM goals WHERE deleted_at IS NULL AND id = ? AND group_id = ? AND user_id = ?").bind(goalId, groupId, user.userId).first<{ createdAt: string; joinedAt?: string; eventDate?: string }>() : null;
        if (!goal || (goal.eventDate && (goal.eventDate !== recordDate || (amount !== null && amount !== 1))) || (!goal.eventDate && (goal.createdAt.slice(0, 10) > recordDate || (goal.joinedAt && goal.joinedAt.slice(0, 10) > recordDate)))) return json({ error: "이 날짜에 수정할 수 없는 목표입니다." }, 403);
        if (scope === "shared") {
          statements.push(amount === null
            ? DB.prepare("DELETE FROM shared_checkins WHERE goal_id = ? AND user_id = ? AND date = ?").bind(goalId, targetUserId, recordDate)
            : DB.prepare("INSERT INTO shared_checkins (goal_id, user_id, date, amount, performed_at, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(goal_id, user_id, date) DO UPDATE SET amount = excluded.amount, performed_at = excluded.performed_at").bind(goalId, targetUserId, recordDate, amount, time ? `${recordDate}T${time}:00+09:00` : null, now));
        } else {
          statements.push(amount === null
            ? DB.prepare("DELETE FROM checkins WHERE goal_id = ? AND date = ?").bind(goalId, recordDate)
            : DB.prepare("INSERT INTO checkins (goal_id, date, amount, performed_at, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(goal_id, date) DO UPDATE SET amount = excluded.amount, performed_at = excluded.performed_at").bind(goalId, recordDate, amount, time ? `${recordDate}T${time}:00+09:00` : null, now));
        }
      }
      await DB.batch(statements);
      for (const item of body.entries as Record<string, unknown>[]) {
        if (item.amount === null) await removeActivityPhotos(item.scope as "shared" | "personal", String(item.goalId), targetUserId, recordDate);
      }
      return json({ ok: true });
    }
    if (body.action === "addGoal") {
      const title = str("title");
      const icon = str("icon") || "auto";
      const memo = str("memo");
      const period = str("period");
      const visibility = str("visibility");
      const target = Number(body.target);
      const unit = str("unit") || "회";
      if (!title || title.length > 80 || memo.length > 300 || !["daily", "weekly", "monthly"].includes(period) || !validValue(target) || !validUnit(unit) || !validIcon(icon) || !["group", "private"].includes(visibility)) return json({ error: "목표 이름·수치·단위·아이콘을 확인해 주세요." }, 400);
      await DB.prepare("INSERT INTO goals (id, group_id, user_id, title, icon, memo, period, target, target_value, unit, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), groupId, user.userId, title, icon, memo, period, 1, target, unit, visibility, now).run();
      return json({ ok: true });
    }
    if (body.action === "updateGoal") {
      const goalId = str("goalId");
      const title = str("title"), memo = str("memo"), unit = str("unit"), icon = str("icon") || "auto";
      const target = Number(body.target), visibility = str("visibility");
      if (!title || title.length > 80 || memo.length > 300 || !validValue(target) || !validUnit(unit) || !validIcon(icon) || !["group", "private"].includes(visibility)) return json({ error: "목표 내용을 확인해 주세요." }, 400);
      const original = await DB.prepare("SELECT unit FROM goals WHERE deleted_at IS NULL AND id = ? AND group_id = ? AND user_id = ?").bind(goalId, groupId, user.userId).first<{ unit: string }>();
      if (!original) return json({ error: "본인의 목표만 편집할 수 있습니다." }, 403);
      if (unit !== original.unit && await DB.prepare("SELECT 1 FROM checkins WHERE goal_id = ? LIMIT 1").bind(goalId).first()) return json({ error: "기록이 있는 목표의 단위는 변경할 수 없습니다." }, 409);
      await DB.prepare("UPDATE goals SET title = ?, icon = ?, memo = ?, target_value = ?, unit = ?, visibility = ? WHERE id = ? AND group_id = ? AND user_id = ?").bind(title, icon, memo, target, unit, visibility, goalId, groupId, user.userId).run();
      if (visibility === "private") await removeActivityPhotos("personal", goalId);
      return json({ ok: true });
    }
    if (body.action === "addSharedGoal") {
      const title = str("title");
      const icon = str("icon") || "auto";
      const memo = str("memo");
      const period = str("period");
      const eventDate = period === "meeting" ? str("eventDate") : null;
      if (period === "meeting" && !validEventDate(eventDate)) return json({ error: "모임 날짜를 확인해 주세요." }, 400);
      const target = period === "meeting" ? 1 : Number(body.target);
      const unit = period === "meeting" ? "회" : str("unit") || "회";
      if (!title || title.length > 80 || memo.length > 300 || !["daily", "weekly", "monthly", "meeting"].includes(period) || !validValue(target) || !validUnit(unit) || !validIcon(icon)) return json({ error: "목표 이름·수치·단위·아이콘을 확인해 주세요." }, 400);
      const duplicate = await DB.prepare("SELECT 1 FROM shared_goals WHERE deleted_at IS NULL AND group_id = ? AND period = ? AND lower(title) = lower(?) AND COALESCE(event_date, '') = ?").bind(groupId, period, title, eventDate || "").first();
      if (duplicate) return json({ error: "같은 이름의 공통 목표가 이미 있습니다. 해당 목표에 참여해 주세요." }, 409);
      const participants = body.participants == null ? [{ userId: user.userId, target }] : await readParticipants(period, target);
      if (!participants) return json({ error: "참여자와 각자의 목표량을 확인해 주세요." }, 400);
      const id = crypto.randomUUID();
      await DB.batch([
        DB.prepare("INSERT INTO shared_goals (id, group_id, creator_id, title, icon, memo, period, event_date, target, target_value, unit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, groupId, user.userId, title, icon, memo, period, eventDate, 1, target, unit, now),
        ...participants.map(p => DB.prepare("INSERT INTO shared_participants (goal_id, user_id, target, target_value, joined_at) VALUES (?, ?, ?, ?, ?)").bind(id, p.userId, 1, p.target, now)),
      ]);
      return json({ ok: true });
    }
    if (["toggleSharedCheckin", "setSharedRecord", "deleteSharedRecord", "deleteSharedGoal", "updateSharedParticipants", "setMySharedTarget"].includes(String(body.action))) {
      const goalId = str("goalId");
      const goal = await DB.prepare("SELECT creator_id AS creatorId, period, event_date AS eventDate, COALESCE(target_value, target) AS target, unit FROM shared_goals WHERE deleted_at IS NULL AND id = ? AND group_id = ?").bind(goalId, groupId).first<{ creatorId: string; period: string; eventDate: string | null; target: number; unit: string }>();
      if (!goal) return json({ error: "공통 목표를 찾지 못했습니다." }, 404);
      if (body.action === "updateSharedParticipants") {
        const eventDate = goal.period === "meeting" ? str("eventDate") || goal.eventDate : null;
        if (goal.period === "meeting" && !validEventDate(eventDate)) return json({ error: "모임 날짜를 확인해 주세요." }, 400);
        if (eventDate !== goal.eventDate && await DB.prepare("SELECT 1 FROM shared_checkins WHERE goal_id = ? LIMIT 1").bind(goalId).first()) return json({ error: "참여 기록이 있는 모임의 날짜는 변경할 수 없습니다." }, 409);
        const title = str("title");
        const icon = str("icon") || "auto";
        const memo = str("memo");
        if (!title || title.length > 80 || memo.length > 300 || !validIcon(icon)) return json({ error: "목표 제목과 아이콘을 확인해 주세요." }, 400);
        const duplicate = await DB.prepare("SELECT 1 FROM shared_goals WHERE deleted_at IS NULL AND group_id = ? AND period = ? AND lower(title) = lower(?) AND id <> ? AND COALESCE(event_date, '') = ?").bind(groupId, goal.period, title, goalId, eventDate || "").first();
        if (duplicate) return json({ error: "같은 이름의 공통 목표가 이미 있습니다." }, 409);
        const participants = await readParticipants(goal.period, goal.target);
        const unit = goal.period === "meeting" ? "회" : str("unit") || "회";
        if (!validUnit(unit)) return json({ error: "단위를 확인해 주세요." }, 400);
        if (unit !== goal.unit && await DB.prepare("SELECT 1 FROM shared_checkins WHERE goal_id = ? LIMIT 1").bind(goalId).first()) return json({ error: "기록이 있는 목표의 단위는 변경할 수 없습니다." }, 409);
        if (!participants) return json({ error: "참여자와 각자의 목표량을 확인해 주세요." }, 400);
        const existing = (await DB.prepare("SELECT p.user_id AS userId FROM shared_participants p JOIN members m ON m.user_id = p.user_id AND m.group_id = ? WHERE p.goal_id = ? AND m.kicked_at IS NULL").bind(groupId, goalId).all<{ userId: string }>()).results;
        for (const previous of existing.filter(p => !participants.some(next => next.userId === p.userId))) {
          if (await DB.prepare("SELECT 1 FROM shared_checkins WHERE goal_id = ? AND user_id = ? LIMIT 1").bind(goalId, previous.userId).first()) {
            return json({ error: "기록이 있는 참여자는 제외할 수 없습니다." }, 409);
          }
        }
        await DB.batch([
          DB.prepare("UPDATE shared_goals SET title = ?, icon = ?, memo = ?, unit = ?, event_date = ? WHERE id = ? AND group_id = ?").bind(title, icon, memo, unit, eventDate, goalId, groupId),
          ...existing.filter(p => !participants.some(next => next.userId === p.userId)).map(p => DB.prepare("DELETE FROM shared_participants WHERE goal_id = ? AND user_id = ?").bind(goalId, p.userId)),
          ...participants.map(p => DB.prepare("INSERT INTO shared_participants (goal_id, user_id, target, target_value, joined_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(goal_id, user_id) DO UPDATE SET target_value = excluded.target_value").bind(goalId, p.userId, 1, p.target, now)),
        ]);
      } else if (body.action === "setMySharedTarget") {
        const target = Number(body.target);
        const targetUserId = str("userId") || user.userId;
        if (goal.period === "meeting" && target !== 1) return json({ error: "모임은 한 번의 참여로 기록합니다." }, 400);
        if (!validValue(target)) return json({ error: "목표량을 확인해 주세요." }, 400);
        const result = await DB.prepare("UPDATE shared_participants SET target_value = ? WHERE goal_id = ? AND user_id = ?").bind(target, goalId, targetUserId).run();
        if (!result.meta.changes) return json({ error: "참여 중인 목표만 수정할 수 있습니다." }, 403);
      } else if (body.action === "deleteSharedGoal") {
        await DB.prepare("UPDATE shared_goals SET deleted_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL").bind(now, goalId, groupId).run();
      } else {
        const targetUserId = str("userId") || user.userId;
        const participant = await DB.prepare("SELECT 1 FROM shared_participants WHERE goal_id = ? AND user_id = ?").bind(goalId, targetUserId).first();
        if (!participant) return json({ error: "먼저 공통 목표에 참여해 주세요." }, 403);
        const date = recordDate;
        if (goal.period === "meeting" && (date !== goal.eventDate || (body.action === "setSharedRecord" && Number(body.amount) !== 1))) return json({ error: "모임 당일에 한 번의 참여를 기록해 주세요." }, 400);
        if (!validDate || !validTime) return json({ error: "기록 날짜와 시간을 확인해 주세요." }, 400);
        if (body.action === "setSharedRecord") {
          const amount = Number(body.amount);
          if (!validValue(amount)) return json({ error: "오늘 기록한 양을 확인해 주세요." }, 400);
          await DB.prepare("INSERT INTO shared_checkins (goal_id, user_id, date, amount, performed_at, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(goal_id, user_id, date) DO UPDATE SET amount = excluded.amount, performed_at = excluded.performed_at").bind(goalId, targetUserId, date, amount, performedAt, now).run();
          return json({ ok: true });
        }
        if (body.action === "deleteSharedRecord") {
          await DB.prepare("DELETE FROM shared_checkins WHERE goal_id = ? AND user_id = ? AND date = ?").bind(goalId, targetUserId, date).run();
          await removeActivityPhotos("shared", goalId, targetUserId, date);
          return json({ ok: true });
        }
        const existing = await DB.prepare("SELECT 1 FROM shared_checkins WHERE goal_id = ? AND user_id = ? AND date = ?").bind(goalId, targetUserId, date).first();
        if (existing) { await DB.prepare("DELETE FROM shared_checkins WHERE goal_id = ? AND user_id = ? AND date = ?").bind(goalId, targetUserId, date).run(); await removeActivityPhotos("shared", goalId, targetUserId, date); }
        else await DB.prepare("INSERT INTO shared_checkins (goal_id, user_id, date, created_at) VALUES (?, ?, ?, ?)").bind(goalId, targetUserId, date, now).run();
      }
      return json({ ok: true });
    }
    if (["toggleCheckin", "setPersonalRecord", "deletePersonalRecord", "deleteGoal"].includes(String(body.action))) {
      const goalId = str("goalId");
      const goal = await DB.prepare("SELECT id FROM goals WHERE deleted_at IS NULL AND id = ? AND group_id = ? AND user_id = ?").bind(goalId, groupId, user.userId).first();
      if (!goal) return json({ error: "본인의 목표만 변경할 수 있습니다." }, 403);
      if (body.action === "deleteGoal") {
        await DB.prepare("UPDATE goals SET deleted_at = ? WHERE id = ? AND group_id = ? AND user_id = ? AND deleted_at IS NULL").bind(now, goalId, groupId, user.userId).run();
      } else {
        const date = recordDate;
        if (!validDate || !validTime) return json({ error: "기록 날짜와 시간을 확인해 주세요." }, 400);
        if (body.action === "setPersonalRecord") {
          const amount = Number(body.amount);
          if (!validValue(amount)) return json({ error: "오늘 기록한 양을 확인해 주세요." }, 400);
          await DB.prepare("INSERT INTO checkins (goal_id, date, amount, performed_at, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(goal_id, date) DO UPDATE SET amount = excluded.amount, performed_at = excluded.performed_at").bind(goalId, date, amount, performedAt, now).run();
          return json({ ok: true });
        }
        if (body.action === "deletePersonalRecord") {
          await DB.prepare("DELETE FROM checkins WHERE goal_id = ? AND date = ?").bind(goalId, date).run();
          await removeActivityPhotos("personal", goalId, user.userId, date);
          return json({ ok: true });
        }
        const existing = await DB.prepare("SELECT 1 FROM checkins WHERE goal_id = ? AND date = ?").bind(goalId, date).first();
        if (existing) { await DB.prepare("DELETE FROM checkins WHERE goal_id = ? AND date = ?").bind(goalId, date).run(); await removeActivityPhotos("personal", goalId, user.userId, date); }
        else await DB.prepare("INSERT INTO checkins (goal_id, date, created_at) VALUES (?, ?, ?)").bind(goalId, date, now).run();
      }
      return json({ ok: true });
    }
    return json({ error: "지원하지 않는 작업입니다." }, 400);
  } catch (error) {
    console.error("Board action failed", error);
    return json({ error: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." }, 503);
  }
}


