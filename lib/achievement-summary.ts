import type { MemberSession } from "@/app/member-auth";
import { achievementStats, type AchievementRecord } from "./achievements";
import { env } from "./runtime";

export async function getAchievementSummary(member: MemberSession) {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const [personal, shared] = await Promise.all([
    env.DB.prepare(`SELECT g.id AS goalId,'personal' AS scope,g.period,COALESCE(g.target_value,g.target) AS target,c.date,c.amount
      FROM goals g JOIN checkins c ON c.goal_id=g.id
      WHERE g.group_id=? AND g.user_id=? AND g.deleted_at IS NULL AND c.date<=?`)
      .bind(member.groupId, member.userId, today).all<AchievementRecord>(),
    env.DB.prepare(`SELECT g.id AS goalId,'shared' AS scope,g.period,g.event_date AS eventDate,
      COALESCE(p.target_value,p.target,g.target_value,g.target) AS target,c.date,c.amount
      FROM shared_goals g JOIN shared_participants p ON p.goal_id=g.id AND p.user_id=?
      JOIN shared_checkins c ON c.goal_id=g.id AND c.user_id=p.user_id
      WHERE g.group_id=? AND g.deleted_at IS NULL AND c.date<=?`)
      .bind(member.userId, member.groupId, today).all<AchievementRecord>(),
  ]);
  return { name: member.name, stats: achievementStats([...personal.results, ...shared.results], today) };
}

export type AchievementSummary = Awaited<ReturnType<typeof getAchievementSummary>>;
