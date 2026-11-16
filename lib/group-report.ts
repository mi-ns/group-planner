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

// Each pattern has enough distinct voices for a full six-person group.
const reportVoices = {
  sparse: {
    titles: ["결산에 빈 서류 제출", "예고편에서 끝난 시즌", "기록란은 아직 공석", "증거부터 부탁드립니다", "기록상 장면은 아직 없음", "심사 자료 보완 요청"],
    takes: ["이 자료로 성실함까지 판정하면 결산이 아니라 소설입니다. 빈칸에 좋은 평가를 대신 써드릴 수는 없습니다.", "계획이 얼마나 거창했는지는 기록을 대신하지 못합니다. 결산 담당자에게 상상력까지 요구하지는 마세요.", "목표를 등록한 것만으로 실행 실적이 생기지는 않습니다. 지금 필요한 건 더 멋진 제목이 아니라 확인할 수 있는 기록입니다."],
    steps: ["다음 기간에는 목표 하나를 골라 수행한 만큼부터 남겨 주세요.", "다음 결산에는 본인이 한 일을 설명할 기록 한 건부터 확보해 보세요."],
  },
  gap: {
    titles: ["계획서만 먼저 완주", "목표와 기록의 장거리 연애", "설정창에서 전성기 종료", "실적보다 포부가 앞선 결산", "목표량에 낀 희망회로", "계획은 풀옵션, 기록은 체험판"],
    takes: ["목표를 적을 때의 자신감이 기록까지 배송되지는 않았습니다. 이 정도 차이면 목표량부터 현실과 다시 협의해야 합니다.", "목표 칸은 미래의 나에게 외상으로 맡긴 모양새입니다. 설정 버튼을 누른 성취감으로 완료 회차까지 계산할 수는 없습니다.", "계획의 크기를 실적으로 착각하기 딱 좋은 결산입니다. 다음에도 같은 숫자를 적으려면 이번 빈칸부터 설명해야 합니다."],
    steps: ["다음 기간에는 가장 자주 놓친 목표 하나의 목표량부터 실제 기록에 맞춰 조정해 보세요.", "새 목표를 늘리기 전에 지금 목표 하나를 끝까지 채울 수 있는 분량부터 잡으세요."],
  },
  sunday: {
    titles: ["주간 목표의 일요일 이사", "일요일에 몰린 존재감", "달력은 일곱 칸인데", "마지막 요일 특별 출연", "일요일 독점 편성", "주간 기록의 압축 파일"],
    takes: ["주간 기록인데 일요일 지분이 지나치게 큽니다. 일주일이라는 형식을 빌려 하루짜리 프로그램을 편성한 셈입니다.", "달력에 다른 요일도 있다는 사실을 기록으로 보여줄 차례입니다. 한 요일에 몰린 실적을 꾸준함으로 포장하기는 어렵습니다.", "일요일 한 칸이 기록의 짐을 너무 많이 지고 있습니다. 이 분포를 그대로 두면 중간 요일들은 배경 화면으로 남겠습니다."],
    steps: ["다음 주에는 일요일 외의 두 날짜에도 수행한 기록을 남겨 보세요.", "다음 주 목표를 정할 때 주중에 할 분량부터 따로 잡아 보세요."],
  },
  late: {
    titles: ["마지막 구간에 몰린 분량", "결산 직전 존재감 폭발", "기간 앞부분은 공백 담당", "끝부분만 진하게 칠하기", "막판에 열린 기록 창고", "기록 분포의 꼬리 무게"],
    takes: ["기록 날짜가 끝부분으로 크게 쏠렸습니다. 앞부분까지 고르게 했다는 설명을 붙이기에는 달력이 협조하지 않습니다.", "결과가 있어도 과정의 분포까지 자동으로 매끈해지지는 않습니다. 마지막 구간만으로 전체 기간을 대표하기에는 무리가 있습니다.", "기간 전체를 썼다기보다 끝부분을 진하게 쓴 모양새입니다. 다음 결산에서도 같은 분포라면 꾸준함이라는 제목은 붙이기 어렵겠습니다."],
    steps: ["다음 기간에는 전반부에 수행할 분량을 먼저 정해 보세요.", "다음에는 기간 중간에 기록을 한 번 확인해 뒤쪽에만 몰리지 않게 조정해 보세요."],
  },
  perfect: {
    titles: ["반박 자료가 없는 결산", "변명이 끼어들 자리 없음", "완료 칸까지 다 채운 사람", "설정한 말은 지킨 편", "채점자를 실직시킨 기록", "계획과 실적의 드문 합의"],
    takes: ["등록된 기준에서는 흠잡을 빈칸이 없습니다. 괜히 공격할 거리를 만들면 기록보다 해설의 수준이 낮아지겠습니다.", "이 결과에까지 무리하게 흠을 잡으면 결산 담당자가 억지 부리는 쪽입니다. 적어도 이번 목표와 기록 사이에는 미납분이 없습니다.", "목표를 적은 사람과 완료한 사람이 같은 사람이라는 증거를 냈습니다. 여기서는 변명보다 실적이 먼저 말을 끝냈습니다."],
    steps: ["다음 기간에도 같은 기준을 유지할 수 있는지 확인해 보세요. 목표량을 급하게 올릴 의무는 없습니다.", "다음에는 잘 채운 목표를 유지하면서 지금 기준이 본인에게 적절한지 점검해 보세요."],
  },
  decline: {
    titles: ["지난 결산보다 얇아진 증거", "기록 분량이 줄어든 시즌", "이전 편이 더 길었습니다", "실적 페이지 축소판", "지난 기록과의 거리 벌어짐", "기록 감소에 설명이 필요"],
    takes: ["이전 기간보다 남긴 기록이 줄었습니다. 이유를 지어낼 수는 없지만, 이번 결산의 분량이 얇아진 것까지 감출 수는 없습니다.", "지난 기록을 이번 성과처럼 재사용할 수는 없습니다. 기록 건수의 차이는 그대로 드러나며 실제 활동량까지 단정하지는 않겠습니다.", "이전 결산의 숫자가 이번 빈자리를 대신 채워주지는 않습니다. 바쁜 사정이 있었는지는 몰라도 남은 증거가 줄었다는 점은 분명합니다."],
    steps: ["다음 기간에는 유지할 목표 하나를 정하고 수행 기록이 빠지지 않게 남겨 보세요.", "다음 목표를 정하기 전에 이전과 이번의 기록 차이부터 확인해 보세요."],
  },
  growth: {
    titles: ["지난번의 나에게 추월 통보", "기록 분량 증편 성공", "전편보다 증거가 많아짐", "이번에는 숫자로 대답", "과거 기록을 넘어선 장면", "기록란의 확장 공사"],
    takes: ["이전보다 기록 건수가 늘어난 것은 분명합니다. 다만 건수 증가를 모든 목표의 완주로 바꿔 읽으면 결산을 너무 유리하게 편집하는 겁니다.", "지난번보다 제출한 증거는 두꺼워졌습니다. 이 기세를 자랑하려면 기록 건수와 목표 완료를 구분해서 보여줘야 합니다.", "예전 기록을 넘어섰다는 점은 인정합니다. 이제 숫자가 늘었다는 감탄에서 멈추지 말고 목표까지 얼마나 채웠는지 볼 차례입니다."],
    steps: ["다음 기간에는 기록한 건수와 함께 완료한 회차도 나란히 확인해 보세요.", "다음에는 늘어난 기록 중 목표를 실제로 채운 부분을 기준으로 분량을 조정해 보세요."],
  },
  streak: {
    titles: ["출석부는 두껍게 썼습니다", "달력에 자주 등장한 사람", "연속 기록의 지분 확보", "빈 날짜를 줄이는 운영", "꾸준함은 증거로 제출", "기록란에 자리 잡은 이름"],
    takes: ["출석부는 성실하게 채웠습니다. 그런데 완료 도장까지 출석 보너스로 받으려 하면 계산이 너무 편리해집니다.", "꾸준함을 증명하는 데는 성공했습니다. 이제 그 꾸준함이 목표량까지 배달됐는지 확인할 차례이지, 출석 확인에서 시상식을 열 때는 아닙니다.", "연속 기록은 훌륭한 간판입니다. 다만 간판을 크게 달았다고 목표별 실적까지 같이 커지지는 않습니다.", "기록 횟수는 자기소개를 충분히 했습니다. 결산 자리에서도 같은 숫자만 반복하면 정작 얼마나 끝냈는지 묻는 질문을 피해 가게 됩니다.", "달력은 꽤 부지런해 보입니다. 하지만 채운 날짜 수로 목표 완료까지 퉁치면 성적표에 출석 점수만 적는 셈입니다.", "꾸준히 등장한 공은 인정합니다. 그래도 기록의 연속성이 목표량과의 차이를 지워주는 할인 쿠폰은 아닙니다."],
    steps: ["다음에는 자주 기록한 목표 하나를 골라 완료 회차까지 함께 확인하세요.", "다음 결산에는 연속 일수 옆에 완료한 회차도 같이 제출해 보세요.", "가장 오래 이어간 목표가 정해 둔 분량에도 맞는지 점검해 보세요.", "새 목표를 보태기 전에 기존 목표 하나의 완료 비율부터 확인하세요.", "다음 기간에는 기록한 날 수와 목표량을 채운 날 수를 나란히 비교해 보세요.", "지금의 기록 습관을 유지하면서 목표 하나의 분량이 현실적인지 검토하세요."],
  },
  ordinary: {
    titles: ["기록은 냈고 평가는 별개", "출연은 했으니 결산 시작", "과정과 완료 사이 점검", "목표 앞에서 숫자로 대화", "기록장을 펼칠 차례", "좋은 의도는 집계 제외"],
    takes: ["기록을 남긴 점은 확인했습니다. 그렇다고 목표를 적을 때의 기대까지 실적으로 더해드릴 수는 없으니 완료 수치도 같이 봐야 합니다.", "이번 결산에서 평가할 것은 좋은 의도가 아니라 남은 기록입니다. 숫자가 말해 주는 범위만큼은 인정하고, 그 밖의 성과는 다음 증거를 기다리겠습니다.", "참여했다는 사실과 목표를 채웠다는 평가는 따로입니다. 스스로 만족스러웠다는 설명보다 기록과 목표가 얼마나 맞물렸는지가 먼저입니다."],
    steps: ["다음 기간에는 목표 하나를 골라 정한 분량과 남긴 기록을 함께 점검해 보세요.", "다음에는 목표를 추가하기 전에 지금 기록이 목표량과 잘 맞는지부터 확인해 보세요."],
  },
} as const;

// Honest, usable fallback when AI is not configured or is temporarily unavailable.
export function ruleReport(f: ReportFacts): ReportWriting {
  const noun = f.range === "weekly" ? "선택한 주" : f.range === "monthly" ? "선택한 달" : `${f.window.start.slice(0, 4)}년`;
  const usedTitles = new Set<string>();
  const cards = f.people.map(p => {
    let kind: keyof typeof reportVoices = "ordinary";
    if (p.records < 3) kind = "sparse";
    else if (p.rate !== null && p.total >= 3 && p.rate < 35) kind = "gap";
    else if (p.total >= 3 && p.rate === 100) kind = "perfect";
    else if (f.range === "weekly" && p.sundayPercent >= 60) kind = "sunday";
    else if (!f.window.partial && p.latePercent >= 60) kind = "late";
    else if (p.previousComparable && p.previousRecords >= 3 && p.records < p.previousRecords * .6) kind = "decline";
    else if (p.previousComparable && p.previousRecords >= 3 && p.records > p.previousRecords * 1.5) kind = "growth";
    else if (p.streak >= 5) kind = "streak";
    const voice = reportVoices[kind];
    const seed = [...`${f.range}:${f.window.start}:${p.id}`].reduce((n, char) => (n * 31 + char.charCodeAt(0)) >>> 0, 0);
    const variants = voice.titles.map((_, i) => (i + seed) % voice.titles.length);
    const variant = variants.find(i => !usedTitles.has(voice.titles[i])) ?? variants[0];
    const title = voice.titles[variant]; usedTitles.add(title);
    const evidenceIds = [`${p.id}-records`, `${p.id}-completion`];
    const openings = [
      `달력에 남긴 흔적은 ${p.activeDays}일, 목표 기록은 ${p.records}건입니다. 최장 연속 기록은 ${p.streak}일입니다.`,
      `${p.records}건의 기록이 ${p.activeDays}일에 걸쳐 쌓였습니다. 그중 가장 길게 이어진 구간은 ${p.streak}일입니다.`,
      `이번 결산은 ${p.streak}일의 최장 연속 기록부터 보겠습니다. 전체로는 ${p.activeDays}일 동안 ${p.records}건을 남겼습니다.`,
      `기록이 있는 날 ${p.activeDays}일과 남긴 기록 ${p.records}건이 이번 자료입니다. 연속 기록은 최장 ${p.streak}일입니다.`,
      `${p.activeDays}일 동안 남긴 ${p.records}건이 이번 활동의 증거입니다. 기록이 끊기지 않은 최장 구간은 ${p.streak}일입니다.`,
      `숫자부터 펼치면 목표 기록 ${p.records}건, 기록한 날 ${p.activeDays}일입니다. 최장 ${p.streak}일을 이어갔습니다.`,
    ];
    const opening = openings[variant];
    let detail = p.total ? `끝난 ${p.total}회차 중 ${p.done}회차를 채워 달성률은 ${p.rate}%이며, ${p.total - p.done}회차는 목표량에 닿지 않았습니다.` : "평가할 종료 회차가 없어 달성 실패 여부는 판단하지 않습니다.";
    if (kind === "sunday" || kind === "late") { detail += kind === "sunday" ? ` 전체 기록의 ${p.sundayPercent}%가 일요일 활동 기록입니다.` : ` 전체 기록의 ${p.latePercent}%가 기간 마지막 1/4의 활동 기록입니다.`; evidenceIds.push(`${p.id}-timing`); }
    else if (kind === "decline" || kind === "growth") { detail += ` 현재 목표 기준 이전 기간 ${p.previousRecords}건과 비교한 결과입니다.`; evidenceIds.push(`${p.id}-previous`); }
    else {
      const goals = p.facts.filter(item => item.id.startsWith(`${p.id}-goal-`));
      const goal = goals.length ? goals[seed % goals.length] : undefined;
      if (goal) { detail += ` 세부 기록에는 ‘${goal.label}’가 남았습니다.`; evidenceIds.push(goal.id); }
    }
    const take = voice.takes[variant % voice.takes.length];
    const step = voice.steps[(voice.steps.length === 6 ? variant : Math.floor(variant / voice.takes.length)) % voice.steps.length];
    return { memberId: p.id, title, comment: `${opening} ${detail}\n\n${take} ${step}`, evidenceIds };
  });
  const headline = !f.recordCount ? "결산하려고 모였는데 증거가 없습니다."
    : f.rate !== null && f.total >= 3 && f.rate < 40 ? "목표는 풀옵션인데, 실적은 왜 체험판입니까."
    : f.activeMembers < f.people.length ? "멤버 명단과 기록 명단이 서로 다른 모임입니다."
    : f.rate !== null && f.rate >= 85 ? "놀리러 왔다가 실적부터 인정하고 갑니다."
    : "출석 확인은 끝났습니다. 이제 완료한 것을 봅시다.";
  const yearly = f.range === "yearly" && f.bestMonth;
  const completion = f.total ? `종료된 ${f.total}회차 중 ${f.done}회차를 채워 달성률은 ${f.rate}%입니다.` : "평가할 종료 회차가 없어 달성률 판정은 보류합니다.";
  const summary = `${noun}에는 ${f.people.length}명 중 ${f.activeMembers}명이 ${f.recordCount}건의 기록을 남겼습니다. ${completion} ${!f.recordCount ? "빈칸에 성실함도 게으름도 대신 적지는 않겠습니다. 이번에는 제출된 증거가 없다는 것까지만 결산합니다." : "목표를 등록한 기대감과 기록으로 확인되는 성과는 따로 계산합니다. 아래에서는 누가 무엇을 채웠고 어디에서 차이가 났는지 짚겠습니다."}`;
  const pattern = yearly
    ? { title: `${Number(f.bestMonth!.slice(5))}월이 가져간 기록의 지분`, comment: "가장 많은 기록이 남은 달을 골라 보니 한 해의 중심 장면이 드러납니다. 공동 최다이면 먼저 온 달을 표시했습니다. 이 달의 기록만으로 다른 달의 활동까지 평가하지는 않겠습니다. 다음에는 특정 달의 존재감뿐 아니라 기록이 이어진 달도 함께 점검해 보세요.", evidenceIds: ["group-best-month"] }
    : !f.people.length ? { title: "이 기간의 출연 명단이 비었습니다", comment: "선택한 기간에 참여한 현재 모임원이 없습니다. 지금 명단을 과거로 소급해 평가할 수는 없습니다. 모임이 시작된 뒤의 기간을 선택하면 실제 기록으로 결산하겠습니다.", evidenceIds: ["group-records"] }
    : !f.recordCount ? { title: "기록란 전체가 심사 대기", comment: "멤버는 있지만 이 기간의 공개 기록은 없습니다. 이 자료로 활동 여부를 단정하면 없는 이야기를 만드는 겁니다. 다음 결산에는 각자 수행한 내용을 남겨 주세요. 이름만 모아서는 성과표를 채울 수 없습니다.", evidenceIds: ["group-records"] }
    : f.activeMembers < f.people.length ? { title: "명단에는 있는데 기록에는 없는 자리", comment: `참여한 ${f.people.length}명 중 기록을 남긴 사람은 ${f.activeMembers}명입니다. 기록 건수만 보면 일부 멤버의 증거로 결산이 채워졌습니다. 기록이 없는 사람의 실제 활동까지 단정하지는 않겠습니다. 다만 다음에는 명단과 기록 양쪽에 모두 등장할 자료가 필요합니다.`, evidenceIds: ["group-records"] }
    : { title: f.rate !== null && f.rate < 60 ? "출석과 완료 사이에 남은 빈칸" : "전원 출연, 평가는 각자 계산", comment: `모든 멤버가 기록을 남겼고, 모임 전체에서 기록이 있던 날짜는 ${f.activeDays}일입니다. ${completion} 전원이 등장했다는 사실과 각자의 목표를 채웠다는 평가는 분리해서 봐야 합니다. 다음 결산에서는 기록한 건수만큼 완료한 회차에도 주목해 보세요.`, evidenceIds: ["group-records", "group-completion"] };
  return {
    headline, summary, cards, pattern,
    next: f.range === "weekly" ? { title: "다음 주는 중간 점검 한 번", body: "다음 주에는 수요일에 각자 목표와 현재 기록을 한 번 비교해 보세요. 남은 분량을 보고 주말 전에 할 일을 하나 정하는 겁니다. 일요일 결산을 열고서야 차이를 발견하는 일은 줄일 수 있습니다." }
      : f.range === "monthly" ? { title: "다음 달 목표에 현실 견적 넣기", body: "다음 달을 시작할 때 각자 가장 자주 놓친 목표 하나의 분량을 점검해 보세요. 이번 달의 실제 기록을 보고 유지할지 조정할지 정하는 겁니다. 설정창의 자신감만 다음 달로 복사하지는 마세요." }
      : { title: "열두 달 뒤의 나에게 몰아주지 않기", body: "다음 해에는 매달 마지막 날에 그달의 기록과 목표를 한 번 비교해 보세요. 기록이 끊긴 달이 있다면 다음 달의 분량을 조정할 근거로 쓰는 겁니다. 연말에 한꺼번에 설명하려면 자료보다 해명이 길어집니다." },
  };
}
