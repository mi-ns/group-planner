import { env } from "./runtime";
import type { AnalysisRecord } from "./goal-analysis";
import { moveReportPeriod, reportWindow, type ReportRange, type ReportSource, type ReportMember, type ReportGoal } from "./group-report";

export async function loadReportSource(groupId: string, range: ReportRange, anchor: string, today: string): Promise<ReportSource> {
  const window = reportWindow(range, anchor, today);
  const start = reportWindow(range, moveReportPeriod(range, window.start, -1), today).start;
  const DB = env.DB;
  const [members, goals, records] = await Promise.all([
    DB.prepare("SELECT user_id AS userId, name, avatar, joined_at AS joinedAt FROM members WHERE group_id = ? AND kicked_at IS NULL ORDER BY joined_at, user_id").bind(groupId).all<ReportMember>(),
    DB.prepare(`SELECT g.id, 'personal' AS scope, g.user_id AS userId, g.title, g.period, COALESCE(g.target_value, g.target) AS target, g.unit, g.created_at AS createdAt, NULL AS joinedAt, NULL AS eventDate, g.visibility
      FROM goals g JOIN members m ON m.group_id = g.group_id AND m.user_id = g.user_id
      WHERE g.group_id = ? AND g.deleted_at IS NULL AND g.visibility = 'group' AND m.kicked_at IS NULL
      UNION ALL SELECT g.id, 'shared' AS scope, p.user_id AS userId, g.title, g.period, COALESCE(p.target_value, p.target, g.target_value, g.target) AS target, g.unit, g.created_at AS createdAt, p.joined_at AS joinedAt, g.event_date AS eventDate, 'group' AS visibility
      FROM shared_goals g JOIN shared_participants p ON p.goal_id = g.id JOIN members m ON m.group_id = g.group_id AND m.user_id = p.user_id
      WHERE g.group_id = ? AND g.deleted_at IS NULL AND m.kicked_at IS NULL ORDER BY scope, id, userId`).bind(groupId, groupId).all<ReportGoal>(),
    DB.prepare(`SELECT 'personal' AS scope, c.goal_id AS goalId, g.user_id AS userId, c.date, c.amount
      FROM checkins c JOIN goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = g.user_id
      WHERE g.group_id = ? AND g.deleted_at IS NULL AND g.visibility = 'group' AND m.kicked_at IS NULL AND c.date >= ? AND c.date <= ?
      UNION ALL SELECT 'shared' AS scope, c.goal_id AS goalId, c.user_id AS userId, c.date, c.amount
      FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN shared_participants p ON p.goal_id = g.id AND p.user_id = c.user_id JOIN members m ON m.group_id = g.group_id AND m.user_id = c.user_id
      WHERE g.group_id = ? AND g.deleted_at IS NULL AND m.kicked_at IS NULL AND c.date >= ? AND c.date <= ? ORDER BY date, scope, goalId, userId`).bind(groupId, start, window.through, groupId, start, window.through).all<AnalysisRecord>(),
  ]);
  return { members: members.results, goals: goals.results, records: records.results };
}
