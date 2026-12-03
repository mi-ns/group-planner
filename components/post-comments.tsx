"use client";
import { demoClientRequest } from "@/lib/demo-client-request";
import { plannerPath } from "@/lib/planner-path";
import { useRef, useState } from "react";
import { MessageCircle, Pencil, Trash2 } from "lucide-react";
import ProfileAvatar from "@/components/profile-avatar";
type Comment = { id: string; userId: string; name: string; avatar: string | null; body: string; createdAt: string; updatedAt: string | null };
export default function PostComments({ postId, count, viewerId, canPost, authHeaders }: { postId: string; count: number; viewerId?: string; canPost: boolean; authHeaders: () => Record<string,string> }) {
  const [open, setOpen] = useState(false), [items, setItems] = useState<Comment[]>([]), [total, setTotal] = useState(count), [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [body, setBody] = useState(""), [editId, setEditId] = useState<string | null>(null), [error, setError] = useState("");
  const draftId = useRef("");
  async function load(more = false) {
    setLoading(true); setError("");
    try {
      const response = await fetch(plannerPath(`/api/comments?postId=${encodeURIComponent(postId)}${more && cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`), { headers: authHeaders(), cache: "no-store" });
      const data = await response.json() as {comments: Comment[]; count: number; nextCursor: string | null; error?: string}; if (!response.ok) throw new Error(data.error);
      setItems(current => more ? [...current, ...data.comments.filter((c: Comment) => !current.some(old => old.id === c.id))] : data.comments);
      setTotal(data.count); setCursor(data.nextCursor);
    } catch (e) { setError(e instanceof Error ? e.message : "댓글을 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }
  async function save(method: "POST" | "PATCH" | "DELETE", id: string) {
    if (busy) return; setBusy(true); setError("");
    try {
      const response = await demoClientRequest(plannerPath("/api/comments"), { method, headers: {...authHeaders(), "Content-Type":"application/json"}, body: JSON.stringify({ id, postId, body }) });
      const data = await response.json() as {error?: string; comment: Comment | null; count: number}; if (!response.ok) throw new Error(data.error);
      if (method !== "DELETE" || editId === id) { setBody(""); setEditId(null); draftId.current = ""; }
      setTotal(data.count);
      setItems(current => method === "DELETE" ? current.filter(c => c.id !== id) : data.comment ? current.some(c => c.id === id) ? current.map(c => c.id === id ? data.comment! : c) : [...current, data.comment] : current);
    } catch(e) { setError(e instanceof Error ? e.message : "댓글을 저장하지 못했습니다."); }
    finally { setBusy(false); }
  }
  return <div className="post-comments"><button type="button" className="social-cheer" aria-expanded={open} onClick={() => { setOpen(!open); if (!open) void load(); }}><MessageCircle size={19}/> 댓글 {total || ""}</button>{open && <div className="comment-panel">
    {items.map(c => <div className="comment-row" key={c.id}><ProfileAvatar name={c.name} avatar={c.avatar} className="comment-avatar"/><div className="comment-main"><div className="comment-meta"><strong>{c.name}</strong><time>{new Intl.DateTimeFormat("ko-KR", {timeZone:"Asia/Seoul", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"}).format(new Date(c.createdAt))}{c.updatedAt ? " · 수정됨" : ""}</time>{c.userId === viewerId && <span className="comment-actions"><button type="button" aria-label="댓글 수정" disabled={busy} onClick={() => { setEditId(c.id); setBody(c.body); setError(""); }}><Pencil size={14}/></button><button type="button" aria-label="댓글 삭제" disabled={busy} onClick={() => { if (window.confirm("이 댓글을 삭제할까요?")) void save("DELETE", c.id); }}><Trash2 size={14}/></button></span>}</div><p>{c.body}</p></div></div>)}
    {loading ? <p className="form-hint" role="status">댓글을 불러오는 중…</p> : !items.length && !error ? <p className="form-hint">첫 댓글을 남겨보세요.</p> : null}
    {cursor && <button type="button" className="subtle-button" disabled={loading || busy} onClick={() => void load(true)}>댓글 더 보기</button>}
    {error && <p role="alert" className="dialog-error">{error} <button type="button" disabled={loading || busy} onClick={() => void load()}>다시 불러오기</button></p>}
    {canPost && <form className="comment-form" onSubmit={e => { e.preventDefault(); if (!draftId.current) draftId.current = crypto.randomUUID(); void save(editId ? "PATCH" : "POST", editId || draftId.current); }}><label className="sr-only" htmlFor={`comment-${postId}`}>{editId ? "댓글 수정" : "댓글 작성"}</label><textarea id={`comment-${postId}`} rows={2} maxLength={500} placeholder={editId ? "댓글 수정" : "댓글을 남겨보세요"} value={body} disabled={busy} onChange={e => setBody(e.target.value)}/><div>{editId && <button type="button" className="subtle-button" disabled={busy} onClick={() => { setEditId(null); setBody(""); }}>취소</button>}<button className="primary-button" disabled={busy || !body.trim()}>{busy ? "저장 중…" : editId ? "수정 저장" : "등록"}</button></div></form>}
  </div>}</div>;
}
