export type AnalysisGoal = { id: string; title: string; scope: "shared" | "personal"; period: "daily" | "weekly" | "monthly" | "meeting"; target: number; unit: string; createdAt: string; joinedAt?: string; eventDate?: string | null };
export type AnalysisRecord = { scope: "shared" | "personal"; goalId: string; userId: string; date: string; amount: number };
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
function localDate(timestamp: string) { return timestamp.includes("T") ? new Date(Date.parse(timestamp) + 9 * 3600000).toISOString().slice(0, 10) : timestamp.slice(0, 10); }
export function bucketStart(date: string, period: AnalysisGoal["period"]) {
  if (period === "monthly") return `${date.slice(0, 7)}-01`;
  if (period === "weekly") return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
  return date;
}
function nextBucket(date: string, period: AnalysisGoal["period"]) {
  if (period === "monthly") { const [y, m] = date.split("-").map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); }
  return addDays(date, period === "weekly" ? 7 : 1);
}
export function analyzeGoal(goal: AnalysisGoal, records: AnalysisRecord[], userId: string, today: string, rangeStart: string, rangeEnd = today) {
  const end = rangeEnd < today ? rangeEnd : today;
  const eligible = goal.eventDate || [localDate(goal.createdAt), goal.joinedAt ? localDate(goal.joinedAt) : ""].sort().at(-1)!;
  const history = records.filter(r => r.userId === userId && r.scope === goal.scope && r.goalId === goal.id && r.date >= eligible && r.date <= today && (!goal.eventDate || r.date === goal.eventDate));
  const buckets = new Map<string, number>();
  for (const record of history.filter(record => record.date <= end)) { const key = bucketStart(record.date, goal.period); buckets.set(key, (buckets.get(key) ?? 0) + record.amount); }
  const start = rangeStart > eligible ? rangeStart : eligible;
  let total = 0, done = 0;
  if (goal.period === "meeting") { if (eligible >= rangeStart && eligible <= end) { total = 1; done = (buckets.get(eligible) ?? 0) >= goal.target ? 1 : 0; } }
  else if (start <= end) for (let day = bucketStart(start, goal.period); day <= end; day = nextBucket(day, goal.period)) { total++; if ((buckets.get(day) ?? 0) + 1e-9 >= goal.target) done++; }
  let longest = 0, current = 0, run = 0;
  if (goal.period === "daily" && eligible <= today) {
    const dailyTotals = new Map<string, number>();
    for (const record of history) dailyTotals.set(record.date, (dailyTotals.get(record.date) ?? 0) + record.amount);
    for (let day = eligible; day <= today; day = addDays(day, 1)) { run = (dailyTotals.get(day) ?? 0) + 1e-9 >= goal.target ? run + 1 : 0; longest = Math.max(longest, run); }
    let day = (dailyTotals.get(today) ?? 0) + 1e-9 >= goal.target ? today : addDays(today, -1);
    while (day >= eligible && (dailyTotals.get(day) ?? 0) + 1e-9 >= goal.target) { current++; day = addDays(day, -1); }
  }
  const selectedRecords = history.filter(r => r.date >= rangeStart && r.date <= end);
  const cumulative = selectedRecords.reduce((sum, r) => sum + r.amount, 0);
  return { goal, done, total, rate: total ? Math.round(done / total * 100) : 0, cumulative, current, longest, selectedRecords };
}

export type AnalysisRange = "weekly" | "monthly" | "all";
export function shiftMonth(date: string, offset: number) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
}
export function analysisWindow(range: AnalysisRange, anchor: string, today: string) {
  const start = range === "all" ? "0000-01-01" : bucketStart(anchor, range);
  const end = range === "all" ? today : range === "weekly" ? addDays(start, 6) : addDays(shiftMonth(start, 1), -1);
  return { start, end, through: end < today ? end : today };
}
