"use client";
import { demoClientRequest } from "@/lib/demo-client-request";
import { plannerPath } from "@/lib/planner-path";
import { useEffect, useState } from "react";
import { Pencil, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { prepareActivityImage } from "@/lib/prepare-activity-image";
import type { Activity } from "@/components/activity-feed";
export default function PostEditor({ post, authHeaders, onSaved }: {post: Activity; authHeaders: () => Record<string,string>; onSaved: (patch: Partial<Activity>) => void}) {
  const [open, setOpen] = useState(false), [body, setBody] = useState(""), [photo, setPhoto] = useState<File | null>(null), [remove, setRemove] = useState(false), [preview, setPreview] = useState(""), [busy, setBusy] = useState(false), [preparing, setPreparing] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (!photo) { setPreview(""); return; } const url = URL.createObjectURL(photo); setPreview(url); return () => URL.revokeObjectURL(url); }, [photo]);
  const photoUrl = preview || (!remove ? post.photoUrl : null);
  async function save() {
    if (busy || preparing) return; setBusy(true); setError("");
    try {
      const form = new FormData(); form.set("id", post.id); form.set("body", body); form.set("removePhoto", String(remove)); if (photo) form.set("photo", photo);
      const response = await demoClientRequest(plannerPath("/api/posts"), {method:"PUT", headers:authHeaders(), body:form}); const result = await response.json() as {body: string; photoUrl: string | null; updatedAt: string; error?: string};
      if (!response.ok) throw new Error(result.error); onSaved({body:result.body, photoUrl:result.photoUrl, updatedAt:result.updatedAt}); setOpen(false); setPhoto(null);
    } catch(e) { setError(e instanceof Error ? e.message : "수정하지 못했습니다."); } finally { setBusy(false); }
  }
  return <><button type="button" className="post-edit" aria-label="내 게시글 수정" onClick={() => {setBody(post.body); setPhoto(null); setRemove(false); setError(""); setOpen(true);}}><Pencil size={17}/></button><Dialog open={open} onOpenChange={value => {if (!busy && !preparing) setOpen(value);}}><DialogContent className="form-dialog social-compose"><DialogHeader><DialogTitle>게시글 수정</DialogTitle><DialogDescription>글과 사진을 수정할 수 있습니다.</DialogDescription></DialogHeader><form onSubmit={e => {e.preventDefault(); void save();}}>
    {photoUrl && <div className="social-photo-select has-photo"><img src={photoUrl} alt="게시글 사진 미리보기"/><button type="button" aria-label="사진 제거" disabled={busy || preparing} onClick={() => {setRemove(true); setPhoto(null);}}><X size={18}/></button></div>}
    <p className="privacy-hint">게시글과 사진은 같은 모임원에게 공유됩니다. <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 처리방침</a></p>
    <label>사진 {photoUrl ? "교체" : "추가"}<input type="file" accept="image/*" disabled={busy || preparing} onChange={async e => {const file=e.target.files?.[0]; e.target.value=""; if (!file) return; setPreparing(true); try {setPhoto(await prepareActivityImage(file)); setRemove(false); setError("");} catch(e) {setError(e instanceof Error ? e.message : "사진을 읽지 못했습니다.");} finally {setPreparing(false);}}}/></label>
    <label>한마디<textarea value={body} maxLength={1000} rows={4} disabled={busy} onChange={e => setBody(e.target.value)}/></label>
    {error && <p role="alert" className="dialog-error">{error}</p>}<button className="primary-button form-submit" disabled={busy || preparing || (!body.trim() && !photoUrl)}>{busy ? "저장 중…" : preparing ? "사진 준비 중…" : "수정 저장"}</button>
    </form></DialogContent></Dialog></>;
}
