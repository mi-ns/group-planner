"use client";
import { plannerPath } from "@/lib/planner-path";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { BarChart3, CalendarCheck, Flame, Trophy, RotateCw, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import ProfileAvatar from "@/components/profile-avatar";
import { readApiResponse } from "@/lib/api-response";
import { addDays, analyzeGoal, analysisWindow, shiftMonth, type AnalysisRange, type AnalysisGoal, type AnalysisRecord } from "@/lib/goal-analysis";
type Person = {userId: string; name: string; avatar: string | null};
type Data = {members: Person[]; goals: (AnalysisGoal & {userId: string})[]; sharedGoals: AnalysisGoal[]; sharedParticipants: {goalId: string; userId: string; target: number | null; joinedAt: string}[]; calendarRecords: AnalysisRecord[]; today: string};
const labels = {daily: "일일", weekly: "주간", monthly: "월간", meeting: "일회성"};
const number = (value: number) => Number(value.toFixed(3)).toLocaleString("ko-KR", {maximumFractionDigits: 3});
const GroupReportPanel = dynamic(() => import("@/components/group-report-panel"), { loading: () => <p role="status">리포트 화면을 준비하고 있습니다…</p> });
export default function AnalysisPanel({groupId, viewerId, authHeaders}: {groupId: string; viewerId: string; authHeaders: () => Record<string, string>}) {
  const [reportOpen, setReportOpen] = useState(false);
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(true), [retry, setRetry] = useState(0);
  const [chosen, setChosen] = useState(viewerId), [range, setRange] = useState<AnalysisRange>("weekly");
  const [anchor, setAnchor] = useState("");
  const headers = useRef(authHeaders); headers.current = authHeaders;
  useEffect(() => {
    if (!groupId) return;
    const controller = new AbortController();
    async function load() {
      setBusy(true); setError("");
      try {
        const response = await fetch(plannerPath(`/api/board?groupId=${encodeURIComponent(groupId)}&history=all`), {headers: headers.current(), cache: "no-store", signal: controller.signal});
        const result = await readApiResponse<Data & {error?: string}>(response);
        if (!response.ok) throw new Error(result.error || "분석을 불러오지 못했습니다.");
        if (!controller.signal.aborted) setData(result);
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "분석을 불러오지 못했습니다."); }
      finally { if (!controller.signal.aborted) setBusy(false); }
    }
    void load();
    window.addEventListener("focus", load);
    return () => {controller.abort(); window.removeEventListener("focus", load);};
  }, [groupId, retry]);
  if (!data) return <div className="analysis-empty" role={error ? "alert" : "status"}>{error || "기록을 분석하고 있습니다…"}{error && <button className="subtle-button" onClick={() => setRetry(value => value + 1)}>다시 시도</button>}</div>;
  const members = data.members.filter(person => !person.name.startsWith("방문자-"));
  const personId = members.some(person => person.userId === chosen) ? chosen : members.find(person => person.userId === viewerId)?.userId ?? members[0]?.userId ?? "";
  const goals: AnalysisGoal[] = [
    ...data.sharedGoals.filter(goal => data.sharedParticipants.some(p => p.goalId === goal.id && p.userId === personId)).map(goal => {const p = data.sharedParticipants.find(p => p.goalId === goal.id && p.userId === personId)!; return {...goal, scope: "shared" as const, target: p.target ?? goal.target, joinedAt: p.joinedAt};}),
    ...data.goals.filter(goal => goal.userId === personId).map(goal => ({...goal, scope: "personal" as const})),
  ];
  const periodWindow = analysisWindow(range, anchor || data.today, data.today);
  const rangeStart = periodWindow.start;
  const dateLabel = (date: string) => `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`;
  const rangeLabel = range === "all" ? "전체 기록" : range === "monthly" ? `${periodWindow.start.slice(0, 4)}년 ${Number(periodWindow.start.slice(5, 7))}월` : `${periodWindow.start.slice(0, 4)}년 ${dateLabel(periodWindow.start)} – ${dateLabel(periodWindow.end)}`;
  function movePeriod(offset: number) { setAnchor(range === "weekly" ? addDays(periodWindow.start, offset * 7) : shiftMonth(periodWindow.start, offset)); }
  const stats = goals.map(goal => analyzeGoal(goal, data.calendarRecords, personId, data.today, rangeStart, periodWindow.through));
  const records = stats.flatMap(item => item.selectedRecords);
  const done = stats.reduce((sum, item) => sum + item.done, 0), total = stats.reduce((sum, item) => sum + item.total, 0);
  const daily = stats.filter(item => item.goal.period === "daily");
  const chartDays: {date: string; label: string; count: number; future: boolean}[] = [];
  if (range === "all") {
    const firstDate = [...goals.map(goal => (goal.eventDate || new Date(Date.parse(goal.createdAt) + 9 * 3600000).toISOString().slice(0, 10))), ...records.map(record => record.date)].filter(date => date <= data.today).sort()[0] || data.today;
    for (let date = `${firstDate.slice(0, 7)}-01`; date <= data.today; date = shiftMonth(date, 1)) chartDays.push({date, label: `${date.slice(2, 4)}.${Number(date.slice(5, 7))}`, count: records.filter(record => record.date.slice(0, 7) === date.slice(0, 7)).length, future: false});
  } else for (let date = periodWindow.start; date <= periodWindow.end; date = addDays(date, 1)) chartDays.push({date, label: range === "weekly" ? `${Number(date.slice(8))}일` : String(Number(date.slice(8))), count: records.filter(record => record.date === date).length, future: date > data.today});
  const maxCount = Math.max(1, ...chartDays.map(day => day.count));
  const chartDescription = range === "all" ? "월별 기록한 목표 수" : "날짜별 기록한 목표 수";
  return <section className="analysis-panel" aria-label="목표 기록 분석">
    <div className="analysis-report-launcher"><div><strong><BarChart3 size={16}/> 우리 모임 리포트</strong><span>주간 · 월간 · 연간, 기록을 펼치면 드러나는 이야기</span></div><button type="button" className="subtle-button" aria-expanded={reportOpen} onClick={() => setReportOpen(value => !value)}><Sparkles size={15}/>{reportOpen ? "접기" : "리포트 열기"}</button></div>
    {reportOpen && <GroupReportPanel key={groupId} groupId={groupId} today={data.today} authHeaders={authHeaders}/>}
    <div className="analysis-controls"><div className="social-author-tabs calendar-member-tabs" role="group" aria-label="분석할 사람">{members.map(person => <button key={person.userId} className={personId === person.userId ? "selected" : ""} aria-pressed={personId === person.userId} onClick={() => setChosen(person.userId)}><ProfileAvatar name={person.name} avatar={person.avatar} className="social-author-avatar"/><span>{person.name}{person.userId === viewerId ? " (나)" : ""}</span></button>)}</div><div className="analysis-range" role="group" aria-label="분석 기간">{(["weekly", "monthly", "all"] as const).map(value => <button key={value} aria-pressed={range === value} className={range === value ? "selected" : ""} onClick={() => { setRange(value); setAnchor(""); }}>{value === "all" ? "전체 기록" : value === "weekly" ? "주간 기록" : "월간 기록"}</button>)}<button aria-label="분석 새로고침" disabled={busy} onClick={() => setRetry(value => value + 1)}><RotateCw size={16}/></button></div></div>
    <div className="analysis-period-navigation">{range !== "all" && <button aria-label={range === "weekly" ? "이전 주" : "이전 달"} onClick={() => movePeriod(-1)}><ChevronLeft size={19}/></button>}<strong>{rangeLabel}</strong>{range !== "all" && <button aria-label={range === "weekly" ? "다음 주" : "다음 달"} disabled={periodWindow.end >= data.today} onClick={() => movePeriod(1)}><ChevronRight size={19}/></button>}{range !== "all" && periodWindow.end < data.today && <button className="analysis-back-today" onClick={() => setAnchor("")}>{range === "weekly" ? "이번 주" : "이번 달"}</button>}</div>
    {error && <p className="dialog-error" role="alert">{error}</p>}
    {!goals.length ? <div className="analysis-empty">분석할 목표가 없습니다. 목표를 만들고 기록을 남기면 이곳에 표시됩니다.</div> : <>
      <div className="analysis-metrics">
        <article><span><BarChart3 size={17}/>목표 달성률</span><strong>{total ? `${Math.round(done / total * 100)}%` : "—"}</strong><small>{done}/{total}회차 달성 · 선택 기간</small></article>
        <article><span><CalendarCheck size={17}/>기록한 날</span><strong>{new Set(records.map(record => record.date)).size}<em>일</em></strong><small>{records.length}개 목표 기록 · 선택 기간</small></article>
        <article><span><Flame size={17}/>현재 연속 달성</span><strong>{Math.max(0, ...daily.map(item => item.current))}<em>일</em></strong><small>일일 목표별 최댓값</small></article>
        <article><span><Trophy size={17}/>최대 연속 달성</span><strong>{Math.max(0, ...daily.map(item => item.longest))}<em>일</em></strong><small>일일 목표별 최댓값 · 전체 기간</small></article>
      </div>
      <div className="analysis-chart-card"><div className="analysis-section-head"><h2>기록 흐름</h2><span>{chartDescription}</span></div><div className="analysis-chart-scroll"><div className={`analysis-chart range-${range}`} style={{gridTemplateColumns: `repeat(${chartDays.length}, minmax(${range === "all" ? "40px" : range === "monthly" ? "7px" : "0"}, 1fr))`}} aria-label={chartDescription}>{chartDays.map((day, i) => <div className={`analysis-chart-day ${day.future ? "future" : ""}`} key={day.date} title={`${range === "all" ? day.date.slice(0, 7) : day.date}: ${day.future ? "예정된 날짜" : `${day.count}개 목표 기록`}`}><span>{day.count || ""}</span><div className="analysis-chart-track"><i style={{height: day.count ? `${day.count / maxCount * 100}%` : "3px"}} className={day.count ? "recorded" : ""}/></div><small>{range !== "monthly" || i % 5 === 0 || i === chartDays.length - 1 ? day.label : ""}</small><span className="sr-only">{day.date} {day.future ? "예정" : `${day.count}개`}</span></div>)}</div></div>{!records.length && <p className="analysis-chart-empty">이 기간에 남긴 기록이 없습니다.</p>}</div>
      <div className="analysis-periods">{(["daily", "weekly", "monthly"] as const).map(period => {const items = stats.filter(item => item.goal.period === period), n = items.reduce((sum, item) => sum + item.total, 0), d = items.reduce((sum, item) => sum + item.done, 0); return <div key={period} className={`period-${period}`}><span>{labels[period]} 달성률</span><strong>{n ? `${Math.round(d / n * 100)}%` : "—"}</strong><small>{d}/{n}회차</small></div>;})}</div>
      <div className="analysis-section-head"><h2>목표별 누적 기록</h2><span>{rangeLabel}</span></div>
      <div className="analysis-goals">{stats.map(item => <article className="analysis-goal-card" key={`${item.goal.scope}:${item.goal.id}`}><div className="analysis-goal-top"><div><span>{labels[item.goal.period]} · {item.goal.scope === "shared" ? "모임 목표" : "개인 목표"}</span><h3>{item.goal.title}</h3></div><div className="analysis-cumulative"><strong>{number(item.cumulative)}</strong><span>{item.goal.unit} 누적</span></div></div><div className="analysis-goal-rate"><span>달성 {item.done}/{item.total}회차</span><b>{item.total ? `${item.rate}%` : "—"}</b></div><div className="analysis-progress" role="progressbar" aria-label={`${item.goal.title} 달성률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.rate}><i style={{width: `${item.rate}%`}}/></div>{item.goal.period === "daily" && <div className="analysis-streak"><span>현재 연속 <b>{item.current}일</b></span><span>최대 연속 <b>{item.longest}일</b></span></div>}</article>)}</div>
      <p className="analysis-note">현재 등록된 목표와 목표량을 기준으로 계산합니다. 달성률에는 진행 중인 회차도 포함되며, 주·월 목표는 해당 회차 시작일부터 선택 기간 마지막 날까지의 기록으로 판단합니다. 이번 주·이번 달의 미래 날짜는 달성률에서 제외합니다. 연속 달성은 일일 목표별 전체 기록을 기준으로 계산하며, 오늘 아직 달성하지 않았다면 어제까지의 연속 기록을 표시합니다.</p>
    </>}
  </section>;
}

