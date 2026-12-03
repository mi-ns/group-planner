"use client";
import { demoClientRequest } from "@/lib/demo-client-request";
import { plannerPath } from "@/lib/planner-path";
import { useEffect, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
type Item = { kind: "shared" | "personal" | "post"; id: string; title: string; detail: string; deletedAt: string };
export default function TrashPanel({ open, onOpenChange, authHeaders, onChanged }: { open: boolean; onOpenChange: (open: boolean) => void; authHeaders: () => Record<string, string>; onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<Item[]>([]), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [confirmEmpty, setConfirmEmpty] = useState(false), [notice, setNotice] = useState("");
  async function load() {
    setLoading(true);
    try {
      const response = await fetch(plannerPath("/api/trash"), { headers: authHeaders(), cache: "no-store" });
      const data = await response.json() as { items?: Item[]; error?: string };
      if (!response.ok) throw new Error(data.error || "휴지통을 불러오지 못했습니다.");
      setItems(data.items ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "휴지통을 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }
  useEffect(() => { if (open) { setError(""); setNotice(""); setItems([]); void load(); } }, [open]);
  async function act(action: "restore" | "restoreAll" | "empty", targets: Item[]) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await demoClientRequest(plannerPath("/api/trash"), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ action, items: targets.map(({ id, kind, deletedAt }) => ({ id, kind, deletedAt })) }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "처리하지 못했습니다.");
      setConfirmEmpty(false); setNotice(action === "empty" ? "휴지통을 비웠습니다." : action === "restoreAll" ? "모든 항목을 복원했습니다." : "복원했습니다.");
      await load(); await onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "처리하지 못했습니다."); setConfirmEmpty(false); await load(); }
    finally { setBusy(false); }
  }
  return <><Dialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value); }}><DialogContent className="form-dialog trash-dialog"><DialogHeader><DialogTitle>휴지통 <span className="trash-count">{items.length}</span></DialogTitle><DialogDescription>모임 목표와 내 목표·게시물을 복원할 수 있습니다.</DialogDescription></DialogHeader>
    {!!items.length && <div className="trash-bulk-actions"><button type="button" disabled={busy || loading} onClick={() => void act("restoreAll", items)}><RotateCcw size={16}/>전체 복원</button><button type="button" className="permanent-delete" disabled={busy || loading} onClick={() => setConfirmEmpty(true)}><Trash2 size={16}/>전체 영구 삭제</button></div>}
    {error && <p className="dialog-error" role="alert">{error}<button type="button" className="change-target" onClick={() => { setError(""); void load(); }}>새로고침</button></p>}{notice && <p className="trash-notice" role="status">{notice}</p>}
    {loading ? <p className="trash-empty">휴지통을 불러오는 중입니다…</p> : !items.length ? <div className="trash-empty"><Trash2 size={30}/><p>휴지통이 비어 있습니다.</p></div> : <div className="trash-items">{items.map(item => <div className="trash-item" key={`${item.kind}:${item.id}`}><div><strong>{item.title}</strong><span>{item.detail} · {new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).format(new Date(item.deletedAt))} 삭제</span></div><button type="button" disabled={busy} aria-label={`${item.title} 복원`} onClick={() => void act("restore", [item])}><RotateCcw size={16}/>복원</button></div>)}</div>}
    <p className="form-hint">목표를 복원하면 참여자와 진행 기록도 돌아옵니다. 게시물 삭제·복원은 목표 기록에 영향을 주지 않습니다.</p>
  </DialogContent></Dialog><AlertDialog open={confirmEmpty} onOpenChange={value => { if (!busy) setConfirmEmpty(value); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>휴지통을 모두 비울까요?</AlertDialogTitle><AlertDialogDescription>항목 {items.length}개와 삭제된 목표의 기록·연결 게시물·사진을 영구 삭제합니다. 삭제 후 복원할 수 없습니다.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>취소</AlertDialogCancel><button className="confirm-permanent-delete" disabled={busy} onClick={() => void act("empty", items)}>{busy ? "삭제 중…" : "모두 영구 삭제"}</button></AlertDialogFooter></AlertDialogContent></AlertDialog></>;
}
