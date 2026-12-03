"use client";
import { plannerPath } from "@/lib/planner-path";
import {useEffect, useState} from "react";
import {Crown, KeyRound, Megaphone} from "lucide-react";
import {Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription} from "@/components/ui/dialog";
import {DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem} from "@/components/ui/dropdown-menu";
import ProfileAvatar from "@/components/profile-avatar";
import {readApiResponse} from "@/lib/api-response";
type Person={userId: string; name: string; avatar: string | null};
type Pending={action: "kick" | "transfer" | "rotateCode" | "setDeputy" | "resetPin"; userId?: string | null; name?: string};
export default function GroupOwnerPanel({open,viewerId,onOpenChange,group,members,notice,authHeaders,onChanged}: {open:boolean;viewerId:string;onOpenChange:(open:boolean)=>void;group:{id:string;name:string;ownerId:string;deputyId:string|null;inviteCode:string};members:Person[];notice:string;authHeaders:()=>Record<string,string>;onChanged:()=>Promise<void>}) {
  const isOwner = group.ownerId === viewerId;
  const canManage = isOwner || group.deputyId === viewerId;
  const [resetPin,setResetPin]=useState("");
  const [blockRejoin,setBlockRejoin]=useState(false);
  const [text,setText]=useState(notice),[pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
  useEffect(()=>{if(open){setText(notice);setPending(null);setError("");setStatus("");}},[open,notice]);
  async function apply(payload: Record<string,unknown>) {
    if(busy)return;setBusy(true);setError("");setStatus("");
    try {
      const response=await fetch(plannerPath('/api/group-owner'),{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await readApiResponse<{error?:string}>(response);if(!response.ok)throw Error(result.error||"변경하지 못했습니다.");
      setPending(null);if(payload.action==='transfer')onOpenChange(false);await onChanged();setStatus(payload.action==='notice'?(payload.body ? "공지를 저장했습니다." : "공지를 내렸습니다."):payload.action==='kick'?"참여를 해제했습니다. 기존 기록은 보존됩니다.":payload.action==='resetPin'?"PIN을 재설정했습니다. 새 PIN을 해당 모임원에게 알려 주세요. 기존 접속은 해제되었습니다.":payload.action==='setDeputy'?"부방장 권한을 변경했습니다.":"초대 코드를 재발급했습니다.");
    }catch(e){setError(e instanceof Error?e.message:"변경하지 못했습니다.");}finally{setBusy(false);}
  }
  return <Dialog open={open && canManage} onOpenChange={value=>{if(!busy)onOpenChange(value);}}><DialogContent className="form-dialog owner-dialog"><DialogHeader><DialogTitle><Crown size={20}/> {isOwner ? "방장 관리" : "공지 관리"}</DialogTitle><DialogDescription>{group.name}</DialogDescription></DialogHeader>
    {pending && isOwner ? <div className="owner-confirm"><h3>{pending.action==='resetPin'?`${pending.name}님의 PIN 재설정`:pending.action==='kick'?`${pending.name}님의 참여를 해제할까요?`:pending.action==='transfer'?`${pending.name}님에게 방장을 위임할까요?`:pending.action==='setDeputy'?`${pending.name}님을 부방장으로 지정할까요?`:"초대 코드를 재발급할까요?"}</h3><p>{pending.action==='resetPin'?"새 PIN을 해당 모임원에게 직접 알려 주세요. 기존 기기의 접속이 해제되며, 로그인 후 본인이 PIN을 변경할 수 있습니다.":pending.action==='kick'?"모임에서 제외하고 현재 접속을 해제합니다. 목표·기록·게시글은 보존됩니다.":pending.action==='transfer'?"관리 권한이 해당 모임원에게 이전되며, 나는 일반 모임원이 됩니다.":pending.action==='setDeputy'?"부방장은 공지를 작성·수정·내릴 수 있습니다. 기존 부방장이 있다면 권한이 이 모임원에게 옮겨집니다.":"기존 초대 코드는 사용할 수 없게 됩니다. 현재 모임원들의 접속은 유지됩니다."}</p>{pending.action==='resetPin'&&<label>새 PIN<input type="password" inputMode="numeric" autoComplete="new-password" maxLength={12} value={resetPin} onChange={e=>setResetPin(e.target.value)} placeholder="숫자 4~12자리"/></label>}{pending.action==='kick'&&<label className="owner-block-choice"><input type="checkbox" checked={blockRejoin} disabled={busy} onChange={e=>setBlockRejoin(e.target.checked)}/><span><strong>이 계정의 재참여도 차단</strong><small>{blockRejoin?"동일한 닉네임·PIN으로 다시 참여할 수 없습니다.":"초대 코드와 기존 닉네임·PIN으로 다시 참여할 수 있습니다."}</small></span></label>}<div className="record-actions"><button className="subtle-button" disabled={busy} onClick={()=>setPending(null)}>취소</button><button className={`primary-button ${pending.action==='kick'?'owner-danger':''}`} disabled={busy || (pending.action === "resetPin" && !/^\d{4,12}$/.test(resetPin))} onClick={()=>void apply({...pending,blockRejoin,newPin:resetPin})}>{busy?"처리 중…":"확인"}</button></div></div> : <>
      <section className="owner-section"><h3><Megaphone size={17}/> 모임 공지</h3><form onSubmit={e=>{e.preventDefault();void apply({action:'notice',body:text});}}><label><span className="sr-only">공지 내용</span><textarea rows={4} maxLength={2000} value={text} disabled={busy} onChange={e=>setText(e.target.value)} placeholder="모임원들에게 알릴 내용을 적어 주세요."/></label><div className="owner-notice-actions"><small>{text.length}/2,000</small><button className="primary-button" disabled={busy}>{busy?"저장 중…":"공지 저장"}</button>{notice && <button type="button" className="subtle-button" disabled={busy} onClick={()=>void apply({action:"notice",body:""})}>공지 내리기</button>}</div></form></section>
      {isOwner && <><section className="owner-section"><h3><KeyRound size={17}/> 초대 코드</h3><div className="owner-code"><strong>{group.inviteCode}</strong><button className="subtle-button" disabled={busy} onClick={()=>setPending({action:'rotateCode'})}>재발급</button></div></section>
      <section className="owner-section"><h3>모임원 관리 <span>{members.length}/6</span></h3><div className="owner-member-list">{members.map(person=><div className="owner-member" key={person.userId}>
        <div className="owner-member-identity"><ProfileAvatar name={person.name} avatar={person.avatar} className="owner-avatar"/><div className="owner-member-copy"><strong>{person.name}</strong><small>{person.userId===group.ownerId ? "방장" : person.userId===group.deputyId ? "부방장" : "모임원"}</small></div></div>
        {person.userId!==group.ownerId&&<DropdownMenu><DropdownMenuTrigger asChild><button type="button" className="owner-member-manage" disabled={busy} aria-label={`${person.name} 관리`}>관리</button></DropdownMenuTrigger><DropdownMenuContent align="end" className="owner-member-menu">
          <DropdownMenuItem disabled={busy} onSelect={()=>person.userId===group.deputyId ? void apply({action:'setDeputy',userId:null}) : setPending({action:'setDeputy',userId:person.userId,name:person.name})}>{person.userId===group.deputyId ? "부방장 해제" : "부방장 지정"}</DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onSelect={()=>{setResetPin("");setPending({action:"resetPin",userId:person.userId,name:person.name});}}>PIN 재설정</DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onSelect={()=>setPending({action:'transfer',userId:person.userId,name:person.name})}>방장 위임</DropdownMenuItem>
          <DropdownMenuItem disabled={busy} className="owner-kick" onSelect={()=>{setBlockRejoin(false);setPending({action:'kick',userId:person.userId,name:person.name});}}>강퇴</DropdownMenuItem>
        </DropdownMenuContent></DropdownMenu>}
      </div>)}</div></section></>}
    </>}{error&&<p role="alert" className="dialog-error">{error}</p>}{status&&<p role="status" className="owner-status">{status}</p>}
  </DialogContent></Dialog>;
}
