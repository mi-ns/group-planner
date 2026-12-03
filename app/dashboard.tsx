"use client";

import { resetDemoTabForEntry } from "@/lib/demo-tab";
import { demoClientRequest } from "@/lib/demo-client-request";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { DEMO_BOARD_HEADER, plannerPath } from "@/lib/planner-path";
import { isRecordSave, postDemoRecord } from "@/lib/post-demo-record";
import loginStyles from "./login.module.css";
import { ArrowRight, Bell, Camera, Check, Copy, LockKeyhole, Pencil, Plus, RotateCw, Sparkles, Trash2, Users, X, Megaphone, Crown } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import CalendarPanel, { DayEditor, quickAmounts, type CalendarRecord } from "@/app/calendar-panel";
import GroupOwnerPanel from "@/components/group-owner-panel";
import SiteMenu from "@/components/site-menu";
import SwipeGoal from "@/components/swipe-goal";
import IntegrationBadge from "@/components/integration-badge";
import ProgressPortrait from "@/components/progress-portrait";
import TrashPanel from "@/components/trash-panel";
import GoalIcon from "@/components/goal-icon";
import GoalIconPicker from "@/components/goal-icon-picker";
import ProfileAvatar, { characterAvatars } from "@/components/profile-avatar";
import { readApiResponse } from "@/lib/api-response";
import ActivityFeed, { type Activity, type PostGoal } from "@/components/activity-feed";

const AnalysisPanel = dynamic(() => import("@/components/analysis-panel"), {
  loading: () => <div className="analysis-empty" role="status">기록을 분석하고 있습니다…</div>,
});
const AvatarCropper = dynamic(() => import("@/components/avatar-cropper"));

type Group = { id: string; name: string; inviteCode: string; ownerId: string; deputyId: string | null };
type Member = { userId: string; name: string; avatar: string | null; stampShapes?: Record<"daily" | "weekly" | "monthly" | "meeting", string> | null };
type Goal = { id: string; userId: string; title: string; icon: string | null; memo: string; period: Period; target: number; unit: string; visibility: "group" | "private"; createdAt: string };
type Checkin = { goalId: string; date: string; amount: number; performedAt: string | null };
type SharedGoal = { id: string; creatorId: string; title: string; icon: string | null; memo: string; period: Period; eventDate: string | null; target: number; unit: string; createdAt: string };
type SharedParticipant = { goalId: string; userId: string; name: string; target: number | null; joinedAt: string };
type SharedCheckin = Checkin & { userId: string };
type Period = "daily" | "weekly" | "monthly" | "meeting";
export type Board = { linkedUserIds?: string[]; notice?: {body: string; authorId: string; updatedAt: string} | null; groups: Group[]; members: Member[]; goals: Goal[]; checkins: Checkin[]; sharedGoals: SharedGoal[]; sharedParticipants: SharedParticipant[]; sharedCheckins: SharedCheckin[]; calendarRecords: CalendarRecord[]; today: string };
const STEPS_SHOWCASE_ID = "steps-watch-8bf216a56cf521416b8dc043df70e99b";
const kstToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const kstTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
const labels: Record<Period, string> = { daily: "일일", weekly: "주간", monthly: "월간", meeting: "모임" };
const unitPresets = ["회", "km", "시간", "분", "쪽", "개"];
const formatValue = (value: number) => Number(value.toFixed(3)).toLocaleString("ko-KR", { maximumFractionDigits: 3 });
const goalIdeas: Record<Period, string[]> = {
  meeting: ["스터디 모임", "함께 러닝", "독서 모임"],
  daily: ["러닝", "독서", "집중 공부", "스트레칭"],
  weekly: ["러닝", "영어 공부", "독서", "운동"],
  monthly: ["러닝", "독서", "공부 기록", "운동"],
};
const days = ["일", "월", "화", "수", "목", "금", "토"];

function dDay(date: string, today: string) {
  const remaining = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return remaining === 0 ? "D-day" : remaining > 0 ? `D-${remaining}` : `D+${-remaining}`;
}

function startOfPeriod(day: string, period: Period) {
  if (period === "daily") return day;
  if (period === "monthly") return `${day.slice(0, 7)}-01`;
  const date = new Date(`${day}T12:00:00+09:00`);
  const shift = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - shift);
  return date.toISOString().slice(0, 10);
}
function periodLabel(day: string, period: Period) {
  const date = new Date(`${day}T12:00:00+09:00`);
  if (period === "daily") return `${date.getMonth() + 1}월 ${date.getDate()}일 ${days[date.getDay()]}요일`;
  if (period === "monthly") return `${date.getFullYear()}년 ${date.getMonth() + 1}월`;
  const monday = new Date(date); monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `${monday.getMonth() + 1}월 ${monday.getDate()}일 시작하는 주`;
}

type Screen = "goals" | "calendar" | "activity" | "analysis";
type DashboardProps = {
  user: { id: string; name: string; groupId: string } | null;
  screen?: Screen;
  demo?: boolean;
  initialBoard?: Board;
  initialDemoRecordTicket?: string;
};

function DemoEntryLink({ className = "primary-button form-submit" }: { className?: string }) {
  // A full navigation lets the entry redirect set the browser's demo cookie before rendering.
  // eslint-disable-next-line @next/next/no-html-link-for-pages
  return <a href="/demo" className={className} data-demo-start onClick={event => {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) resetDemoTabForEntry();
  }}><Sparkles size={17} aria-hidden="true" /> 데모 모임 열기</a>;
}

function ProjectFooter() {
  return (
    <footer className={loginStyles.projectFooter}>
      <p>그룹 플래너는 모임원이 공동 목표 안에서 각자의 목표량을 정하고 달성률을 공유하는 도구입니다.</p>
      <div>
        <span>기획·제작 minseo</span>
        <a href="mailto:sseo2021@naver.com">문의 sseo2021@naver.com</a>
        <a href="/privacy">개인정보 처리방침</a>
      </div>
    </footer>
  );
}

export default function Dashboard({ user, screen: initialScreen = "goals", demo = false, initialBoard, initialDemoRecordTicket }: DashboardProps) {
  const [screen, setScreen] = useState(initialScreen);
  function navigate(next: Screen) {
    if (next === screen) return;
    window.history.pushState(null, "", plannerPath(next === "goals" ? "/" : `/${next}`, demo));
    setScreen(next); window.scrollTo(0, 0);
  }
  useEffect(() => {
    const sync = () => {
      const path = window.location.pathname;
      const next = (["analysis", "calendar", "activity"] as const).find(name => path === plannerPath(`/${name}`, demo));
      setScreen(next ?? "goals");
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [demo]);
  const [completionPeriod, setCompletionPeriod] = useState<"daily" | "weekly" | "monthly" | null>(null);
  const [member, setMember] = useState(user);
  const tokenRef = useRef("");
  const demoRecordTicket = useRef(initialDemoRecordTicket);
  const [board, setBoard] = useState<Board>(initialBoard ?? { groups: [], members: [], goals: [], checkins: [], sharedGoals: [], sharedParticipants: [], sharedCheckins: [], calendarRecords: [], today: "" });
  const [groupId, setGroupId] = useState(user?.groupId ?? "");
  const [calendarMonth, setCalendarMonth] = useState(() => kstToday().slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(kstToday);
  const [eventDate, setEventDate] = useState(kstToday);
  const [period, setPeriod] = useState<Period>("daily");
  const [goalMember, setGoalMember] = useState("");
  useEffect(() => { setGoalMember(""); }, [groupId]);
  const [view, setView] = useState<"shared" | "personal">("shared");
  const [dialog, setDialog] = useState<"goal" | "record" | "connect" | "name" | "createGroup" | "profile" | "pin" | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [code, setCode] = useState("");
  const [nickname, setNickname] = useState("");
  const [pin, setPin] = useState("");
  const [currentPin,setCurrentPin] = useState("");
  const [newPin,setNewPin] = useState("");
  const [confirmPin,setConfirmPin] = useState("");
  const [pinStatus,setPinStatus] = useState("");
  const [title, setTitle] = useState("");
  const [goalIcon, setGoalIcon] = useState("auto");
  const [avatarDraft, setAvatarDraft] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  useEffect(() => { if (dialog !== "profile") setAvatarFile(null); }, [dialog]);
  const [memo, setMemo] = useState("");
  const [target, setTarget] = useState(1);
  const [unit, setUnit] = useState("회");
  const [recordGoal, setRecordGoal] = useState<{ id: string; title: string; unit: string; scope: "shared" | "personal"; target: number; progress: number | null; userId: string; personName: string; eventDate?: string | null } | null>(null);
  const [pendingRecord, setPendingRecord] = useState<{ goal: SharedGoal; userId: string; personName: string; target: number } | null>(null);
  const [quickRecordMode, setQuickRecordMode] = useState(false);
  const [recordAmount, setRecordAmount] = useState(1);
  const [recordDate, setRecordDate] = useState(kstToday);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityError, setActivityError] = useState("");
  const [activityLoading, setActivityLoading] = useState(true);
  const [nextPostCursor, setNextPostCursor] = useState<string | null>(null);
  const postPagedRef = useRef(false);
  const postAuthorRef = useRef("");
  const [postAuthor, setPostAuthor] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [visibility, setVisibility] = useState<"group" | "private">("group");
  const [scope, setScope] = useState<"shared" | "personal">("shared");
  const [assigned, setAssigned] = useState<{ userId: string; target: number }[]>([]);
  const [editingSharedId, setEditingSharedId] = useState<string | null>(null);
  const [editingPersonalId, setEditingPersonalId] = useState<string | null>(null);
  const [goalPeriodFilter, setGoalPeriodFilter] = useState<"all" | Period>("all");
  const [sortMode, setSortMode] = useState<"newest" | "title">("newest");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const hasServerBoard = useRef(Boolean(initialBoard));
  const [loading, setLoading] = useState(!initialBoard);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [accessRevoked, setAccessRevoked] = useState(false);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const group = board.groups.find(g => g.id === groupId);
  const today = board.today || kstToday();

  const authHeaders = useCallback((): Record<string, string> => {
    if (demo) return { Accept: "application/json" };
    let token = "";
    try { token = tokenRef.current || localStorage.getItem("harumate_guest_token") || ""; } catch { token = tokenRef.current; }
    return token ? { Accept: "application/json", Authorization: `Bearer ${token}` } : { Accept: "application/json" };
  }, [demo]);

  const loadActivities = useCallback(async (selected: string, reset = false) => {
    if (postPagedRef.current && !reset) return;
    if (reset) postPagedRef.current = false;
    if (!selected || !member || member.name.startsWith("방문자-")) { setActivities([]); setActivityLoading(false); return; }
    const author = postAuthorRef.current;
    try {
      const response = await fetch(plannerPath(`/api/posts${author ? `?author=${encodeURIComponent(author)}` : ""}`, demo), { headers: authHeaders(), cache: "no-store" });
      const data = await readApiResponse(response) as { activities?: Activity[]; nextCursor?: string | null; error?: string };
      if (!response.ok) throw new Error(data.error || "활동을 불러오지 못했습니다.");
      if (author !== postAuthorRef.current) return;
      setActivities(data.activities ?? []); setNextPostCursor(data.nextCursor ?? null); setActivityError("");
    } catch (cause) { if (author === postAuthorRef.current) setActivityError(cause instanceof Error ? cause.message : "활동을 불러오지 못했습니다."); }
    finally { if (author === postAuthorRef.current) setActivityLoading(false); }
  }, [member, demo, authHeaders]);
  function selectPostAuthor(author: string) {
    postAuthorRef.current = author; setPostAuthor(author);
    setActivities([]); setNextPostCursor(null); setActivityError(""); setActivityLoading(true);
    void loadActivities(groupId, true);
  }
  async function morePosts() {
    if (!nextPostCursor || activityLoading) return;
    setActivityLoading(true);
    const author = postAuthorRef.current;
    try {
      const response = await fetch(plannerPath(`/api/posts?before=${encodeURIComponent(nextPostCursor)}${author ? `&author=${encodeURIComponent(author)}` : ""}`, demo), { headers: authHeaders(), cache: "no-store" });
      const data = await readApiResponse(response) as { activities?: Activity[]; nextCursor?: string | null; error?: string };
      if (!response.ok) throw new Error(data.error || "게시물을 불러오지 못했습니다.");
      if (author !== postAuthorRef.current) return;
      postPagedRef.current = true;
      setActivities(current => [...current, ...(data.activities ?? []).filter(item => !current.some(old => old.id === item.id))]);
      setNextPostCursor(data.nextCursor ?? null);
    } catch (cause) { if (author === postAuthorRef.current) setActivityError(cause instanceof Error ? cause.message : "게시물을 불러오지 못했습니다."); }
    finally { if (author === postAuthorRef.current) setActivityLoading(false); }
  }
  // The board load below starts the first feed request. Reset only here so
  // entering a group does not fetch the same posts a second time.
  useEffect(() => { postAuthorRef.current = ""; postPagedRef.current = false; setPostAuthor(""); setActivities([]); setNextPostCursor(null); setActivityError(""); setActivityLoading(true); }, [groupId, loadActivities]);
  useEffect(() => {
    if (demo) return;
    try { setReminderEnabled(localStorage.getItem("harumate_reminder") === "on"); } catch { /* Storage may be disabled. */ }
  }, [demo]);

  useEffect(() => {
    if (user || demo) return;
    let cancelled = false;
    async function enter() {
      try {
        const headers = authHeaders();
        let response = await fetch(plannerPath("/api/member", demo), { headers, cache: "no-store" });
        let data = await readApiResponse(response) as { member?: { userId: string; name: string; groupId: string } | null; token?: string; error?: string };
        if (!response.ok) throw new Error(data.error || "연결 상태를 확인하지 못했습니다.");
        if (!data.member || data.member.name.startsWith("방문자-")) { if (!cancelled) setLoading(false); return; }
        if (data.token) { tokenRef.current = data.token; try { localStorage.setItem("harumate_guest_token", data.token); } catch { /* Keep this visit active. */ } }
        if (!cancelled) { setMember({ id: data.member.userId, name: data.member.name, groupId: data.member.groupId }); setGroupId(data.member.groupId); }
      } catch (cause) { if (!cancelled) { setError(cause instanceof Error ? cause.message : "모임에 들어가지 못했습니다."); setLoading(false); } }
    }
    void enter();
    return () => { cancelled = true; };
  }, [user, demo, authHeaders]);

  const load = useCallback(async (selected: string, quiet = false, refreshActivities = true) => {
    if (!member) return;
    if (!quiet) { setLoading(true); setError(""); }
    try {
      const response = await fetch(plannerPath(`/api/board?groupId=${encodeURIComponent(selected)}&month=${encodeURIComponent(calendarMonth)}`, demo), { headers: authHeaders(), cache: "no-store" });
      const data = await readApiResponse(response) as Board & { error?: string; groupId?: string };
      if (response.status === 401) {setAccessRevoked(true);setOwnerOpen(false);setDialog(null);setBoard({groups:[],members:[],goals:[],checkins:[],sharedGoals:[],sharedParticipants:[],sharedCheckins:[],calendarRecords:[],today:""});setActivities([]);setError(demo ? "데모 모임에 연결하지 못했습니다. 다시 시도해 주세요." : "모임 연결이 해제되었습니다. 다시 참여하려면 모임 코드와 닉네임·PIN을 입력해 주세요.");return;}
      if (!response.ok) throw new Error(data.error);
      setAccessRevoked(false);setBoard(data);
      if (refreshActivities) void loadActivities(selected || data.groups[0]?.id || "");
      if (!selected && data.groups.length) setGroupId(data.groups[0].id);
    } catch (cause) { if (!quiet) setError(cause instanceof Error ? cause.message : "불러오지 못했습니다."); }
    finally { if (!quiet) setLoading(false); }
  }, [member, calendarMonth, loadActivities, demo, authHeaders]);
  useEffect(() => {
    const quiet = hasServerBoard.current;
    hasServerBoard.current = false;
    void Promise.resolve().then(() => load(groupId, quiet));
  }, [load, groupId]);
  useEffect(() => {
    if (!member || !groupId) return;
    let refreshing = false;
    let lastRefresh = 0;
    // Switching back to a tab can emit focus and visibilitychange together.
    // Keep the existing 15-second cadence while coalescing those background events.
    const refresh = () => {
      if (document.visibilityState !== "visible" || refreshing || Date.now() - lastRefresh < 1000) return;
      refreshing = true;
      lastRefresh = Date.now();
      void load(groupId, true).finally(() => { refreshing = false; });
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [member, groupId, load]);

  function postBoard(payload: Record<string, unknown>) {
    const headers: Record<string, string> = { ...authHeaders(), "Content-Type": "application/json" };
    if (demo) headers[DEMO_BOARD_HEADER] = "1";
    if (demo && isRecordSave(payload.action)) return postDemoRecord(payload, headers, member?.id, demoRecordTicket);
    return demoClientRequest(plannerPath("/api/board", demo), {
      method: "POST",
      mode: "same-origin",
      headers,
      body: JSON.stringify(payload),
    });
  }

  async function act(payload: Record<string, unknown>) {
    if (saving) return false;
    setSaving(true); setError("");
    try {
      const response = await postBoard(payload);
      const data = await readApiResponse(response) as Board & { error?: string; groupId?: string };
      if (!response.ok) throw new Error(data.error);
      if (data.groupId && data.groupId !== groupId) { setGroupId(data.groupId); }
      else await load(groupId);
      setDialog(null);
      if (["deleteSharedGoal", "deleteGoal"].includes(String(payload.action))) setNotice("휴지통으로 이동했습니다.");
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "저장하지 못했습니다."); return false; }
    finally { setSaving(false); }
  }

  async function logout() {
    if (demo || saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(plannerPath("/api/member", demo), {method:"POST",headers:{...authHeaders(),"Content-Type":"application/json"},body:JSON.stringify({action:"logout"})});
      const data = await readApiResponse<{error?:string}>(response);
      if (!response.ok) throw Error(data.error || "로그아웃하지 못했습니다.");
      tokenRef.current = "";
      try { localStorage.removeItem("harumate_guest_token"); } catch { /* Cookie session is cleared by the server. */ }
      window.location.replace("/");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "로그아웃하지 못했습니다."); setSaving(false); }
  }
  async function changePin() {
    if (demo || saving) return;
    setError(""); setPinStatus("");
    if (newPin !== confirmPin) { setError("새 PIN과 확인 값이 일치하지 않습니다."); return; }
    setSaving(true);
    try {
      const response = await fetch(plannerPath("/api/member", demo), {method:"POST",headers:{...authHeaders(),"Content-Type":"application/json"},body:JSON.stringify({action:"changePin",currentPin,newPin})});
      const data = await readApiResponse<{token?: string; error?: string}>(response);
      if (!response.ok || !data.token) throw Error(data.error || "PIN을 변경하지 못했습니다.");
      tokenRef.current = data.token;
      try { localStorage.setItem("harumate_guest_token",data.token); } catch { /* Keep this session active. */ }
      setCurrentPin(""); setNewPin(""); setConfirmPin(""); setPinStatus("PIN을 변경했습니다. 다른 기기의 접속은 해제되었습니다.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "PIN을 변경하지 못했습니다."); }
    finally { setSaving(false); }
  }
  async function connectExisting() {
    if (demo || saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(plannerPath("/api/member", demo), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ action: "join", code, nickname, pin }) });
      const data = await readApiResponse(response) as { member?: { groupId: string; userId: string; name: string }; token?: string; error?: string };
      if (!response.ok || !data.member || !data.token) throw new Error(data.error || "기존 기록에 연결하지 못했습니다.");
      tokenRef.current = data.token;
      try { localStorage.setItem("harumate_guest_token", data.token); } catch { /* Keep this visit active. */ }
      setBoard({ groups: [], members: [], goals: [], checkins: [], sharedGoals: [], sharedParticipants: [], sharedCheckins: [], calendarRecords: [], today: "" });
      setMember({ id: data.member.userId, name: data.member.name, groupId: data.member.groupId });
      setGroupId(data.member.groupId);
      setPin("");
      if (pendingRecord && data.member.groupId === groupId) { openRecord(pendingRecord.goal, "shared", pendingRecord.target, pendingRecord.userId, pendingRecord.personName); setPendingRecord(null); }
      else { setPendingRecord(null); setDialog(null); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "기존 기록에 연결하지 못했습니다."); }
    finally { setSaving(false); }
  }
  async function createGroup() {
    if (demo || saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(plannerPath("/api/member", demo), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", groupName: newGroupName, nickname, pin }) });
      const data = await readApiResponse(response) as { member?: { groupId: string; userId: string; name: string }; token?: string; error?: string };
      if (!response.ok || !data.member || !data.token) throw new Error(data.error || "모임을 만들지 못했습니다.");
      tokenRef.current = data.token;
      try { localStorage.setItem("harumate_guest_token", data.token); } catch { /* Keep this visit active. */ }
      setBoard({ groups: [], members: [], goals: [], checkins: [], sharedGoals: [], sharedParticipants: [], sharedCheckins: [], calendarRecords: [], today: "" });
      setMember({ id: data.member.userId, name: data.member.name, groupId: data.member.groupId });
      setGroupId(data.member.groupId);
      setPin(""); setDialog(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "모임을 만들지 못했습니다."); }
    finally { setSaving(false); }
  }
  async function setGuestName() {
    if (demo || saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(plannerPath("/api/member", demo), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ action: "renameGuest", nickname: displayName, pin }) });
      const data = await readApiResponse(response) as { member?: { name: string }; error?: string };
      if (!response.ok || !data.member) throw new Error(data.error || "이름을 저장하지 못했습니다.");
      setMember(current => current ? { ...current, name: data.member!.name } : current);
      setPin("");
      if (pendingRecord) { openRecord(pendingRecord.goal, "shared", pendingRecord.target, pendingRecord.userId, pendingRecord.personName); setPendingRecord(null); }
      else setDialog(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "이름을 저장하지 못했습니다."); }
    finally { setSaving(false); }
  }
  function openSharedGoal(goal?: SharedGoal) {
    setScope("shared"); setEditingSharedId(goal?.id ?? null); setEditingPersonalId(null); setGoalIcon(goal?.icon ?? "auto");
    setPeriod(goal?.period ?? "daily"); setEventDate(goal?.eventDate ?? today);
    setTitle(goal?.title ?? ""); setMemo(goal?.memo ?? ""); setTarget(goal?.target ?? 1); setUnit(goal?.unit ?? "회");
    setAssigned(goal ? board.sharedParticipants.filter(p => p.goalId === goal.id).map(p => ({ userId: p.userId, target: p.target ?? goal.target })) : member && !member.name.startsWith("방문자-") ? [{ userId: member.id, target: 1 }] : []);
    setDialog("goal"); setError("");
  }
  function openPersonalGoal(goal: Goal) {
    setScope("personal"); setEditingSharedId(null); setEditingPersonalId(goal.id);
    setTitle(goal.title); setGoalIcon(goal.icon ?? "auto"); setMemo(goal.memo); setPeriod(goal.period); setTarget(goal.target); setUnit(goal.unit); setVisibility(goal.visibility);
    setDialog("goal"); setError("");
  }
  async function saveAvatar() {
    if (demo || saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(plannerPath("/api/member", demo), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ action: "updateAvatar", avatar: avatarDraft }) });
      const data = await readApiResponse(response) as { error?: string };
      if (!response.ok) throw new Error(data.error || "프로필을 저장하지 못했습니다.");
      await load(groupId);
      setDialog(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "프로필을 저장하지 못했습니다."); }
    finally { setSaving(false); }
  }
  function openRecord(goal: Goal | SharedGoal, recordScope: "shared" | "personal", targetAmount = goal.target, targetUserId = member?.id ?? "", personName = member?.name ?? "나", requestedDay = selectedDate) {
    setQuickRecordMode(false);
    const day = "eventDate" in goal && goal.eventDate ? goal.eventDate : requestedDay;
    const existing = board.calendarRecords.find(c => c.scope === recordScope && c.goalId === goal.id && c.userId === targetUserId && c.date === day)
      ?? (recordScope === "shared"
        ? board.sharedCheckins.find(c => c.goalId === goal.id && c.userId === targetUserId && c.date === day)
        : board.checkins.find(c => c.goalId === goal.id && c.date === day));
    setRecordGoal({ id: goal.id, title: goal.title, unit: goal.unit, scope: recordScope, target: targetAmount, progress: day === today ? recordScope === "shared" ? sharedCount(goal as SharedGoal, targetUserId) : count(goal as Goal) : null, userId: targetUserId, personName, eventDate: "eventDate" in goal ? goal.eventDate : null });
    setRecordAmount(existing?.amount ?? ("eventDate" in goal && goal.eventDate ? 1 : 0));
    setRecordDate(day);
    setError(""); setDialog("record");
  }
  async function saveRecord() {
    if (!recordGoal || saving) return;
    const goal = recordGoal, savedDate = recordDate;
    if (!Number.isFinite(recordAmount) || recordAmount <= 0 || recordAmount > 100000 || Math.abs(recordAmount * 1000 - Math.round(recordAmount * 1000)) > 1e-7) { setError("기록한 양은 0보다 큰 숫자로 소수 셋째 자리까지 입력해 주세요."); return; }
    setSaving(true); setError("");
    try {
      const response = await postBoard({ action: goal.scope === "shared" ? "setSharedRecord" : "setPersonalRecord", groupId, goalId: goal.id, userId: goal.userId, date: savedDate, amount: recordAmount });
      const data = await readApiResponse(response) as { error?: string };
      if (!response.ok) throw new Error(data.error || "기록을 저장하지 못했습니다.");
      setSelectedDate(savedDate); setCalendarMonth(savedDate.slice(0, 7)); setDialog(null);
      await load(groupId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "기록을 저장하지 못했습니다."); }
    finally { setSaving(false); }
  }
  function openParticipantRecord(goal: SharedGoal, participant: SharedParticipant) {
    const targetAmount = participant.target ?? goal.target;
    if (member?.name.startsWith("방문자-")) {
      setPendingRecord({ goal, userId: participant.userId, personName: participant.name, target: targetAmount });
      setDisplayName(""); setPin(""); setError(""); setDialog("name");
      return;
    }
    openRecord(goal, "shared", targetAmount, participant.userId, participant.name);
  }
  useEffect(() => {
    if (!member || !groupId) return;
    type ModelContext = { registerTool: (tool: Record<string, unknown>, options: { signal: AbortSignal }) => void | Promise<void> };
    const context = (document as Document & { modelContext?: ModelContext }).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = (tool: Record<string, unknown>) => {
      try { void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(() => {}); } catch { /* Browser may not support registration. */ }
    };
    register({
      name: "create_goal", title: "목표 등록", description: "현재 모임에 내 일일·주간·월간 목표를 등록합니다.",
      inputSchema: { type: "object", properties: { title: { type: "string" }, period: { type: "string", enum: ["daily", "weekly", "monthly"] }, target: { type: "number", exclusiveMinimum: 0, maximum: 100000 }, unit: { type: "string", maxLength: 12 }, visibility: { type: "string", enum: ["group", "private"] } }, required: ["title", "period", "target", "visibility"], additionalProperties: false },
      annotations: { readOnlyHint: false },
      execute: async (input: unknown) => { const x = input as { title: string; period: Period; target: number; unit?: string; visibility: "group" | "private" }; if (!x.title?.trim() || x.title.length > 80 || !["daily", "weekly", "monthly"].includes(x.period) || !Number.isFinite(x.target) || x.target <= 0 || x.target > 100000 || !["group", "private"].includes(x.visibility)) throw new Error("목표를 확인해 주세요."); const ok = await act({ action: "addGoal", groupId, ...x, unit: x.unit || "회" }); if (!ok) throw new Error("목표를 저장하지 못했습니다."); return { created: true, title: x.title }; },
    });
    register({
      name: "record_goal_today", title: "오늘 목표량 기록", description: "현재 모임의 내 개인 목표에 오늘 수행한 양을 저장합니다.",
      inputSchema: { type: "object", properties: { goalId: { type: "string" }, amount: { type: "number", exclusiveMinimum: 0, maximum: 100000 } }, required: ["goalId", "amount"], additionalProperties: false },
      annotations: { readOnlyHint: false },
      execute: async (input: unknown) => { const { goalId, amount } = input as { goalId?: string; amount?: number }; if (!goalId || !board.goals.some(g => g.id === goalId && g.userId === member.id) || !Number.isFinite(amount) || (amount ?? 0) <= 0) throw new Error("본인의 목표와 기록량을 확인해 주세요."); const ok = await act({ action: "setPersonalRecord", groupId, goalId, amount }); if (!ok) throw new Error("기록을 변경하지 못했습니다."); return { updated: true, goalId }; },
    });
    return () => lifecycle.abort();
  // Re-register with the current group and goals.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member, groupId, board.goals]);
  const visibleGoals = useMemo(() => board.goals, [board.goals]);
  const periodSharedGoals = board.sharedGoals.filter(goal => (goalPeriodFilter === "all" || goal.period === goalPeriodFilter) && (goal.period !== "meeting" || !goal.eventDate || goal.eventDate >= today));
  const visibleSharedGoals = periodSharedGoals.filter(goal => !goalMember || board.sharedParticipants.some(person => person.goalId === goal.id && person.userId === goalMember)).sort((a, b) => a.id === STEPS_SHOWCASE_ID ? -1 : b.id === STEPS_SHOWCASE_ID ? 1 : sortMode === "title" ? a.title.localeCompare(b.title, "ko") : ({ daily: 0, weekly: 1, monthly: 2, meeting: 3 }[a.period] - { daily: 0, weekly: 1, monthly: 2, meeting: 3 }[b.period]));
  function sharedCount(goal: SharedGoal, userId: string) {
    if (goal.period === "meeting") return board.sharedCheckins.filter(c => c.goalId === goal.id && c.userId === userId && c.date === goal.eventDate).reduce((sum, c) => sum + c.amount, 0);
    const start = startOfPeriod(today, goal.period);
    return Number(board.sharedCheckins.filter(c => c.goalId === goal.id && c.userId === userId && c.date >= start && c.date <= today).reduce((sum, c) => sum + c.amount, 0).toFixed(3));
  }
  function count(goal: Goal) {
    const start = startOfPeriod(today, goal.period);
    return Number(board.checkins.filter(c => c.goalId === goal.id && c.date >= start && c.date <= today).reduce((sum, c) => sum + c.amount, 0).toFixed(3));
  }
  const myGoals = visibleGoals.filter(g => g.userId === member?.id);
  const filteredMyGoals = myGoals.filter(goal => goalPeriodFilter === "all" || goal.period === goalPeriodFilter).sort((a, b) => sortMode === "title" ? a.title.localeCompare(b.title, "ko") : ({ daily: 0, weekly: 1, monthly: 2, meeting: 3 }[a.period] - { daily: 0, weekly: 1, monthly: 2, meeting: 3 }[b.period]));
  const goalListFilters = <div className="goal-list-filters"><label className="study-sort"><span className="goal-filter-label">종류</span><NativeSelect value={goalPeriodFilter} onChange={e => setGoalPeriodFilter(e.target.value as "all" | Period)}><NativeSelectOption value="all">전체</NativeSelectOption><NativeSelectOption value="daily">일일</NativeSelectOption><NativeSelectOption value="weekly">주간</NativeSelectOption><NativeSelectOption value="monthly">월간</NativeSelectOption><NativeSelectOption value="meeting">모임</NativeSelectOption></NativeSelect></label><label className="study-sort"><span className="goal-filter-label">정렬</span><NativeSelect value={sortMode} onChange={e => setSortMode(e.target.value as "newest" | "title")}><NativeSelectOption value="newest">주기순</NativeSelectOption><NativeSelectOption value="title">이름순</NativeSelectOption></NativeSelect></label></div>;
  const completionSummary = (["daily", "weekly", "monthly"] as const).map(period => {
    const personal = myGoals.filter(goal => goal.period === period);
    const shared = board.sharedGoals.filter(goal => goal.period === period).flatMap(goal => {
      const participant = board.sharedParticipants.find(person => person.goalId === goal.id && person.userId === member?.id);
      return participant ? [{ goal, target: participant.target ?? goal.target }] : [];
    });
    const entries = [
      ...personal.map(goal => ({ id: `personal:${goal.id}`, title: goal.title, scope: "개인 목표", amount: count(goal), target: goal.target, unit: goal.unit })),
      ...shared.map(({ goal, target }) => ({ id: `shared:${goal.id}`, title: goal.title, scope: "모임 목표", amount: sharedCount(goal, member!.id), target, unit: goal.unit })),
    ].map(entry => ({ ...entry, complete: entry.amount >= entry.target }));
    return { period, entries, total: entries.length, done: entries.filter(entry => entry.complete).length };
  });
  const selectedCompletion = completionSummary.find(summary => summary.period === completionPeriod);
  const activeMembers = board.members.filter(m => !m.name.startsWith("방문자-") || board.sharedParticipants.some(p => p.userId === m.userId));
  const currentGroupName = group?.name ?? "모임 선택";
  const postGoals: PostGoal[] = [
    ...board.sharedGoals.filter(g => board.sharedParticipants.some(p => p.goalId === g.id && p.userId === member?.id)).map(g => ({ id: g.id, scope: "shared" as const, title: g.title, unit: g.unit, period: g.period, eventDate: g.eventDate, earliest: [g.createdAt.slice(0, 10), board.sharedParticipants.find(p => p.goalId === g.id && p.userId === member?.id)!.joinedAt.slice(0, 10)].sort().at(-1)! })),
    ...myGoals.filter(g => g.visibility === "group").map(g => ({ id: g.id, scope: "personal" as const, title: g.title, unit: g.unit, period: g.period, earliest: g.createdAt.slice(0, 10) })),
  ];
  const quickRecordGoals = [
    ...board.sharedGoals.filter(goal => (!goal.eventDate || goal.eventDate === today) && board.sharedParticipants.some(p => p.goalId === goal.id && p.userId === member?.id)).map(goal => ({ key: `shared:${goal.id}`, scope: "shared" as const, goal, target: board.sharedParticipants.find(p => p.goalId === goal.id && p.userId === member?.id)?.target ?? goal.target })),
    ...myGoals.map(goal => ({ key: `personal:${goal.id}`, scope: "personal" as const, goal, target: goal.target })),
  ];
  const todayRecordGoals = quickRecordGoals.map(entry => ({ ...entry.goal, scope: entry.scope, target: entry.target }));
  function openQuickRecord() {
    if (!member) return;
    if (member.name.startsWith("방문자-")) { setPendingRecord(null); setDisplayName(""); setPin(""); setError(""); setDialog("name"); return; }
    setRecordGoal(null); setQuickRecordMode(true); setError(""); setDialog("record");
  }
  const postRecords = [...board.calendarRecords, ...board.sharedCheckins.map(c => ({ ...c, scope: "shared" })), ...board.checkins.map(c => ({ ...c, scope: "personal", userId: member?.id ?? "" }))];

  if (!member || member.name.startsWith("방문자-")) return <div className="login-shell"><header className="login-header"><a className="brand" href="/"><span className="brand-symbol"><Check size={19} strokeWidth={3}/></span><span>그룹 플래너</span></a><small className={loginStyles.credit}>기획·제작 minseo</small></header><main className="login-page"><section className="login-intro" aria-label="그룹 플래너 소개">
      <div>
        <h2>함께 계획하고,<br/>각자의 활동을 기록해요</h2>
        <p className={loginStyles.introDescription}>스터디나 운동 모임에서 각자 목표량을 정하고, 서로의 달성률을 한눈에 확인해요.</p>
      </div>
      <img className="login-illustration" src="/login-illustration.webp" alt="동물 친구들의 목표 진행도와 별·하트 스탬프가 있는 달력" width={1280} height={1280} fetchPriority="high"/></section><section className="login-card"><h1>{dialog === "createGroup" ? "새 모임 만들기" : "모임에 로그인"}</h1><p className="login-description">{dialog === "createGroup" ? "새 모임을 만들고 친구들과 목표를 공유하세요." : "모임 코드·닉네임·PIN으로 시작하세요."}</p>
      <div className="demo-connect-card">
        <strong>그룹 플래너 미리 체험하기</strong>
        <p>로그인 없이 데모 모임에서 활동을 기록하고, 사람마다 다른 목표량과 달성률을 확인해 보세요.</p>
        <DemoEntryLink />
        <p>데모를 열 때마다 원본 시연 모임에서 새로 시작해요. 체험 중에는 같은 탭에서 새로고침해도 내 기록이 남아요.</p>
      </div>
    <form onSubmit={e => { e.preventDefault(); void (dialog === "createGroup" ? createGroup() : connectExisting()); }}>
      {dialog === "createGroup" ? <label>모임 이름<input autoFocus required maxLength={40} value={newGroupName} onChange={e => setNewGroupName(e.target.value)} placeholder="예: 우리의 루틴"/></label> : <label>모임 코드<input autoFocus required maxLength={10} value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="8~10자리 영문·숫자 코드" autoComplete="off"/></label>}
      <label>닉네임<input required maxLength={20} value={nickname} onChange={e => setNickname(e.target.value)} autoComplete="username" placeholder="닉네임을 입력하세요"/><small className="privacy-hint">모임 내 사용자 식별과 기록 공유에 사용됩니다.</small></label><div className="login-pin-row"><label>개인 PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="current-password" value={pin} onChange={e => setPin(e.target.value)} placeholder="숫자 4~12자리"/><small className="privacy-hint">본인 인증에 사용되며 해시 형태로 저장됩니다.</small></label></div>
      <p className="privacy-hint"><a href="/privacy">개인정보 처리방침</a></p>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <button className="primary-button form-submit" disabled={saving}>{saving ? "연결 중…" : dialog === "createGroup" ? "모임 만들기" : "로그인"}</button>
    </form><details className="pin-recovery-help"><summary>PIN을 잊으셨나요?</summary><p>방장에게 PIN 재설정을 요청해 주세요. 방장은 ‘방장 관리 → 모임원 관리 → 관리 → PIN 재설정’에서 새 PIN을 설정할 수 있습니다. 받은 PIN으로 로그인한 뒤 내 프로필에서 변경하세요.</p><p>방장 본인의 PIN은 현재 PIN을 알아야 변경할 수 있습니다. 분실 시 자동 복구는 지원하지 않습니다.</p></details><button type="button" className="login-switch" disabled={saving} onClick={() => { setError(""); setPin(""); setDialog(dialog === "createGroup" ? null : "createGroup"); }}>{dialog === "createGroup" ? "기존 모임에 로그인" : "새 모임 만들기"}</button>
  </section></main><ProjectFooter /></div>;

  return <div className="site-shell">
    <header className="site-header">
      <div className="header-inner">
        <a className="brand" href={plannerPath("/", demo)} onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) { e.preventDefault(); navigate("goals"); } }}><span className="brand-symbol"><Check size={19} strokeWidth={3} /></span><span>그룹 플래너</span></a>
        <div className="header-right"><span className="header-caption">함께 쌓는 작은 성취</span><SiteMenu demo={demo} current={screen} onNavigate={navigate} manageLabel={group?.ownerId === member?.id ? "방장 관리" : "공지 관리"} onManage={!demo && (group?.ownerId === member?.id || group?.deputyId === member?.id) && !member?.name.startsWith("방문자-") ? () => setOwnerOpen(true) : undefined}/>{demo ? <Link href="/" prefetch={false} className="subtle-button">데모 나가기</Link> : <button type="button" className="header-profile" aria-label="내 프로필 설정" title="내 프로필 설정" onClick={() => { if (!member) return; if (member.name.startsWith("방문자-")) { setDialog("name"); return; } setAvatarDraft(board.members.find(m => m.userId === member.id)?.avatar === "snoopy" ? "dog" : board.members.find(m => m.userId === member.id)?.avatar ?? null); setError(""); setDialog("profile"); }}><ProfileAvatar name={member?.name ?? "?"} avatar={board.members.find(m => m.userId === member?.id)?.avatar} className="user-pill"/></button>}</div>
      </div>
    </header>

    <main className="main-wrap board-redesign">
      {demo && <p className="privacy-hint"><strong>내 데모 복사본</strong> · {member.name}의 목표와 활동 기록을 바꿔 보세요. 이 탭을 닫고 다시 들어오면 원본에서 새로 시작해요.</p>}
      <div className="headline-row">
        <div className="page-heading"><span className="date-caption">{periodLabel(today, "daily")}</span><h1>{screen === "analysis" ? "기록 분석" : screen === "calendar" ? "사람별 기록 달력" : screen === "activity" ? "모임 활동" : "함께하는 목표"}</h1>{screen === "goals" && member && <button type="button" className="subtle-button today-record-button" disabled={loading || saving} onClick={openQuickRecord}><Plus size={16}/> 오늘 기록</button>}</div>
        {member?.name.startsWith("방문자-") && <div className="top-actions"><DemoEntryLink className="primary-button" /><button className="subtle-button" onClick={() => { setPendingRecord(null); setError(""); setDisplayName(""); setPin(""); setDialog("name"); }}><Users size={17}/> 내 이름 설정</button><button className="subtle-button" onClick={() => { setPendingRecord(null); setError(""); setDialog("connect"); }}><Users size={17}/> 기존 기록 연결</button></div>}
      </div>

      {!member || accessRevoked ? <section className="empty-card"><div className="empty-icon"><Sparkles size={29}/></div><h2>{accessRevoked ? "모임 연결이 해제되었습니다" : "모임을 여는 중입니다…"}</h2>{error && <><p className="dialog-error" role="alert">{error}</p><button className="subtle-button" onClick={() => accessRevoked && !demo ? setDialog("connect") : window.location.reload()}>{accessRevoked && !demo ? "모임 다시 연결" : "다시 시도"}</button></>}</section> : <>
        {board.notice && <details className="group-notice"><summary><Megaphone size={18}/><strong>모임 공지</strong><span>{board.notice.body.split("\n")[0]}</span></summary><div>{board.notice.body}</div></details>}
        {notice && <div className="trash-notice-banner" role="status"><span>{notice}</span><button onClick={() => setTrashOpen(true)}>휴지통 보기</button><button aria-label="안내 닫기" onClick={() => setNotice("")}><X size={16}/></button></div>}
        {error && <div className="error-banner" role="alert">{error}<button aria-label="오류 닫기" onClick={() => setError("")}><X size={16}/></button></div>}
        {loading && !board.groups.length ? <div className="empty-card">모임을 불러오는 중입니다…</div> : !board.groups.length ? <section className="empty-card first-group"><div className="empty-icon"><Sparkles size={29}/></div><h2>모임을 불러오지 못했습니다</h2><button className="subtle-button" onClick={() => void load(groupId)}>다시 시도</button></section> : <>
          <div className="board-utility"><div className="group-identity"><Users size={17}/><strong>{group?.name}</strong><span>{activeMembers.filter(m => !m.name.startsWith("방문자-")).length}명</span></div><div className="board-utility-actions"><button type="button" className="trash-open-button" aria-label="휴지통 열기" title="휴지통" onClick={() => setTrashOpen(true)}><Trash2 size={16}/></button><button className="refresh-button" aria-label="목표 새로고침" title="새로고침" onClick={() => void load(groupId, true)}><RotateCw size={18}/></button></div></div>
          {screen === "analysis" ? <AnalysisPanel groupId={groupId} viewerId={member.id} authHeaders={authHeaders}/> : screen === "calendar" ? <CalendarPanel month={calendarMonth} selectedDate={selectedDate} today={today} viewerId={member.id} members={activeMembers.filter(m => !m.name.startsWith("방문자-"))} sharedGoals={board.sharedGoals} personalGoals={board.goals} participants={board.sharedParticipants} records={board.calendarRecords} onMonth={month => { setCalendarMonth(month); setSelectedDate(month === today.slice(0, 7) ? today : `${month}-01`); }} onDay={setSelectedDate} canEdit={!member.name.startsWith("방문자-")} saving={saving} onRegister={() => { setPendingRecord(null); setError(""); setDisplayName(""); setPin(""); setDialog("name"); }} onSaveStamps={(userId, stampShapes) => act({ action: "setStampShapes", groupId, userId, stampShapes })} onSaveDay={(userId, date, entries) => act({ action: "saveDayRecords", groupId, userId, date, entries })}/> : screen === "activity" ? <ActivityFeed demo={demo} members={activeMembers.filter(person => !person.name.startsWith("방문자-"))} selectedAuthor={postAuthor} onAuthor={selectPostAuthor} activities={activities} loading={activityLoading} error={member.name.startsWith("방문자-") ? "이름을 설정하면 모임 게시물을 볼 수 있어요." : activityError} viewerId={member.id} canPost={!member.name.startsWith("방문자-")} goals={postGoals} records={postRecords} authHeaders={authHeaders} onSaved={async () => { postAuthorRef.current = ""; setPostAuthor(""); await loadActivities(groupId, true); await load(groupId, true, false); }} onChanged={(id, reaction) => setActivities(current => reaction ? current.map(item => item.id === id ? { ...item, ...reaction } : item) : current.filter(item => item.id !== id))} nextCursor={nextPostCursor} onMore={morePosts}/> : <>
          {reminderEnabled && !reminderDismissed && Number(kstTime().slice(0, 2)) >= 21 && !board.checkins.some(c => c.date === today) && !board.sharedCheckins.some(c => c.userId === member.id && c.date === today) && <div className="reminder-banner"><Bell size={17}/><span>오늘의 기록을 남겨볼까요? 목표 프로필을 눌러 바로 입력할 수 있어요.</span><button type="button" onClick={() => setReminderDismissed(true)} aria-label="오늘 알림 닫기"><X size={16}/></button></div>}
          {!member.name.startsWith("방문자-") && <div className="goal-completion-summary" aria-label="내 목표 달성 현황">{completionSummary.map(({ period, total, done }) => <button type="button" onClick={() => setCompletionPeriod(period)} aria-haspopup="dialog" key={period} className={`goal-completion-item period-${period}`} title={`${labels[period]} · 내 개인 목표와 참여 중인 모임 목표`} aria-label={`${labels[period]} 목표 ${total ? `${total}개 중 ${done}개 달성` : "없음"}`}><span className="completion-ring"><svg viewBox="0 0 48 48" aria-hidden="true"><circle className="completion-ring-track" cx="24" cy="24" r="20"/><circle className="completion-ring-fill" cx="24" cy="24" r="20" pathLength="100" strokeDasharray="100" strokeDashoffset={total ? 100 - done / total * 100 : 100}/></svg><strong>{total ? `${done}/${total}` : "—"}</strong></span><span className="completion-period">{labels[period]}{total > 0 && done === total && <Check size={13} strokeWidth={2.5} aria-hidden="true"/>}</span></button>)}</div>}
          <nav className="view-tabs" aria-label="목표 종류"><button className={view === "shared" ? "active" : ""} aria-current={view === "shared" ? "page" : undefined} onClick={() => setView("shared")}>모임 목표 <span>{periodSharedGoals.length}</span></button><button className={view === "personal" ? "active" : ""} aria-current={view === "personal" ? "page" : undefined} onClick={() => setView("personal")}>개인 목표 <span>{filteredMyGoals.length}</span></button></nav>
          {view === "shared" ? <div className="shared-workspace">
            <nav className="social-author-tabs goal-member-tabs" aria-label="모임 목표 참여자 선택"><button type="button" className={!goalMember ? "selected" : ""} aria-pressed={!goalMember} onClick={() => setGoalMember("")}><span className="social-author-avatar social-author-all"><Users size={24}/></span><span>ALL</span></button>{activeMembers.filter(person => !person.name.startsWith("방문자-")).map(person => <button type="button" key={person.userId} className={goalMember === person.userId ? "selected" : ""} aria-pressed={goalMember === person.userId} aria-label={`${person.name}의 모임 목표 보기`} onClick={() => setGoalMember(person.userId)}><ProfileAvatar name={person.name} avatar={person.avatar} className="social-author-avatar"/><span>{person.name}</span></button>)}</nav>

            <section className="shared-section" aria-label="모임 공통 목표"><div className="goal-list-toolbar"><div className="goal-heading-actions">{goalListFilters}<button className="primary-button" onClick={() => member.name.startsWith("방문자-") ? (setPendingRecord(null), setDialog("name")) : openSharedGoal()}><Plus size={18}/> 목표 만들기</button></div></div>
              <div className="shared-grid">{visibleSharedGoals.length ? visibleSharedGoals.map(g => {
                const participants = board.sharedParticipants.filter(p => p.goalId === g.id);
                const names = participants.map(p => p.name);
                const split = Math.ceil(names.length / 2);
                const showcase = g.id === STEPS_SHOWCASE_ID;
                return <SwipeGoal key={g.id} name={g.title} hideToggle disabled={member.name.startsWith("방문자-") || saving} onEdit={() => openSharedGoal(g)} onDelete={() => void act({ action: "deleteSharedGoal", groupId, goalId: g.id })}><article className="shared-card mate-raid">
                  <div className="mate-party-info">
                    <span className={`mate-goal-picture period-${g.period} ${g.eventDate ? "meeting-picture" : ""}`}>{g.eventDate ? <span className={`meeting-dday-tile dday-length-${Math.min(6, dDay(g.eventDate, today).length)}`} title={`일회성 모임 · ${g.eventDate}`} aria-label={`모임 ${dDay(g.eventDate, today)}`}>{dDay(g.eventDate, today)}</span> : <GoalIcon title={g.title} icon={g.icon}/>}<span className={`mate-period-badge ${g.eventDate ? "meeting-type-badge" : ""}`}>{labels[g.period]}</span></span>
                    <div className="mate-party-copy"><div className="mate-party-title"><button type="button" disabled={member.name.startsWith("방문자-") || saving} onClick={() => openSharedGoal(g)} title="목표 편집">{showcase ? g.title.replace(" · 단축어 연동", "") : g.title}</button></div><div className="mate-party-people" title={names.join(" · ")}>{names.length >= 4 ? <><span>{names.slice(0, split).join(" · ")}</span><span>{names.slice(split).join(" · ")}</span></> : <span>{names.join(" · ") || "참여자 없음"}</span>}</div>{g.eventDate && <span className="meeting-date">{g.eventDate.replaceAll("-", ".")}</span>}</div>
                  </div>
                  <div className={`mate-portrait-row portrait-count-${Math.min(6, participants.length)}`} aria-label="참여자 진행도">{participants.map(p => { const n = sharedCount(g, p.userId), goalTarget = p.target ?? g.target, ratio = Math.min(100, Math.round(n / goalTarget * 100)); const color = n >= goalTarget ? "#36a476" : n > 0 ? "#e4aa34" : "#aebbc4"; const own = p.userId === member.id; return <ProgressPortrait percentage={ratio} ringColor={color} key={p.userId} onClick={() => openParticipantRecord(g, p)} aria-label={`${p.name}${own ? " (나)" : ""}, ${formatValue(n)}/${formatValue(goalTarget)} ${g.unit}, ${ratio}% 진행, 오늘 기록 입력`} title={`${p.name}: ${formatValue(n)}/${formatValue(goalTarget)} ${g.unit} · 기록 입력`} ><ProfileAvatar name={p.name} avatar={board.members.find(m => m.userId === p.userId)?.avatar} className="avatar-face"/>{showcase && p.userId === g.creatorId && board.linkedUserIds?.includes(p.userId) && <IntegrationBadge/>}</ProgressPortrait>; })}</div>
                </article></SwipeGoal>;
              }) : <div className="list-empty shared-empty">{goalPeriodFilter !== "all" ? "선택한 종류의 모임 목표가 없습니다." : goalMember ? `${activeMembers.find(person => person.userId === goalMember)?.name ?? "선택한 사람"}이 참여한 모임 목표가 없습니다.` : <>아직 모임 목표가 없습니다. <button onClick={() => openSharedGoal()}>첫 목표 만들기 <ArrowRight size={15}/></button></>}</div>}</div>
            </section>
          </div> : <section className="personal-section">
            <div className="goal-list-toolbar"><div className="goal-heading-actions">{goalListFilters}<button className="primary-button" onClick={() => { setScope("personal"); setPeriod("daily"); setEditingSharedId(null); setEditingPersonalId(null); setGoalIcon("auto"); setTarget(1); setUnit("회"); setTitle(""); setMemo(""); setVisibility("group"); setDialog("goal"); }}><Plus size={18}/> 개인 목표 추가</button></div></div>
            <div className="shared-grid personal-goal-grid">{filteredMyGoals.length ? filteredMyGoals.map(g => {
              const n = count(g), ratio = Math.min(100, Math.round(n / g.target * 100));
              const color = n >= g.target ? "#36a476" : n > 0 ? "#e4aa34" : "#aebbc4";
              return <SwipeGoal key={g.id} name={g.title} hideToggle disabled={saving} onEdit={() => openPersonalGoal(g)} onDelete={() => void act({ action: "deleteGoal", groupId, goalId: g.id })}>
                <article className="shared-card mate-raid">
                  <div className="mate-party-info">
                    <span className={`mate-goal-picture period-${g.period}`}><GoalIcon title={g.title} icon={g.icon}/><span className="mate-period-badge">{labels[g.period]}</span></span>
                    <div className="mate-party-copy">
                      <div className="mate-party-title personal-goal-title"><button type="button" disabled={saving} onClick={() => openPersonalGoal(g)} title="목표 편집">{g.title}</button>{g.visibility === "private" && <span className="personal-private-icon" title="나만 보기"><LockKeyhole size={14} aria-label="나만 보기"/></span>}</div>
                      <div className="mate-party-people"><span>{member.name} · {formatValue(n)} / {formatValue(g.target)} {g.unit}</span></div>
                      
                    </div>
                  </div>
                  <div className="mate-portrait-row portrait-count-1" aria-label="내 진행도">
                    <ProgressPortrait percentage={ratio} ringColor={color} disabled={saving} onClick={() => openRecord(g, "personal", g.target, member.id, member.name, today)} aria-label={`${g.title}, ${formatValue(n)}/${formatValue(g.target)} ${g.unit}, ${ratio}% 진행, 오늘 기록 입력`} title={`${member.name}: ${formatValue(n)}/${formatValue(g.target)} ${g.unit} · 기록 입력`}>
                      <ProfileAvatar name={member.name} avatar={board.members.find(m => m.userId === member.id)?.avatar} className="avatar-face"/>{g.id.startsWith("steps-watch-") && board.linkedUserIds?.includes(member.id) && <IntegrationBadge/>}
                    </ProgressPortrait>
                  </div>
                </article>
              </SwipeGoal>;
            }) : <div className="list-empty">{goalPeriodFilter === "all" ? "등록한 개인 목표가 없습니다." : "선택한 종류의 개인 목표가 없습니다."}</div>}</div>
          </section>}
          <ActivityFeed demo={demo} activities={activities.slice(0, 3)} compact loading={activityLoading} error={member.name.startsWith("방문자-") ? "이름을 설정하면 모임 활동을 볼 수 있어요." : activityError}/>
          </>}
          <div className="board-bottom">
            <div><strong>{demo ? "데모 공유하기" : "친구와 함께하기"}</strong><span>{demo ? "친구가 이 링크를 열면 원본 시연 모임에서 새로 시작해요." : "모임 코드와 링크를 공유해 같은 목표에 참여하세요."}</span></div>
            <div className="board-bottom-actions">
              {!demo && <span className="code-label">모임 코드 {group?.inviteCode}</span>}
              <button className="subtle-button" onClick={async () => {
                try {
                  const shareUrl = demo ? new URL("/demo", window.location.origin).href : window.location.href;
                  await navigator.clipboard.writeText(shareUrl);
                  setCopied(true); window.setTimeout(() => setCopied(false), 2000);
                } catch { setError("복사하지 못했습니다."); }
              }}>{copied ? <Check size={17}/> : <Copy size={17}/>} {copied ? "복사했어요" : "링크 복사"}</button>
            </div>
          </div>
          {!demo && <div className="account-links"><button onClick={() => { setError(""); setCode(""); setNickname(""); setPin(""); setDialog("connect"); }}>다른 계정으로 연결</button><button onClick={() => { setError(""); setNewGroupName(""); setNickname(""); setPin(""); setDialog("createGroup"); }}>새 모임 만들기</button></div>}
          <p className="footer-note">일일 기록은 한국 시간 자정, 주간은 월요일, 월간은 매월 1일에 새 회차가 시작됩니다.</p>
        </>}
      </>}
      <ProjectFooter />
    </main>

    <Dialog open={completionPeriod !== null} onOpenChange={open => { if (!open) setCompletionPeriod(null); }}><DialogContent className="form-dialog completion-checklist-dialog"><DialogHeader><DialogTitle>{completionPeriod ? `${labels[completionPeriod]} 목표 체크리스트` : "목표 체크리스트"}</DialogTitle><DialogDescription>{completionPeriod ? periodLabel(today, completionPeriod) : ""} · {selectedCompletion?.done ?? 0}/{selectedCompletion?.total ?? 0}개 달성</DialogDescription></DialogHeader>
      {selectedCompletion?.total ? <div className="completion-checklist">{[false, true].map(complete => {
        const entries = selectedCompletion.entries.filter(entry => entry.complete === complete);
        return entries.length ? <section key={String(complete)} aria-label={complete ? "완료한 목표" : "아직 완료하지 않은 목표"}><h3>{complete ? "완료" : "미완료"}<span>{entries.length}</span></h3><ul>{entries.map(entry => <li key={entry.id} className={complete ? "complete" : ""}><span className="completion-check-box" aria-hidden="true">{complete && <Check size={14}/>}</span><div><strong>{entry.title}</strong><span>{entry.scope} · {formatValue(entry.amount)} / {formatValue(entry.target)} {entry.unit}</span></div></li>)}</ul></section> : null;
      })}</div> : <p className="completion-checklist-empty">이 주기에 등록된 내 목표가 없습니다.</p>}
    </DialogContent></Dialog>
    {!demo && group && <GroupOwnerPanel open={ownerOpen} viewerId={member?.id ?? ""} onOpenChange={setOwnerOpen} group={group} members={activeMembers.filter(person => !person.name.startsWith("방문자-"))} notice={board.notice?.body ?? ""} authHeaders={authHeaders} onChanged={async () => {await load(groupId, false, false);await loadActivities(groupId,true);}}/>}
    <TrashPanel open={trashOpen} onOpenChange={setTrashOpen} authHeaders={authHeaders} onChanged={async () => { await load(groupId, true, false); await loadActivities(groupId, true); }}/>
    <Dialog open={dialog !== null} onOpenChange={open => { if (!open) { setDialog(null); setPendingRecord(null); setError(""); } }}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>{dialog === "connect" ? "기존 기록 연결" : dialog === "name" ? "내 이름 설정" : dialog === "createGroup" ? "새 모임 만들기" : dialog === "pin" ? "PIN 변경" : dialog === "profile" ? "내 프로필" : dialog === "record" ? quickRecordMode ? "오늘 기록" : `${recordGoal?.personName ?? "나"}의 기록` : editingSharedId || editingPersonalId ? "목표 편집" : "목표 만들기"}</DialogTitle><DialogDescription>{dialog === "connect" ? "다른 기기에서 사용하던 모임 코드·닉네임·PIN을 입력하세요." : dialog === "name" ? "닉네임과 숫자 PIN을 등록하면 모임 목표의 기록을 입력할 수 있습니다. 최대 6명까지 참여할 수 있어요." : dialog === "createGroup" ? "모임을 만든 뒤 코드로 친구를 초대할 수 있습니다." : dialog === "pin" ? "현재 PIN을 확인한 뒤 새 PIN으로 변경합니다." : dialog === "profile" ? "내 프로필 사진은 친구들의 목표 카드에도 표시됩니다." : dialog === "record" ? quickRecordMode ? `${periodLabel(today, "daily")} · 목표별로 오늘 기록한 양을 입력하세요.` : `${recordGoal?.title ?? "목표"} · ${recordGoal?.progress == null ? `목표 ${formatValue(recordGoal?.target ?? 0)} ${recordGoal?.unit ?? ""}` : `이번 회차 ${formatValue(recordGoal.progress)} / ${formatValue(recordGoal.target)} ${recordGoal.unit}`}. 실제 수행 날짜와 양을 입력하세요.` : editingSharedId ? "목표 내용과 참여자별 목표량을 수정하세요." : `${currentGroupName}에 목표를 등록합니다.`}</DialogDescription></DialogHeader>
      {dialog === "connect" && <form onSubmit={e => { e.preventDefault(); void connectExisting(); }}><div className="demo-connect-card"><strong>데모 모임 체험하기</strong><p>로그인 없이 데모 복사본에 활동을 기록하고 달성률을 확인하세요.</p><DemoEntryLink /></div><label>모임 코드<input autoFocus required maxLength={10} value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="8~10자리 영문·숫자 코드"/></label><label>닉네임<input required maxLength={20} value={nickname} onChange={e => setNickname(e.target.value)}/></label><label>개인 PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} placeholder="숫자 4~12자리"/></label><p className="privacy-hint">닉네임은 모임 내 사용자 식별과 기록 공유에, PIN은 본인 인증에 사용됩니다. <a href="/privacy">개인정보 처리방침</a></p><button className="primary-button form-submit" disabled={saving}>기존 기록 연결</button></form>}
      {dialog === "name" && <form onSubmit={e => { e.preventDefault(); void setGuestName(); }}><label>닉네임<input autoFocus required maxLength={20} value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="친구에게 보일 이름"/></label><label>개인 PIN (숫자 4~12자리)<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="off" value={pin} onChange={e => setPin(e.target.value)}/></label><p className="privacy-hint">닉네임은 모임 내 사용자 식별과 기록 공유에, PIN은 본인 인증에 사용됩니다. <a href="/privacy">개인정보 처리방침</a></p><button className="primary-button form-submit" disabled={saving}>이름 저장</button><button type="button" className="change-target" onClick={() => { setCode(group?.inviteCode ?? ""); setNickname(""); setPin(""); setDialog("connect"); }}>이미 목록에 있는 이름으로 참여하기</button></form>}
      {dialog === "createGroup" && <form onSubmit={e => { e.preventDefault(); void createGroup(); }}><label>모임 이름<input autoFocus required maxLength={40} value={newGroupName} onChange={e => setNewGroupName(e.target.value)} placeholder="예: 우리의 루틴"/></label><label>내 닉네임<input required maxLength={20} value={nickname} onChange={e => setNickname(e.target.value)} placeholder="예: 민준"/></label><label>개인 PIN (숫자 4~12자리)<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="off" value={pin} onChange={e => setPin(e.target.value)}/></label><p className="privacy-hint">닉네임은 모임 내 사용자 식별과 기록 공유에, PIN은 본인 인증에 사용됩니다. <a href="/privacy">개인정보 처리방침</a></p><button className="primary-button form-submit" disabled={saving}>모임 만들기</button></form>}
      {!demo && dialog === "profile" && member && <form onSubmit={e => { e.preventDefault(); if (!avatarFile) void saveAvatar(); }}>
        <div className="profile-preview"><ProfileAvatar name={member.name} avatar={avatarDraft} className="profile-preview-image"/><strong>{member.name}</strong></div>
        <div className="profile-image-options">{Object.entries(characterAvatars).map(([key, option]) => <button type="button" key={key} className={avatarDraft === key ? "selected" : ""} onClick={() => { setAvatarFile(null); setAvatarDraft(key); }}><ProfileAvatar name={option.label} avatar={key} className="profile-choice-image"/>{option.label}</button>)}<label><span>내 사진 선택</span><input type="file" accept="image/*" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; try { if (!file.type.startsWith("image/") || file.size > 5_000_000) throw new Error("5MB 이하의 이미지 파일을 선택해 주세요."); setAvatarFile(file); setError(""); } catch (cause) { setError(cause instanceof Error ? cause.message : "이미지를 읽지 못했습니다."); } e.target.value = ""; }}/></label><button type="button" className={avatarDraft === "initials" ? "selected" : ""} onClick={() => { setAvatarFile(null); setAvatarDraft("initials"); }}>기본 글자</button></div>
        <p className="privacy-hint">프로필 사진은 모임원에게 표시됩니다. 원하지 않는 경우 기본 캐릭터를 사용하세요. <a href="/privacy">개인정보 처리방침</a></p>
        {avatarFile && <AvatarCropper file={avatarFile} onApply={image => { setAvatarDraft(image); setAvatarFile(null); }} onCancel={() => setAvatarFile(null)}/>}
        <label className="reminder-setting"><input type="checkbox" checked={reminderEnabled} onChange={e => { setReminderEnabled(e.target.checked); setReminderDismissed(false); try { localStorage.setItem("harumate_reminder", e.target.checked ? "on" : "off"); } catch { /* This visit still uses the setting. */ } }}/><span><strong>저녁 기록 알림</strong><small>켜면 오후 9시 이후 사이트를 열었을 때 오늘 기록을 알려드려요.</small></span></label>
        <button className="primary-button form-submit" disabled={saving || !!avatarFile}>{saving ? "저장 중…" : "프로필 저장"}</button><div className="profile-account-actions"><button type="button" className="subtle-button" disabled={saving} onClick={() => {setCurrentPin("");setNewPin("");setConfirmPin("");setPinStatus("");setError("");setDialog("pin");}}>PIN 변경</button><button type="button" className="subtle-button" disabled={saving} onClick={()=>void logout()}>로그아웃</button></div>
      </form>}
      {!demo && dialog === "pin" && <form onSubmit={e=>{e.preventDefault();void changePin();}}><label>현재 PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" autoComplete="current-password" value={currentPin} onChange={e=>setCurrentPin(e.target.value)}/></label><label>새 PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" maxLength={12} autoComplete="new-password" value={newPin} onChange={e=>setNewPin(e.target.value)} placeholder="숫자 4~12자리"/></label><label>새 PIN 확인<input required type="password" inputMode="numeric" pattern="[0-9]{4,12}" maxLength={12} autoComplete="new-password" value={confirmPin} onChange={e=>setConfirmPin(e.target.value)}/></label><button className="primary-button form-submit" disabled={saving}>{saving?"변경 중…":"PIN 변경하기"}</button>{pinStatus&&<p role="status" className="owner-status">{pinStatus}</p>}</form>}
      {dialog === "record" && quickRecordMode && member && (todayRecordGoals.length ? <DayEditor goals={todayRecordGoals} writableGoals={todayRecordGoals} selectedRecords={board.calendarRecords.filter(record => record.userId === member.id && record.date === today)} personId={member.id} selectedDate={today} today={today} canEdit saving={saving} onSaveDay={(userId, date, entries) => act({ action: "saveDayRecords", groupId, userId, date, entries })} onRegister={() => setDialog("name")} progress={goal => board.calendarRecords.filter(record => record.userId === member.id && record.scope === goal.scope && record.goalId === goal.id && record.date >= (goal.eventDate || startOfPeriod(today, goal.period)) && record.date <= today).reduce((sum, record) => sum + record.amount, 0)}/> : <div className="quick-record-empty"><p>오늘 기록할 목표가 없습니다.</p><button type="button" className="primary-button" onClick={() => { setQuickRecordMode(false); openSharedGoal(); }}>목표 만들기</button></div>)}
      {dialog === "record" && !quickRecordMode && recordGoal && <form noValidate onSubmit={e => { e.preventDefault(); void saveRecord(); }}>
        {recordGoal.eventDate ? <label>모임 참여<NativeSelect value={recordAmount} onChange={e => setRecordAmount(Number(e.target.value))}><NativeSelectOption value="1">참여했어요</NativeSelectOption></NativeSelect></label> : <><label>기록한 양 ({recordGoal.unit})<input autoFocus required type="number" min="0" max="100000" step="0.1" value={recordAmount || ""} onChange={e => setRecordAmount(Number(e.target.value))}/></label>
        <div className="quick-record" aria-label="빠른 기록">{quickAmounts(recordGoal.unit).map(value => <button type="button" key={value} onClick={() => setRecordAmount(current => Number((current + value).toFixed(3)))}>+{formatValue(value)}{recordGoal.unit}</button>)}</div></>}
        <label>수행 날짜<input required type="date" disabled={!!recordGoal.eventDate} max={today} value={recordDate} onChange={e => { setRecordDate(e.target.value); setRecordAmount(0); }}/></label>
        {recordGoal.userId === member?.id && (recordGoal.scope === "shared" || board.goals.find(g => g.id === recordGoal.id)?.visibility === "group") && <a className="record-post-link" href={plannerPath(`/activity?goal=${recordGoal.id}&scope=${recordGoal.scope}`, demo)}><Camera size={17}/> 사진과 글로 기록하기</a>}
        <p className="form-hint">{quickRecordMode ? "오늘 기록이 있으면 입력한 총량으로 수정됩니다. 저장하면 프로필 진행도와 달력에도 반영됩니다." : "하루에 하나의 기록이 저장됩니다. 다시 저장하면 그날의 양이 수정됩니다."}</p>
        {recordGoal.scope === "shared" && !recordGoal.eventDate && <button type="button" className="change-target" onClick={() => { const value = window.prompt(`${recordGoal.personName}의 목표량 (${recordGoal.unit})`, String(recordGoal.target)); if (value !== null && /^\d+(?:\.\d{1,3})?$/.test(value.trim()) && Number(value) > 0) void act({ action: "setMySharedTarget", groupId, goalId: recordGoal.id, userId: recordGoal.userId, target: Number(value) }); }}>{recordGoal.personName}의 목표량 변경 <Pencil size={14}/></button>}
        <div className="record-actions">{(recordGoal.scope === "shared" ? board.calendarRecords.some(c => c.scope === "shared" && c.goalId === recordGoal.id && c.userId === recordGoal.userId && c.date === recordDate) || board.sharedCheckins.some(c => c.goalId === recordGoal.id && c.userId === recordGoal.userId && c.date === recordDate) : board.calendarRecords.some(c => c.scope === "personal" && c.goalId === recordGoal.id && c.userId === recordGoal.userId && c.date === recordDate) || board.checkins.some(c => c.goalId === recordGoal.id && c.date === recordDate)) && <button type="button" className="subtle-button" disabled={saving} onClick={() => void act({ action: recordGoal.scope === "shared" ? "deleteSharedRecord" : "deletePersonalRecord", groupId, goalId: recordGoal.id, userId: recordGoal.userId, date: recordDate })}>이 날짜 기록 삭제</button>}<button className="primary-button" disabled={saving || recordDate > today}>{saving ? "저장 중…" : recordDate > today ? "모임 당일부터 기록 가능" : "기록 저장"}</button></div>
      </form>}
      {dialog === "goal" && <form noValidate onSubmit={e => { e.preventDefault(); setError(""); if (scope === "shared" && !assigned.length) { setError("참여자를 한 명 이상 추가해 주세요."); return; } void act(editingSharedId ? { action: "updateSharedParticipants", groupId, goalId: editingSharedId, title, icon: goalIcon, memo, unit, eventDate, participants: assigned } : editingPersonalId ? { action: "updateGoal", groupId, goalId: editingPersonalId, title, icon: goalIcon, memo, unit, target, visibility } : scope === "shared" ? { action: "addSharedGoal", groupId, title, icon: goalIcon, memo, unit, period, eventDate, target: assigned[0]?.target ?? target, participants: assigned } : { action: "addGoal", groupId, title, icon: goalIcon, memo, unit, period, target, visibility }); }}>
        {!editingSharedId && !editingPersonalId && <div className="form-two"><label>목표 유형<NativeSelect value={period === "meeting" ? "meeting" : scope} onChange={e => { const value = e.target.value; setScope(value === "personal" ? "personal" : "shared"); setPeriod(value === "meeting" ? "meeting" : "daily"); setUnit("회"); setAssigned(current => current.map(p => ({ ...p, target: 1 }))); if (value !== "personal" && !assigned.length && member && !member.name.startsWith("방문자-")) setAssigned([{ userId: member.id, target: 1 }]); }}><NativeSelectOption value="shared">모임 공통 목표</NativeSelectOption><NativeSelectOption value="personal">내 개인 목표</NativeSelectOption><NativeSelectOption value="meeting">모임 · 일회성</NativeSelectOption></NativeSelect></label>{period !== "meeting" && <label>주기<NativeSelect value={period} onChange={e => setPeriod(e.target.value as Period)}><NativeSelectOption value="daily">매일</NativeSelectOption><NativeSelectOption value="weekly">매주</NativeSelectOption><NativeSelectOption value="monthly">매월</NativeSelectOption></NativeSelect></label>}</div>}
        {period === "meeting" && <label>모임 날짜<input required type="date" value={eventDate} onChange={e => setEventDate(e.target.value)}/><span className="form-hint">해당 날짜에 한 번만 표시됩니다. {eventDate && dDay(eventDate, today)}</span></label>}
        {!editingSharedId && !editingPersonalId && <label>목표 예시<NativeSelect value={goalIdeas[period].includes(title) ? title : ""} onChange={e => setTitle(e.target.value)}><NativeSelectOption value="">직접 입력</NativeSelectOption>{goalIdeas[period].map(idea => <NativeSelectOption key={idea} value={idea}>{idea}</NativeSelectOption>)}</NativeSelect></label>}
        <label>목표 이름<input autoFocus required maxLength={80} placeholder="예: 러닝, 독서" value={title} onChange={e => setTitle(e.target.value)}/></label>
        <GoalIconPicker title={title} value={goalIcon} onChange={setGoalIcon} onError={setError}/>
        {period !== "meeting" && <div className="form-two"><label>단위<NativeSelect value={unitPresets.includes(unit) ? unit : "custom"} onChange={e => setUnit(e.target.value === "custom" ? "" : e.target.value)}>{unitPresets.map(option => <NativeSelectOption key={option} value={option}>{option}</NativeSelectOption>)}<NativeSelectOption value="custom">직접 입력</NativeSelectOption></NativeSelect></label>{!unitPresets.includes(unit) && <label>직접 입력할 단위<input required maxLength={12} placeholder="예: 세트, 문제" value={unit} onChange={e => setUnit(e.target.value)}/></label>}</div>}
        {scope === "personal" && <div className="form-two"><label>{labels[period]} 목표량 ({unit || "단위"})<input type="number" required min="0" max="100000" step="0.1" value={target} onChange={e => setTarget(Number(e.target.value))}/></label><label>공개 범위<NativeSelect value={visibility} onChange={e => setVisibility(e.target.value as "group" | "private")}><NativeSelectOption value="group">모임에 공개</NativeSelectOption><NativeSelectOption value="private">나만 보기</NativeSelectOption></NativeSelect></label></div>}
        {scope === "shared" && <fieldset className="assignment-field"><legend>{period === "meeting" ? "모임 참여자" : `참여 인원 · ${labels[period]} 목표량 (${unit || "단위"})`}</legend><div className="assignment-list">{assigned.map((row, index) => { const person = activeMembers.find(m => m.userId === row.userId); return <div className={`assignment-row ${period === "meeting" ? "meeting-assignment" : ""}`} key={row.userId}><label>사람<NativeSelect value={row.userId} onChange={e => setAssigned(current => current.map((item, i) => i === index ? { ...item, userId: e.target.value } : item))}>{activeMembers.filter(m => m.userId === row.userId || !assigned.some(a => a.userId === m.userId)).map(m => <NativeSelectOption key={m.userId} value={m.userId}>{m.name}{m.userId === member?.id ? " (나)" : ""}</NativeSelectOption>)}</NativeSelect></label>{period !== "meeting" && <label>목표량<input type="number" aria-label={`${person?.name ?? "참여자"} 목표량`} required min="0" max="100000" step="0.1" value={row.target} onChange={e => setAssigned(current => current.map((item, i) => i === index ? { ...item, target: Number(e.target.value) } : item))}/></label>}<button type="button" className="assignment-remove" aria-label={`${person?.name ?? "참여자"} 제외`} onClick={() => setAssigned(current => current.filter((_, i) => i !== index))}><X size={18}/></button></div>; })}</div><button type="button" className="assignment-add" disabled={assigned.length >= activeMembers.length || assigned.length >= 6} onClick={() => { const next = activeMembers.find(m => !assigned.some(a => a.userId === m.userId)); if (next) setAssigned(current => [...current, { userId: next.userId, target: 1 }]); }}><Plus size={16}/> 인원 추가 {assigned.length}/6</button><p className="form-hint">{period === "meeting" ? "최대 6명의 참여 여부를 모임 당일에 기록합니다." : "모임원은 최대 6명입니다. 각자 목표량을 다르게 정할 수 있어요."}</p></fieldset>}
        <label>메모 · 선택 사항<textarea maxLength={300} rows={3} placeholder="예: 각자 공부한 내용을 기록해요." value={memo} onChange={e => setMemo(e.target.value)}/></label>
        {scope === "personal" && <p className="form-hint">‘나만 보기’ 목표는 다른 사람에게 표시되지 않습니다.</p>}
        <button className="primary-button form-submit" disabled={saving}>{editingSharedId || editingPersonalId ? "변경사항 저장" : "목표 저장하기"}</button>
      </form>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </DialogContent></Dialog>
  </div>;
}



