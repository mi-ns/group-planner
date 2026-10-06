"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Star, Heart, Circle, Square, Moon, Sun, Flower2, Flame, Clover, Sparkles, Diamond, Hexagon, Palette, CircleCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import ProfileAvatar from "@/components/profile-avatar";

export type CalendarRecord = {
  scope: "shared" | "personal";
  goalId: string;
  userId: string;
  name: string;
  title: string;
  period: "daily" | "weekly" | "monthly" | "meeting";
  unit: string;
  date: string;
  amount: number;
  performedAt: string | null;
};

type Period = "daily" | "weekly" | "monthly" | "meeting";
type Person = { userId: string; name: string; avatar?: string | null; stampShapes?: Record<string, string> | null };
type Goal = { id: string; userId?: string; title: string; period: Period; eventDate?: string | null; target: number; unit: string; createdAt: string };
type Participant = { goalId: string; userId: string; target: number | null; joinedAt: string };
export type DayEntry = { scope: "shared" | "personal"; goalId: string; amount: number | null };
const periods = ["daily", "weekly", "monthly", "meeting"] as const;
type StampPeriod = typeof periods[number];
const stampChoices = [
  { id: "check", name: "참석 체크", Icon: CircleCheck }, { id: "star", name: "별", Icon: Star }, { id: "heart", name: "하트", Icon: Heart },
  { id: "circle", name: "동그라미", Icon: Circle }, { id: "square", name: "네모", Icon: Square },
  { id: "moon", name: "달", Icon: Moon }, { id: "sun", name: "해", Icon: Sun },
  { id: "flower", name: "꽃", Icon: Flower2 }, { id: "flame", name: "불꽃", Icon: Flame },
  { id: "clover", name: "클로버", Icon: Clover }, { id: "sparkles", name: "반짝임", Icon: Sparkles },
  { id: "diamond", name: "다이아몬드", Icon: Diamond }, { id: "hexagon", name: "육각형", Icon: Hexagon },
] as const;
type StampShape = typeof stampChoices[number]["id"];
const defaultStamps: Record<StampPeriod, StampShape> = { daily: "star", weekly: "heart", monthly: "moon", meeting: "check" };
function StampIcon({ shape }: { shape: StampShape }) {
  const Icon = stampChoices.find(choice => choice.id === shape)?.Icon ?? Star;
  return <Icon aria-hidden="true" strokeWidth={2.2} fill="currentColor" fillOpacity={0.2}/>;
}
const labels: Record<Period, string> = { daily: "일일", weekly: "주간", monthly: "월간", meeting: "모임" };

function moveMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7);
}
function periodStart(day: string, period: Period) {
  if (period === "daily") return day;
  if (period === "monthly") return `${day.slice(0, 7)}-01`;
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export default function CalendarPanel({ month, selectedDate, today, viewerId, members, sharedGoals, personalGoals, participants, records, onMonth, onDay, onSaveDay, onSaveStamps, onRegister, canEdit, saving }: {
  month: string;
  selectedDate: string;
  today: string;
  viewerId: string;
  members: Person[];
  sharedGoals: Goal[];
  personalGoals: Goal[];
  participants: Participant[];
  records: CalendarRecord[];
  onMonth: (month: string) => void;
  onDay: (date: string) => void;
  onSaveDay: (userId: string, date: string, entries: DayEntry[]) => Promise<boolean>;
  onSaveStamps: (userId: string, shapes: Record<StampPeriod, StampShape>) => Promise<boolean>;
  onRegister: () => void;
  canEdit: boolean;
  saving: boolean;
}) {
  const [stampDraft, setStampDraft] = useState(defaultStamps);
  const [dayOpen, setDayOpen] = useState(false);
  const [stampOpen, setStampOpen] = useState(false);
  const [stampPeriod, setStampPeriod] = useState<StampPeriod>("daily");
  const [stampError, setStampError] = useState("");
  const [chosenPerson, setChosenPerson] = useState("");
  const personId = members.some(p => p.userId === chosenPerson) ? chosenPerson : members.some(p => p.userId === viewerId) ? viewerId : members[0]?.userId ?? "";
  const person = members.find(p => p.userId === personId);
  const savedShapes = Object.fromEntries(periods.map(period => [period, stampChoices.some(choice => choice.id === person?.stampShapes?.[period]) ? person!.stampShapes![period] : defaultStamps[period]])) as Record<StampPeriod, StampShape>;
  const stampShapes = stampOpen ? stampDraft : savedShapes;
  function openStampSettings() {
    setStampDraft(savedShapes); setStampError(""); setStampOpen(true);
  }
  const [year, monthNumber] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const selectedRecords = records.filter(r => r.date === selectedDate && r.userId === personId).sort((a, b) => (a.performedAt ?? "").localeCompare(b.performedAt ?? ""));
  const format = (value: number) => Number(value.toFixed(3)).toLocaleString("ko-KR", { maximumFractionDigits: 3 });
  const assigned = [
    ...sharedGoals.filter(g => participants.some(p => p.goalId === g.id && p.userId === personId)).map(g => ({ ...g, scope: "shared" as const, target: participants.find(p => p.goalId === g.id && p.userId === personId)?.target ?? g.target, joinedAt: participants.find(p => p.goalId === g.id && p.userId === personId)?.joinedAt ?? g.createdAt })),
    ...personalGoals.filter(g => g.userId === personId).map(g => ({ ...g, scope: "personal" as const })),
  ];
  const writableGoals = assigned.filter(g => (g.scope === "shared" || personId === viewerId) && (!g.eventDate || g.eventDate === selectedDate) && (g.eventDate || (g.createdAt.slice(0, 10) <= selectedDate && (!("joinedAt" in g) || g.joinedAt.slice(0, 10) <= selectedDate))));
  const selectedGoals = assigned.filter(g => (!g.eventDate || g.eventDate === selectedDate) && (g.eventDate || (g.createdAt.slice(0, 10) <= selectedDate && (!("joinedAt" in g) || g.joinedAt.slice(0, 10) <= selectedDate))));
  function amountFor(goal: AssignedGoal, day: string) {
    const start = goal.eventDate || periodStart(day, goal.period);
    return records.filter(r => r.userId === personId && r.scope === goal.scope && r.goalId === goal.id && r.date >= start && r.date <= day && (!goal.eventDate || r.date === goal.eventDate)).reduce((sum, r) => sum + r.amount, 0);
  }
  function progress(day: string, period: Period) {
    const goals = assigned.filter(g => g.period === period && (period !== "meeting" || g.eventDate === day) && g.createdAt.slice(0, 10) <= day && (!("joinedAt" in g) || g.joinedAt.slice(0, 10) <= day));
    const done = goals.filter(g => amountFor(g, day) >= g.target).length;
    const recordedToday = goals.some(g => records.some(r => r.userId === personId && r.scope === g.scope && r.goalId === g.id && r.date === day));
    return { done, total: goals.length, status: !recordedToday ? "none" : done === goals.length ? "done" : "active" };
  }

  return <section className="calendar-panel" aria-label="사람별 기록 달력">
    <div className="calendar-head"><div><h2>기록 달력</h2><span>사람을 선택해 일·주·월 진행을 확인하세요</span></div><div className="calendar-nav"><button type="button" aria-label="이전 달" onClick={() => onMonth(moveMonth(month, -1))}><ChevronLeft size={18}/></button><strong>{year}년 {monthNumber}월</strong><button type="button" aria-label="다음 달" onClick={() => onMonth(moveMonth(month, 1))}><ChevronRight size={18}/></button><button type="button" className="calendar-today" onClick={() => { if (month !== today.slice(0, 7)) onMonth(today.slice(0, 7)); onDay(today); setDayOpen(true); }}>오늘</button></div></div>
    <div className="calendar-member-tabs social-author-tabs" role="group" aria-label="달력의 참여자 선택">{members.map(member => <button type="button" key={member.userId} aria-pressed={personId === member.userId} className={personId === member.userId ? "selected" : ""} onClick={() => setChosenPerson(member.userId)}><ProfileAvatar name={member.name} avatar={member.avatar} className="social-author-avatar"/><span>{member.name}{member.userId === viewerId ? " (나)" : ""}</span></button>)}</div>
    <div className="calendar-weekdays" aria-hidden="true">{["일", "월", "화", "수", "목", "금", "토"].map(day => <span key={day}>{day}</span>)}</div>
    <div className="calendar-grid">{Array.from({ length: cellCount }, (_, index) => {
      const day = index - firstWeekday + 1;
      if (day < 1 || day > daysInMonth) return <span className="calendar-blank" key={index}/>;
      const date = `${month}-${String(day).padStart(2, "0")}`;
      const states = periods.map(p => progress(date, p));
      const meetings = assigned.filter(g => g.period === "meeting" && g.eventDate === date);
      return <button type="button" className={`calendar-day ${date === selectedDate ? "selected" : ""} ${date === today ? "today" : ""}`} key={date} aria-label={`${person?.name ?? "참여자"} ${monthNumber}월 ${day}일, ${meetings.length ? `모임: ${meetings.map(g => g.title).join(", ")}, ` : ""}${states.map((state, i) => `${labels[periods[i]]} ${state.done}/${state.total}, ${state.status === "done" ? periods[i] === "meeting" ? "참석 완료 스탬프" : "달성 스탬프" : state.status === "active" ? "기록 스탬프" : "기록 없음"}`).join(", ")}`} aria-pressed={date === selectedDate} onClick={() => { onDay(date); setDayOpen(true); }}><span className="calendar-day-number">{day}</span>{meetings.length > 0 && <span className={`calendar-meeting ${date <= today && meetings.every(g => amountFor(g, date) >= g.target) ? "done" : ""}`} title={meetings.map(g => g.title).join(" · ")}>모임{meetings.length > 1 ? ` ${meetings.length}` : ""}</span>}{date <= today && states.some(state => state.status !== "none") && <span className="calendar-periods" aria-hidden="true">{states.map((state, i) => state.status === "none" ? null : <span className={`calendar-stamp shape-stamp ${state.status} stamp-${periods[i]}`} key={periods[i]} title={`${labels[periods[i]]} · ${periods[i] === "meeting" ? state.status === "done" ? "참석 완료" : `참석 ${state.done}/${state.total}` : state.status === "done" ? "달성" : "진행"}`}><StampIcon shape={stampShapes[periods[i]]}/></span>)}</span>}</button>;
    })}</div>
    <div className="calendar-legend stamp-legend">{periods.map(period => <span key={period}><i className={`shape-stamp done stamp-${period}`}><StampIcon shape={stampShapes[period]}/></i>{labels[period]}</span>)}<span>회색: 진행 · 색상: 달성</span><button type="button" className="stamp-settings-button" disabled={!canEdit || !person || saving} onClick={openStampSettings}><Palette size={16}/> 스탬프 설정</button></div>
    <Dialog open={dayOpen} onOpenChange={setDayOpen}><DialogContent className="form-dialog day-record-dialog"><DialogHeader><DialogTitle>{person?.name ?? "참여자"} · {Number(selectedDate.slice(5, 7))}월 {Number(selectedDate.slice(8, 10))}일 기록</DialogTitle><DialogDescription>{selectedDate > today ? "미래 날짜의 기록은 아직 입력할 수 없습니다." : "목표별로 이날 기록한 양을 입력하세요."}</DialogDescription></DialogHeader>
      {selectedGoals.length ? <DayEditor key={`${personId}:${selectedDate}`} goals={selectedGoals} writableGoals={writableGoals} selectedRecords={selectedRecords} personId={personId} selectedDate={selectedDate} today={today} canEdit={canEdit} saving={saving} onSaveDay={onSaveDay} onRegister={onRegister} progress={goal => amountFor(goal, selectedDate)}/> : <p>이 날짜에 배정된 목표가 없습니다.</p>}
    </DialogContent></Dialog>
    <Dialog open={stampOpen} onOpenChange={setStampOpen}><DialogContent className="stamp-settings-dialog"><DialogHeader><DialogTitle>{person?.name}의 달력 스탬프</DialogTitle><DialogDescription>목표 주기별로 모양을 고르세요. 진행은 회색, 달성은 목표 색상으로 표시됩니다.</DialogDescription></DialogHeader>
      <div className="stamp-period-tabs" aria-label="스탬프를 설정할 유형">{periods.map(period => <button type="button" key={period} className={`stamp-${period} ${stampPeriod === period ? "selected" : ""}`} aria-pressed={stampPeriod === period} onClick={() => setStampPeriod(period)}><span className="shape-stamp done"><StampIcon shape={stampShapes[period]}/></span>{labels[period]}</button>)}</div>
      <div className={`stamp-shape-picker stamp-${stampPeriod}`} aria-label={`${labels[stampPeriod]} 스탬프 모양`}>{stampChoices.map(choice => <button type="button" key={choice.id} aria-pressed={stampShapes[stampPeriod] === choice.id} className={stampShapes[stampPeriod] === choice.id ? "selected" : ""} disabled={saving} onClick={() => setStampDraft(current => ({ ...current, [stampPeriod]: choice.id }))}><StampIcon shape={choice.id}/><span>{choice.name}</span></button>)}</div>
      <p className="form-hint">{person?.name}의 달력에 적용되며, 다른 모임원에게도 같은 모양으로 보입니다.</p>
      {stampError && <p className="dialog-error" role="alert">{stampError}</p>}
      <button type="button" className="primary-button" disabled={saving} onClick={async () => { if (await onSaveStamps(personId, stampDraft)) setStampOpen(false); else setStampError("저장하지 못했습니다. 다시 시도해 주세요."); }}>{saving ? "저장 중…" : "저장"}</button>
    </DialogContent></Dialog>
  </section>;
}

type AssignedGoal = Goal & { scope: "shared" | "personal"; joinedAt?: string };
export function quickAmounts(unit: string) {
  if (unit === "시간") return [0.25, 0.5, 1];
  if (unit === "분") return [15, 30, 60];
  if (unit.toLowerCase() === "km") return [0.5, 1, 2];
  if (unit === "쪽") return [10, 20, 50];
  return [1, 2, 5];
}
export function DayEditor({ goals, writableGoals, selectedRecords, personId, selectedDate, today, canEdit, saving, onSaveDay, onRegister, progress }: {
  goals: AssignedGoal[]; writableGoals: AssignedGoal[]; selectedRecords: CalendarRecord[]; personId: string; selectedDate: string; today: string; canEdit: boolean; saving: boolean;
  onSaveDay: (userId: string, date: string, entries: DayEntry[]) => Promise<boolean>; onRegister: () => void; progress: (goal: AssignedGoal) => number;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(writableGoals.map(goal => {
    const record = selectedRecords.find(r => r.scope === goal.scope && r.goalId === goal.id);
    return [`${goal.scope}:${goal.id}`, record ? String(record.amount) : ""];
  })));
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const editable = canEdit && selectedDate <= today;
  function update(key: string, amount: string) { setSaved(false); setFailed(false); setDraft(current => ({ ...current, [key]: amount })); }
  return <form className="day-record-editor" noValidate onSubmit={async event => {
    event.preventDefault();
    if (saving || !editable) return;
    const entries = writableGoals.map(goal => { const value = draft[`${goal.scope}:${goal.id}`]; return { scope: goal.scope, goalId: goal.id, amount: value?.trim() ? Number(value) : null }; });
    if (await onSaveDay(personId, selectedDate, entries)) { setSaved(true); setFailed(false); }
    else { setSaved(false); setFailed(true); }
  }}>
    {goals.map(goal => {
      const key = `${goal.scope}:${goal.id}`;
      const writable = writableGoals.some(item => item.scope === goal.scope && item.id === goal.id);
      const record = selectedRecords.find(r => r.scope === goal.scope && r.goalId === goal.id);
      return <div className="day-record-row" key={key}>
        <div className="day-record-goal"><strong>{goal.title}</strong><small>{labels[goal.period]} · {formatNumber(progress(goal))} / {formatNumber(goal.target)} {goal.unit}{goal.scope === "personal" ? " · 개인" : ""}</small></div>
        {writable && editable ? <>
          <label className="day-record-amount"><span className="sr-only">{goal.title} 이날 기록량 ({goal.unit})</span>{goal.period === "meeting" ? <select disabled={saving} aria-label={`${goal.title} 참여 여부`} value={draft[key] ?? ""} onChange={event => update(key, event.target.value)}><option value="">미참여</option><option value="1">참여</option></select> : <><input disabled={saving} type="number" min="0" max="100000" step="0.1" inputMode="decimal" placeholder="—" value={draft[key] ?? ""} onChange={event => update(key, event.target.value)}/><span aria-hidden="true">{goal.unit}</span></>}</label>
          {goal.period !== "meeting" && <div className="quick-record day-record-increments" aria-label={`${goal.title} 빠른 추가`}>{quickAmounts(goal.unit).map(value => <button type="button" disabled={saving} key={value} onClick={() => update(key, String(Math.min(100000, Number(((Number(draft[key]) || 0) + value).toFixed(3)))))}>+{formatNumber(value)}{goal.unit}</button>)}</div>}
        </> : <div className="day-record-readonly">{record ? `${formatNumber(record.amount)} ${goal.unit}` : "미기록"}</div>}
      </div>;
    })}
    {writableGoals.length > 0 && selectedDate <= today && (canEdit ? <div className="day-record-actions"><small>기록량을 비우고 저장하면 해당 날짜 기록이 삭제됩니다.</small><button type="submit" className="primary-button" disabled={saving}>{saving ? "저장 중…" : "기록 저장"}</button>{saved && <span role="status">저장했습니다.</span>}{failed && <span role="alert" className="calendar-save-error">저장하지 못했습니다. 다시 시도해 주세요.</span>}</div> : <div className="day-record-actions"><button type="button" className="primary-button" onClick={onRegister}>이름과 PIN 설정 후 기록</button></div>)}
  </form>;
}
function formatNumber(value: number) { return Number(value.toFixed(3)).toLocaleString("ko-KR", { maximumFractionDigits: 3 }); }
