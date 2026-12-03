"use client";
import { demoClientRequest } from "@/lib/demo-client-request";
import { plannerPath } from "@/lib/planner-path";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Heart, ImagePlus, Plus, Trash2, Users, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import PostComments from "@/components/post-comments";
import PostEditor from "@/components/post-editor";
import ProfileAvatar from "@/components/profile-avatar";
import { prepareActivityImage } from "@/lib/prepare-activity-image";

export type Activity = { id: string; userId: string; name: string; avatar: string | null; body: string; scope: "shared" | "personal" | null; goalId: string | null; title: string | null; amount: number | null; unit: string | null; date: string; createdAt: string; photoUrl: string | null; cheers: number; cheered: boolean; comments: number; updatedAt: string | null };
export type PostGoal = { id: string; scope: "shared" | "personal"; title: string; unit: string; period: string; eventDate?: string | null; earliest: string };
type Props = { demo?: boolean; members?: { userId: string; name: string; avatar: string | null }[]; selectedAuthor?: string; onAuthor?: (userId: string) => void; activities: Activity[]; compact?: boolean; loading?: boolean; error?: string; viewerId?: string; canPost?: boolean; goals?: PostGoal[]; records?: { scope: string; goalId: string; userId: string; date: string; amount: number }[]; authHeaders?: () => Record<string, string>; onSaved?: () => Promise<void>; onChanged?: (id: string, reaction: Partial<Activity> | null) => void; nextCursor?: string | null; onMore?: () => Promise<void> };
const todayKst = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const number = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 3 });

export default function ActivityFeed({ demo = false, members = [], selectedAuthor = "", onAuthor, activities, compact = false, loading = false, error = "", viewerId, canPost = false, goals = [], records = [], authHeaders = () => ({}), onSaved, onChanged, nextCursor, onMore }: Props) {
  const [open, setOpen] = useState(false), [body, setBody] = useState(""), [photo, setPhoto] = useState<File | null>(null), [preview, setPreview] = useState("");
  const [goalKey, setGoalKey] = useState(""), [amount, setAmount] = useState(""), [date, setDate] = useState(todayKst);
  const [busy, setBusy] = useState(false), [preparing, setPreparing] = useState(false), [message, setMessage] = useState(""), [reactionBusy, setReactionBusy] = useState<string | null>(null);
  const selected = goals.find(g => `${g.scope}:${g.id}` === goalKey);
  const [notice, setNotice] = useState("");
  const queryOpened = useRef(false);
  const draftId = useRef("");
  const previous = selected ? records.find(r => r.scope === selected.scope && r.goalId === selected.id && r.userId === viewerId && r.date === date) : null;
  useEffect(() => {
    if (!photo) { setPreview(""); return; }
    const url = URL.createObjectURL(photo); setPreview(url); return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    if (compact || !canPost || !goals.length || queryOpened.current) return;
    const query = new URLSearchParams(window.location.search);
    const key = `${query.get("scope")}:${query.get("goal")}`;
    if (goals.some(g => `${g.scope}:${g.id}` === key)) { queryOpened.current = true; draftId.current = crypto.randomUUID(); setGoalKey(key); setOpen(true); }
  }, [compact, canPost, goals]);
  useEffect(() => {
    if (selected?.eventDate) { setDate(selected.eventDate); setAmount("1"); }
  }, [selected?.eventDate]);
  function start() { draftId.current = crypto.randomUUID(); setBody(""); setPhoto(null); setGoalKey(""); setAmount(""); setDate(todayKst()); setMessage(""); setOpen(true); }
  async function submit() {
    if (busy || preparing) return;
    if (!body.trim() && !photo) { setMessage("사진 또는 글을 입력해 주세요."); return; }
    setBusy(true); setMessage("");
    try {
      const form = new FormData(); form.set("id", draftId.current); form.set("body", body); form.set("date", date);
      if (photo) form.set("photo", photo);
      if (selected) { form.set("scope", selected.scope); form.set("goalId", selected.id); form.set("amount", amount); }
      const response = await demoClientRequest(plannerPath("/api/posts"), { method: "POST", headers: authHeaders(), body: form });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "게시물을 올리지 못했습니다.");
      setOpen(false); setPhoto(null); setBody(""); await onSaved?.();
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "게시물을 올리지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function action(id: string, method: "PATCH" | "DELETE") {
    if (reactionBusy) return;

    setReactionBusy(id); setMessage("");
    try {
      const response = await demoClientRequest(plannerPath("/api/posts"), { method, headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const result = await response.json() as { error?: string; cheers: number; cheered: boolean };
      if (!response.ok) throw new Error(result.error || "처리하지 못했습니다.");
      onChanged?.(id, method === "DELETE" ? null : { cheers: result.cheers, cheered: result.cheered });
      if (method === "DELETE") setNotice("게시물을 휴지통으로 이동했습니다. 목표 화면의 휴지통에서 복원할 수 있습니다.");
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "처리하지 못했습니다."); }
    finally { setReactionBusy(null); }
  }
  return <section className={`social-section ${compact ? "social-compact" : "social-full"}`} aria-label="모임 게시물">
    <div className="social-heading"><h2>{compact ? "친구들의 최근 활동" : "친구들의 이야기"}</h2>{compact ? <Link href={plannerPath("/activity", demo)}>전체 보기</Link> : <button type="button" className="primary-button" disabled={!canPost} onClick={start}><Plus size={18}/> 올리기</button>}</div>
    {!compact && <nav className="social-author-tabs" aria-label="게시물 작성자 선택"><button type="button" className={!selectedAuthor ? "selected" : ""} aria-pressed={!selectedAuthor} onClick={() => onAuthor?.("")}><span className="social-author-avatar social-author-all"><Users size={24}/></span><span>ALL</span></button>{members.map(person => <button type="button" key={person.userId} className={selectedAuthor === person.userId ? "selected" : ""} aria-pressed={selectedAuthor === person.userId} aria-label={`${person.name}의 게시물 보기`} onClick={() => onAuthor?.(person.userId)}><ProfileAvatar name={person.name} avatar={person.avatar} className="social-author-avatar"/><span>{person.name}</span></button>)}</nav>}
    {error ? <p className="social-empty">{error}</p> : loading && !activities.length ? <p className="social-empty">게시물을 불러오는 중입니다…</p> : activities.length ? compact ? <div className="social-preview-grid">{activities.slice(0, 3).map(item => <Link key={item.id} href={plannerPath(`/activity#post-${item.id}`, demo)} className="social-preview-tile">{item.photoUrl ? <img src={item.photoUrl} alt={item.body || `${item.name}의 사진`} loading="lazy"/> : <div className="social-text-tile"><span>{item.body}</span></div>}<span className="social-preview-caption"><ProfileAvatar name={item.name} avatar={item.avatar} className="social-mini-avatar"/><strong>{item.name}</strong></span></Link>)}</div> : <div className="social-posts">{activities.map(item => <article key={item.id} id={`post-${item.id}`} className="social-post">
      <header className="social-post-header"><ProfileAvatar name={item.name} avatar={item.avatar} className="activity-avatar"/><div><strong>{item.name}</strong><time dateTime={item.createdAt}>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(item.createdAt))}{item.updatedAt ? " · 수정됨" : ""}</time></div>{item.userId === viewerId && <PostEditor post={item} authHeaders={authHeaders} onSaved={patch => onChanged?.(item.id, patch)}/>}
      {item.userId === viewerId && <button type="button" className="post-delete" aria-label={`${item.name}의 게시물 휴지통으로 이동`} disabled={reactionBusy === item.id} onClick={() => void action(item.id, "DELETE")}><Trash2 size={17}/></button>}</header>
      {item.photoUrl && <a className="social-post-photo" href={item.photoUrl} target="_blank" rel="noreferrer" aria-label={`${item.name}의 사진 크게 보기`}><img src={item.photoUrl} alt={item.body || `${item.name}의 활동 사진`} loading="lazy"/></a>}
      <div className="social-post-content">{item.body && <p>{item.body}</p>}{item.goalId && <div className="social-goal-tag"><span>{item.title}</span><strong>{number(item.amount ?? 0)} {item.unit}</strong><small>{item.date.slice(5).replace("-", "/")} 기록</small></div>}<div className="social-post-actions"><button type="button" className={`social-cheer ${item.cheered ? "cheered" : ""}`} aria-pressed={item.cheered} disabled={!canPost || reactionBusy === item.id} onClick={() => void action(item.id, "PATCH")}><Heart size={19} fill={item.cheered ? "currentColor" : "none"}/> 응원{item.cheers > 0 ? ` ${item.cheers}` : ""}</button><PostComments postId={item.id} count={item.comments ?? 0} viewerId={viewerId} canPost={canPost} authHeaders={authHeaders}/></div></div>
    </article>)}{nextCursor && <button type="button" className="subtle-button social-load-more" disabled={loading} onClick={() => void onMore?.()}>{loading ? "불러오는 중…" : "이전 게시물 더 보기"}</button>}</div> : <div className="social-empty"><Camera size={24}/><p>{selectedAuthor ? `${members.find(person => person.userId === selectedAuthor)?.name ?? "이 친구"}의 게시물이 아직 없습니다.` : "아직 게시물이 없습니다."}</p><span>사진과 한마디로 오늘의 활동을 나눠보세요.</span>{!compact && canPost && <button className="subtle-button" onClick={start}>첫 게시물 올리기</button>}</div>}
    {notice && <p className="trash-notice" role="status">{notice}</p>}
    {message && !open && <p className="dialog-error" role="alert">{message}</p>}
    {!compact && <Dialog open={open} onOpenChange={value => { if (!busy && !preparing) setOpen(value); }}><DialogContent className="form-dialog social-compose"><DialogHeader><DialogTitle>오늘의 활동 올리기</DialogTitle><DialogDescription>사진과 글은 모임원에게만 공개됩니다.</DialogDescription></DialogHeader><form noValidate onSubmit={e => { e.preventDefault(); void submit(); }}>
      <div className={`social-photo-select ${preview ? "has-photo" : ""}`}>{preview ? <><img src={preview} alt="올릴 사진 미리보기"/><button type="button" aria-label="첨부 사진 제거" disabled={busy} onClick={() => setPhoto(null)}><X size={18}/></button></> : <><ImagePlus size={34}/><span>{preparing ? "사진 준비 중…" : "사진 선택"}</span><small>사진 없이 글만 올려도 됩니다.</small></>}{!preview && <input aria-label="게시물 사진 선택" type="file" accept="image/*" disabled={busy || preparing} onChange={async e => { const file = e.target.files?.[0]; e.target.value = ""; if (!file) return; setPreparing(true); try { setPhoto(await prepareActivityImage(file)); setMessage(""); } catch (cause) { setMessage(cause instanceof Error ? cause.message : "사진을 읽지 못했습니다."); } finally { setPreparing(false); } }}/>}</div>
      <p className="privacy-hint">첨부 사진과 게시글은 같은 모임원에게 공유됩니다. 다른 사람의 개인정보는 동의 없이 올리지 마세요. <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 처리방침</a></p>
      <label>한마디<textarea value={body} maxLength={1000} rows={3} placeholder="오늘 무엇을 했나요?" onChange={e => setBody(e.target.value)} disabled={busy}/></label>
      <label>목표 연결 · 선택<select value={goalKey} disabled={busy} onChange={e => { setGoalKey(e.target.value); setAmount(""); }}><option value="">일상만 공유하기</option>{goals.map(goal => <option value={`${goal.scope}:${goal.id}`} key={`${goal.scope}:${goal.id}`}>{goal.title} · {goal.period === "daily" ? "일일" : goal.period === "weekly" ? "주간" : goal.period === "meeting" ? "모임" : "월간"}</option>)}</select></label>
      {selected && <div className="social-linked-record"><label>수행량 ({selected.unit})<input type="number" required min="0" max="100000" step="0.1" value={amount} disabled={busy || !!selected.eventDate} onChange={e => setAmount(e.target.value)}/></label><div><label>수행 날짜<input type="date" required min={selected.eventDate || selected.earliest} max={todayKst()} value={date} disabled={busy || !!selected.eventDate} onChange={e => setDate(e.target.value)}/></label></div><p className="form-hint">{previous ? `이 날짜에는 ${number(previous.amount)} ${selected.unit} 기록이 있습니다. 올리면 입력한 양으로 수정됩니다.` : "올리면 목표 진행도와 달력에도 함께 기록됩니다."}</p></div>}
      {message && <p className="dialog-error" role="alert">{message}</p>}<button className="primary-button form-submit" disabled={busy || preparing || !!(selected?.eventDate && selected.eventDate > todayKst()) || (!body.trim() && !photo)}>{busy ? "올리는 중…" : "모임에 올리기"}</button>
    </form></DialogContent></Dialog>}
  </section>;
}
