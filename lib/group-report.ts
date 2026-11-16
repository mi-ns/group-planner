import { addDays, bucketStart, shiftMonth, type AnalysisGoal, type AnalysisRecord } from "./goal-analysis";

export type ReportRange = "weekly" | "monthly" | "yearly";
export const reportLabels = { weekly: "주간", monthly: "월간", yearly: "연간" };
export function validReportDate(value: unknown): value is string {
  return typeof value === "string" && /^(20\d{2}|2100)-(0[1-9]|1[0-2])-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
export function reportWindow(range: ReportRange, anchor: string, today: string) {
  const start = range === "yearly" ? `${anchor.slice(0, 4)}-01-01` : bucketStart(anchor, range);
  const end = range === "weekly" ? addDays(start, 6) : range === "monthly" ? addDays(shiftMonth(start, 1), -1) : `${anchor.slice(0, 4)}-12-31`;
  return { start, end, through: end < today ? end : today, partial: end >= today };
}
export function moveReportPeriod(range: ReportRange, anchor: string, offset: number) {
  return range === "weekly" ? addDays(bucketStart(anchor, "weekly"), offset * 7)
    : shiftMonth(range === "yearly" ? `${anchor.slice(0, 4)}-01-01` : anchor, offset * (range === "yearly" ? 12 : 1));
}
export type ReportMember = { userId: string; name: string; avatar: string | null; joinedAt: string };
export type ReportGoal = AnalysisGoal & { userId: string; visibility?: string };
export type ReportSource = { members: ReportMember[]; goals: ReportGoal[]; records: AnalysisRecord[] };
export type ReportFact = { id: string; label: string };
export type ReportPerson = {
  id: string; name: string; avatar: string | null; records: number; activeDays: number; streak: number;
  done: number; total: number; rate: number | null; sundayPercent: number; latePercent: number;
  previousRecords: number; previousComparable: boolean; facts: ReportFact[];
};
export type ReportFacts = {
  range: ReportRange; window: ReturnType<typeof reportWindow>; previous: ReturnType<typeof reportWindow>;
  people: ReportPerson[]; facts: ReportFact[]; recordCount: number; activeDays: number;
  activeMembers: number; done: number; total: number; rate: number | null; bestMonth: string | null;
};
export type ReportWriting = {
  headline: string; summary: string;
  cards: { memberId: string; title: string; comment: string; evidenceIds: string[] }[];
  pattern: { title: string; comment: string; evidenceIds: string[] };
  next: { title: string; body: string };
};
export type GroupReport = { facts: ReportFacts; writing: ReportWriting; mode: "ai" | "rules"; generatedAt: string; cached: boolean; notice?: string };
const localDay = (timestamp: string) => timestamp.includes("T") ? new Date(Date.parse(timestamp) + 9 * 3600000).toISOString().slice(0, 10) : timestamp.slice(0, 10);
const amount = (value: number) => Number(value.toFixed(3)).toLocaleString("ko-KR");
const max = (...dates: string[]) => dates.sort().at(-1)!;
function goalEligible(goal: ReportGoal, member: ReportMember) { return max(localDay(goal.createdAt), localDay(member.joinedAt), goal.joinedAt ? localDay(goal.joinedAt) : ""); }
function bucketEnd(start: string, period: AnalysisGoal["period"]) { return period === "monthly" ? addDays(shiftMonth(start, 1), -1) : addDays(start, period === "weekly" ? 6 : 0); }

// Pure calculation shared by tests. Source data is loaded and filtered on the server.
// Private goals never enter a group report, including the requesting member's.
export function buildReportFacts(source: ReportSource, range: ReportRange, anchor: string, today: string): ReportFacts {
  const window = reportWindow(range, anchor, today);
  const previous = reportWindow(range, moveReportPeriod(range, window.start, -1), today);
  if (window.partial) {
    const elapsed = Math.round((Date.parse(window.through) - Date.parse(window.start)) / 86400000);
    previous.through = [previous.end, addDays(previous.start, elapsed)].sort()[0];
  }
  const members = source.members.filter(m => !m.name.startsWith("방문자-") && localDay(m.joinedAt) <= window.through);
  const goals = source.goals.filter(g => g.visibility !== "private");
  const people = members.map((member, index): ReportPerson => {
    const id = `m${index}`;
    const personalGoals = goals.filter(g => g.userId === member.userId && goalEligible(g, member) <= window.through);
    const goalMap = new Map(personalGoals.map(g => [`${g.scope}:${g.id}`, g]));
    const validRecords = source.records.filter(r => {
      const goal = goalMap.get(`${r.scope}:${r.goalId}`);
      return r.userId === member.userId && goal && Number.isFinite(r.amount) && r.amount > 0
        && r.date >= goalEligible(goal, member) && (!goal.eventDate || r.date === goal.eventDate);
    });
    const selected = validRecords.filter(r => r.date >= window.start && r.date <= window.through);
    const prior = validRecords.filter(r => r.date >= previous.start && r.date <= previous.through);
    const dates = [...new Set(selected.map(r => r.date))].sort();
    let run = 0, streak = 0, last = "";
    for (const day of dates) { run = last && day === addDays(last, 1) ? run + 1 : 1; streak = Math.max(streak, run); last = day; }
    let total = 0, done = 0;
    const goalFacts: ReportFact[] = [];
    for (const goal of personalGoals) {
      const eligible = goalEligible(goal, member);
      const sums = new Map<string, number>();
      const ownRecords = selected.filter(r => r.scope === goal.scope && r.goalId === goal.id);
      for (const r of ownRecords) { const key = bucketStart(r.date, goal.period); sums.set(key, (sums.get(key) ?? 0) + r.amount); }
      let count = 0, complete = 0;
      if (goal.period === "meeting") {
        const day = goal.eventDate || "";
        if (day >= max(window.start, eligible) && day <= window.through && day < today) { count = 1; complete = (sums.get(day) ?? 0) >= goal.target ? 1 : 0; }
      } else {
        for (let day = bucketStart(max(window.start, eligible), goal.period); day <= window.through;) {
          const end = bucketEnd(day, goal.period);
          // Only whole, finished cycles. Incomplete weeks/months are not failures.
          if (day >= window.start && day >= eligible && end <= window.through && end < today) {
            count++; if ((sums.get(day) ?? 0) + 1e-9 >= goal.target) complete++;
          }
          day = addDays(end, 1);
        }
      }
      total += count; done += complete;
      if (ownRecords.length || count) goalFacts.push({ id: `${id}-goal-${goalFacts.length}`, label: `${goal.title.slice(0, 80)}: 기간 내 ${amount(ownRecords.reduce((sum, r) => sum + r.amount, 0))}${goal.unit}, 완료 회차 ${complete}/${count}${count ? ` (회차당 목표 ${amount(goal.target)}${goal.unit})` : " (끝난 회차 없음)"}` });
    }
    const lateStart = addDays(window.start, Math.floor((Date.parse(window.end) - Date.parse(window.start)) / 86400000 * .75));
    const sundayPercent = selected.length ? Math.round(selected.filter(r => new Date(`${r.date}T00:00:00Z`).getUTCDay() === 0).length / selected.length * 100) : 0;
    const latePercent = selected.length ? Math.round(selected.filter(r => r.date >= lateStart).length / selected.length * 100) : 0;
    const previousComparable = localDay(member.joinedAt) <= previous.start && personalGoals.some(g => goalEligible(g, member) <= previous.start);
    const facts: ReportFact[] = [
      { id: `${id}-records`, label: `목표 기록 ${selected.length}건 · 기록한 날 ${dates.length}일 · 최대 연속 기록 ${streak}일` },
      { id: `${id}-completion`, label: `종료된 전체 회차 ${done}/${total} 달성${total ? ` (${Math.round(done / total * 100)}%)` : " · 판단할 회차 없음"}` },
      { id: `${id}-timing`, label: `기록 날짜 기준: 일요일 ${sundayPercent}% · 기간 마지막 1/4에 ${latePercent}%` },
      ...goalFacts.slice(0, 3),
    ];
    if (previousComparable) facts.push({ id: `${id}-previous`, label: `이전 기간 같은 경과일 범위 ${prior.length}건 → 이번 기간 ${selected.length}건 (현재 목표 기준)` });
    return { id, name: member.name, avatar: member.avatar === "snoopy" ? "dog" : member.avatar, records: selected.length, activeDays: dates.length, streak, done, total, rate: total ? Math.round(done / total * 100) : null, sundayPercent, latePercent, previousRecords: prior.length, previousComparable, facts };
  });
  const recordCount = people.reduce((s, p) => s + p.records, 0);
  const eligibleRecords = source.records.filter(r => {
    const member = members.find(m => m.userId === r.userId);
    const goal = goals.find(g => g.id === r.goalId && g.scope === r.scope && g.userId === r.userId);
    return member && goal && r.amount > 0 && r.date >= max(window.start, goalEligible(goal, member)) && r.date <= window.through && (!goal.eventDate || goal.eventDate === r.date);
  });
  const months = new Map<string, number>();
  for (const r of eligibleRecords) months.set(r.date.slice(0, 7), (months.get(r.date.slice(0, 7)) ?? 0) + 1);
  const bestMonth = [...months].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  const total = people.reduce((s, p) => s + p.total, 0), done = people.reduce((s, p) => s + p.done, 0);
  const activeMembers = people.filter(p => p.records).length, activeDays = new Set(eligibleRecords.map(r => r.date)).size;
  const facts: ReportFact[] = [
    { id: "group-records", label: `모임 기록 ${recordCount}건 · ${people.length}명 중 ${activeMembers}명이 기록 · 기록한 날짜 ${activeDays}일` },
    { id: "group-completion", label: `종료된 전체 회차 ${done}/${total} 달성${total ? ` (${Math.round(done / total * 100)}%)` : " · 판단할 회차 없음"}` },
  ];
  if (range === "yearly" && bestMonth) facts.push({ id: "group-best-month", label: `기록이 가장 많았던 달: ${Number(bestMonth.slice(5))}월 (${months.get(bestMonth)}건) · 기록이 있었던 달 ${months.size}개월` });
  return { range, window, previous, people, facts, recordCount, activeDays, activeMembers, done, total, rate: total ? Math.round(done / total * 100) : null, bestMonth };
}

// Honest, usable fallback when AI is not configured or is temporarily unavailable.
export function ruleReport(f: ReportFacts): ReportWriting {
  const noun = f.range === "weekly" ? "선택한 주" : f.range === "monthly" ? "선택한 달" : `${f.window.start.slice(0, 4)}년`;
  const cards = f.people.map(p => {
    let title = "조용히 기록 쌓는 중", comment = "기록이 차곡차곡 남았습니다. 다음 결산에서 더 큰소리칠 근거를 모으는 중입니다.", evidenceIds = [`${p.id}-records`];
    if (!p.records) { title = "활동 증거 제출 대기"; comment = "이 기간에 남긴 기록이 없습니다. 실제로 뭘 했는지는 모르겠고, 결산 담당자는 지금 빈 서류를 보고 있습니다. 기록부터 제출해 주세요."; }
    else if (p.records < 3) { title = "분량 확보 중"; comment = "등장한 건 확인했습니다. 아직 캐릭터를 확정하기에는 분량이 부족합니다. 다음 기록을 기다리겠습니다."; }
    else if (p.rate !== null && p.total >= 3 && p.rate < 35) { title = "목표 설정할 때만 국가대표"; comment = "목표를 정한 사람과 실행한 사람 사이에 협의가 필요해 보입니다. 다음 목표는 설정창의 자신감보다 기록창의 현실을 참고하세요."; evidenceIds.push(`${p.id}-completion`); }
    else if (f.range === "weekly" && p.sundayPercent >= 60) { title = "일요일에 정상 운영"; comment = "일요일 기록의 존재감이 압도적입니다. 주간 목표를 일일 목표처럼 운영하고 있습니다. 해낸 건 인정합니다. 과정에는 할 말이 좀 있습니다."; evidenceIds.push(`${p.id}-timing`); }
    else if (!f.window.partial && p.latePercent >= 60) { title = "마감이 키운 인재"; comment = "기간 막판에 기록이 몰렸습니다. 꾸준함도 좋지만 마감의 힘을 더 신뢰하는 운영 방식입니다. 다음에는 앞부분에도 출연해 주세요."; evidenceIds.push(`${p.id}-timing`); }
    else if (p.total >= 3 && p.rate === 100) { title = "이 모임의 변명 차단기"; comment = "끝난 회차를 전부 채웠습니다. 결산을 맡겼더니 반박할 틈을 주지 않습니다. 다음에도 이 정도면 그냥 기준이 되겠습니다."; evidenceIds.push(`${p.id}-completion`); }
    else if (p.streak >= 5) { title = "출석으로 압박하는 사람"; comment = "연속 기록이 꽤 길게 이어졌습니다. 한 번 크게 하는 것보다 자주 등장하는 쪽을 택했습니다. 결산할 때 이런 사람이 제일 무섭습니다."; }
    else if (p.previousComparable && p.previousRecords >= 3 && p.records > p.previousRecords * 1.5) { title = "지난번의 나를 추월 중"; comment = "이전 기간보다 기록이 확 늘었습니다. 과거의 나에게는 조금 미안하지만, 지금은 추월 차선입니다."; evidenceIds.push(`${p.id}-previous`); }
    return { memberId: p.id, title, comment, evidenceIds };
  });
  const headline = !f.recordCount ? "결산하려고 모였는데 증거가 없습니다."
    : f.rate !== null && f.total >= 3 && f.rate < 40 ? "목표는 웅장했고, 기록은 협상이 필요했습니다."
    : f.activeMembers < f.people.length ? "기록을 남긴 사람과 결산에 이름만 올린 사람들."
    : f.rate !== null && f.rate >= 85 ? "놀리려고 열었는데 생각보다 다들 했습니다."
    : "각자 방식은 달라도, 기록 앞에서는 숨길 수 없습니다.";
  const yearly = f.range === "yearly" && f.bestMonth;
  return {
    headline,
    summary: `${noun}의 목표 기록을 펼쳐봤습니다. ${f.window.partial ? "아직 진행 중인 기간이라 현재까지의 중간 결산입니다. " : ""}${!f.recordCount ? "빈칸을 상상으로 채우지는 않겠습니다. 다음 결산에는 출연 분량을 부탁합니다." : "칭찬도 팩폭도 아래 기록을 근거로 합니다. 각자 본인의 등장 장면을 확인해 주세요."}`,
    cards,
    pattern: { title: yearly ? "그해의 최다 출연 월" : "모임의 실제 출연진", comment: yearly ? "기록이 가장 많았던 달을 골랐습니다. 공동으로 가장 많은 달이 있으면 먼저 온 달을 표시합니다. 그때의 추진력을 다른 달에도 나눠 쓰면 결산 내용이 꽤 달라지겠습니다." : !f.people.length ? "이 기간의 결산에 등장할 현재 모임원이 없습니다. 모임이 시작된 뒤의 기간을 펼쳐 주세요." : f.activeMembers < f.people.length ? "멤버 명단과 기록 명단의 길이가 다릅니다. 다음 결산에는 전원 출연을 기대합니다." : "모두 기록을 남겼습니다. 이제 출석 확인을 넘어 각자의 목표를 얼마나 채웠는지 볼 차례입니다.", evidenceIds: [yearly ? "group-best-month" : "group-records"] },
    next: { title: "다음 결산 전에 할 일", body: f.range === "weekly" ? "다음 주에는 수요일까지 각자 기록 하나 남겨보세요. 일요일에 결산 담당자를 놀라게 하는 방식은 잠시 쉬어가겠습니다." : f.range === "monthly" ? "다음 달 첫 주에 각자 목표량을 점검하고 기록을 시작해 보세요. 목표를 크게 적는 것보다 끝까지 채울 수 있게 적는 편이 결산에 유리합니다." : "다음 해에는 월말마다 기록을 한 번씩 확인해 보세요. 연말의 내가 열두 달 치 해명을 몰아서 준비하지 않도록요." },
  };
}
