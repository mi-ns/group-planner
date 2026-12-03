import type { Board } from "@/app/dashboard";
import type { MemberSession } from "@/app/member-auth";
import { env } from "@/lib/runtime";

const DB = env.DB;
type Member = Board["members"][number];
type StoredMember = Omit<Member, "stampShapes"> & { stampShapes: string | null };

export function todayKst() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// libSQL also puts non-enumerable numeric properties on its rows. Keep the same
// plain objects for server-rendered props and for the board's JSON response.
function plainRows<T extends object>(rows: T[]): T[] {
  return rows.map(row => ({ ...row }));
}

// The caller supplies the server-verified identity. A board read never seeds
// the demo, updates credentials, or changes existing records.
export async function getBoardForMember(
  user: Pick<MemberSession, "groupId" | "userId">,
  monthOverride?: string,
  fullHistory = false,
): Promise<Board> {
  const { groupId } = user;
  const today = todayKst();
  const requestedMonth = monthOverride || today.slice(0, 7);
  const historyStart = fullHistory ? "0000-01-01" : new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  const monthStart = `${requestedMonth}-01`;
  const [year, month] = requestedMonth.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const firstDay = new Date(`${monthStart}T00:00:00Z`);
  firstDay.setUTCDate(firstDay.getUTCDate() - ((firstDay.getUTCDay() + 6) % 7));
  const calendarStart = firstDay.toISOString().slice(0, 10);
  const [groupRows, notice, members, goals, checkins, sharedGoals, sharedParticipants, sharedCheckins, calendarShared, calendarPersonal, linkedMembers] = await Promise.all([
    DB.prepare("SELECT g.id, g.name, g.invite_code AS inviteCode, g.owner_id AS ownerId, g.deputy_id AS deputyId FROM groups g WHERE g.id = ?").bind(groupId).all<Board["groups"][number]>(),
    DB.prepare("SELECT body, author_id AS authorId, updated_at AS updatedAt FROM group_notices WHERE group_id = ?").bind(groupId).first<NonNullable<Board["notice"]>>(),
    DB.prepare("SELECT user_id AS userId, name, avatar, stamp_shapes AS stampShapes FROM members WHERE group_id = ? AND kicked_at IS NULL ORDER BY joined_at").bind(groupId).all<StoredMember>(),
    DB.prepare("SELECT id, user_id AS userId, title, icon, memo, period, COALESCE(target_value, target) AS target, unit, visibility, created_at AS createdAt FROM goals WHERE deleted_at IS NULL AND group_id = ? AND (visibility = 'group' OR user_id = ?) ORDER BY created_at DESC").bind(groupId, user.userId).all<Board["goals"][number]>(),
    DB.prepare("SELECT c.goal_id AS goalId, c.date, c.amount, c.performed_at AS performedAt FROM checkins c JOIN goals g ON g.id = c.goal_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND (g.visibility = 'group' OR g.user_id = ?) AND c.date >= ?").bind(groupId, user.userId, historyStart).all<Board["checkins"][number]>(),
    DB.prepare("SELECT id, creator_id AS creatorId, title, icon, memo, period, event_date AS eventDate, COALESCE(target_value, target) AS target, unit, created_at AS createdAt FROM shared_goals WHERE deleted_at IS NULL AND group_id = ? ORDER BY created_at DESC").bind(groupId).all<Board["sharedGoals"][number]>(),
    DB.prepare("SELECT p.goal_id AS goalId, p.user_id AS userId, COALESCE(p.target_value, p.target) AS target, p.joined_at AS joinedAt, m.name FROM shared_participants p JOIN shared_goals g ON g.id = p.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = p.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND m.kicked_at IS NULL ORDER BY p.joined_at").bind(groupId).all<Board["sharedParticipants"][number]>(),
    DB.prepare("SELECT c.goal_id AS goalId, c.user_id AS userId, c.date, c.amount, c.performed_at AS performedAt FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN shared_participants p ON p.goal_id = c.goal_id AND p.user_id = c.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND (g.period = 'meeting' OR c.date >= ?)").bind(groupId, historyStart).all<Board["sharedCheckins"][number]>(),
    DB.prepare("SELECT 'shared' AS scope, c.goal_id AS goalId, c.user_id AS userId, m.name, g.title, g.period, g.unit, c.date, c.amount, c.performed_at AS performedAt FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = c.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND c.date >= ? AND c.date < ? ORDER BY c.date, c.performed_at").bind(groupId, fullHistory ? "0000-01-01" : calendarStart, fullHistory ? `${today}T` : monthEnd).all<Board["calendarRecords"][number]>(),
    DB.prepare("SELECT 'personal' AS scope, c.goal_id AS goalId, g.user_id AS userId, m.name, g.title, g.period, g.unit, c.date, c.amount, c.performed_at AS performedAt FROM checkins c JOIN goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = g.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND (g.visibility = 'group' OR g.user_id = ?) AND c.date >= ? AND c.date < ? ORDER BY c.date, c.performed_at").bind(groupId, user.userId, fullHistory ? "0000-01-01" : calendarStart, fullHistory ? `${today}T` : monthEnd).all<Board["calendarRecords"][number]>(),
    DB.prepare("SELECT DISTINCT l.user_id AS userId FROM watch_links l JOIN members m ON m.group_id=l.group_id AND m.user_id=l.user_id JOIN goals g ON g.id=l.goal_id WHERE l.group_id=? AND l.expires_at>? AND m.kicked_at IS NULL AND m.blocked_at IS NULL AND g.deleted_at IS NULL").bind(groupId, new Date().toISOString()).all<{ userId: string }>(),
  ]);
  const starterAvatars: Record<string, string> = { "재호": "fox", "도윤": "penguin", "민준": "bear", "지호": "rabbit" };
  const characterOptions = ["fox", "penguin", "bear", "rabbit"];
  let memberIndex = 0;
  const visibleMembers = members.results.map<Member>(row => {
    let stampShapes: Member["stampShapes"] = null;
    try { stampShapes = row.stampShapes ? JSON.parse(row.stampShapes) : null; } catch { /* Use defaults for older preferences. */ }
    const member = { ...row, avatar: row.avatar === "snoopy" ? "dog" : row.avatar, stampShapes };
    if (member.name.startsWith("방문자-")) return member;
    const fallback = groupId === "2633d297-2490-45ef-85e5-a00602faea22"
      ? starterAvatars[member.name]
      : characterOptions[memberIndex % characterOptions.length];
    memberIndex++;
    return { ...member, avatar: member.avatar || fallback || null };
  });
  // Keep join order within each role; sort after assigning fallback avatars.
  const groups = plainRows(groupRows.results);
  const group = groups.find(group => group.id === groupId);
  const memberPriority = (userId: string) => userId === user.userId ? 0 : userId === group?.ownerId ? 1 : userId === group?.deputyId ? 2 : 3;
  visibleMembers.sort((a, b) => memberPriority(a.userId) - memberPriority(b.userId));
  const memberOrder = new Map(visibleMembers.map((member, index) => [member.userId, index]));
  const participants = plainRows(sharedParticipants.results);
  participants.sort((a, b) => (memberOrder.get(a.userId) ?? Infinity) - (memberOrder.get(b.userId) ?? Infinity));
  return {
    groups,
    notice: notice ? { ...notice } : null,
    linkedUserIds: linkedMembers.results.map(member => member.userId),
    members: visibleMembers,
    goals: plainRows(goals.results),
    checkins: plainRows(checkins.results),
    sharedGoals: plainRows(sharedGoals.results),
    sharedParticipants: participants,
    sharedCheckins: plainRows(sharedCheckins.results),
    calendarRecords: plainRows([...calendarShared.results, ...calendarPersonal.results]),
    today,
  };
}
