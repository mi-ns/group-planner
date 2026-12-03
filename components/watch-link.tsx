'use client';
import { demoClientRequest } from "@/lib/demo-client-request";
import { plannerPath } from "@/lib/planner-path";
import { readApiResponse } from '@/lib/api-response';
import { useEffect, useState } from 'react';
import { healthMetrics, type HealthMetricId } from '@/lib/health-metrics';
type Destination = {scope:'personal'|'shared';goalId:string};
const destinationKey=(d?:Destination)=>d?d.scope+':'+d.goalId:'';
type Status = { mode:'preview'|'live'; stepsDestination?:Destination; stepsOptions?: (Destination & {title:string})[]; reason?:string; publicDemo?:boolean; name?:string; linked:boolean; goalId?:string; expires?:string; goals:{id:string;title:string}[] };
async function loadWatchStatus(publicDemo: boolean): Promise<Status> {
  const response = await fetch(plannerPath('/api/watch-link', publicDemo), {cache:'no-store'});
  const data = await readApiResponse<Status & {error?: string}>(response);
  if (!response.ok) throw new Error(data.error || '연결 상태를 불러오지 못했습니다.');
  return data;
}
export default function WatchLink({ demo: publicDemo = false }: { demo?: boolean }) {
  const [metricId,setMetricId]=useState<HealthMetricId>('steps');
  const metric=healthMetrics.find(m=>m.id===metricId)!;
  const supported=metric.state==='available';
  const [status,setStatus]=useState<Status|null>(null);
  const [preview,setPreview]=useState(false);
  const [token,setToken]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [goalId,setGoalId]=useState('');
  const [stepsKey,setStepsKey]=useState('');
  async function refresh() {
    const s=await loadWatchStatus(publicDemo); setStatus(s); setGoalId(s.goalId||'');setStepsKey(destinationKey(s.stepsDestination));
  }
  useEffect(()=>{let active=true;
    loadWatchStatus(publicDemo).then(s=>{if(active){setStatus(s);setGoalId(s.goalId||'');setStepsKey(destinationKey(s.stepsDestination));}}).catch(error=>{if(active)setMessage(error instanceof Error ? error.message : '상태를 불러오지 못했습니다. 새로고침해 주세요.');});
    return()=>{active=false;};
  },[publicDemo]);
  const demo=preview||status?.mode==='preview';
  async function act(method:'POST'|'DELETE'|'PATCH') {
    if(demo||status?.mode!=='live')return;
    setBusy(true);setMessage('');
    try {
      const r=await demoClientRequest(plannerPath('/api/watch-link', publicDemo),{method,headers:method==='PATCH'?{'Content-Type':'application/json'}:{},...(method==='PATCH'?{body:JSON.stringify({goalId})}:{})});
      const data=await r.json();if(!r.ok)throw Error(data.error||'처리하지 못했습니다.');
      if(method==='POST'){setToken(data.token);setMessage('새 연결 키를 발급했습니다. 단축어에 입력하세요. 기존 키는 더 이상 사용할 수 없습니다.');}
      if(method==='DELETE'){setToken('');setMessage('연결을 해제했습니다. 저장된 목표와 기록은 유지됩니다.');}
      if(method==='PATCH')setMessage('앞으로 전송할 운동 목표를 변경했습니다. 기존 기록은 이동하지 않습니다.');
      await refresh();
    }catch(e){setMessage(e instanceof Error?e.message:'처리하지 못했습니다.');}finally{setBusy(false);}
  }
  async function saveSteps() {
    if(demo||status?.mode!=='live')return;
    const selected=status.stepsOptions?.find(d=>destinationKey(d)===stepsKey);
    if(!selected)return;
    setBusy(true);setMessage('');
    try {
      const r=await demoClientRequest(plannerPath('/api/watch-link', publicDemo),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'steps',scope:selected.scope,goalId:selected.goalId})});
      const data=await r.json();if(!r.ok)throw Error(data.error||'저장하지 못했습니다.');
      await refresh();setMessage('걸음수 저장 위치를 변경했습니다. 기존 단축어와 연결 키를 그대로 사용하세요. 변경 후 전송부터 선택한 목표에 반영됩니다.');
    }catch(e){setMessage(e instanceof Error?e.message:'저장하지 못했습니다.');}finally{setBusy(false);}
  }
  const currentSteps=status?.stepsOptions?.find(d=>destinationKey(d)===destinationKey(status.stepsDestination));
  const card={background:'#fff',border:'1px solid #e2e8f0',borderRadius:20,padding:24,marginTop:18};
  const button={padding:'10px 15px',border:'1px solid #cbd5e1',borderRadius:10,marginRight:8,marginTop:8};
  return <main style={{maxWidth:760,margin:'32px auto',padding:'0 20px 48px',lineHeight:1.75,color:'#17243b'}}>
    <a href={plannerPath("/", publicDemo)}>← 그룹 플래너</a>
    <h1 style={{fontSize:30,fontWeight:750,marginTop:24}}>기기 데이터 연동</h1>
    <p>기기에서 가져올 데이터와 그룹 플래너에 반영할 목표를 확인하세요.</p>
    <p className="privacy-hint">선택한 기기의 걸음수 또는 운동 완료 기록을 목표 달성 관리에 사용합니다. 공동 목표에 연결하면 모임원에게 공유되며, 연결 해제 이후에도 기존 기록은 유지됩니다. <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 처리방침</a></p>
    <p style={{color:'#64748b'}}>현재 걸음수 전송과 운동 완료 기록을 지원합니다. 아래 항목 선택은 설정 화면을 바꾸며, 단축어의 전송 항목이나 자동화를 켜고 끄지는 않습니다.</p>
    {status?.mode==='live'&&<button style={button} onClick={()=>{setPreview(!preview);setMessage('');}}>{preview?'내 연결 설정으로 돌아가기':'설정 화면 미리보기'}</button>}
    <section style={{...card,background:demo?'#fff8e7':'#f2f6ff'}} aria-label="연결 상태">
      <strong>{!status?'연결 상태 확인 중…':demo?'화면 미리보기 · 실제 연결 안 함':status.linked?'유효한 연결 키 있음':'아직 연결 키가 없습니다'}</strong>
      <p>{demo?'이 화면은 기능 소개용입니다. 건강 데이터를 읽거나 전송하지 않으며, 목표와 기록도 생성하지 않습니다.':status?.linked?'키가 있다는 뜻이며, 아이폰 자동화가 켜졌거나 건강 데이터가 수신됐다는 뜻은 아닙니다.':'본인 계정에서 연결 키를 만든 뒤 아이폰 단축어에 입력하세요.'}</p>
      {!demo&&status?.expires&&<p>키 만료: {new Date(status.expires).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})}</p>}
      {!demo&&!status&&<p role="status">{message}</p>}
    </section>
    <section style={card} aria-labelledby="metric-heading">
      <h2 id="metric-heading" style={{fontSize:20,fontWeight:700}}>1. 연동 데이터 선택</h2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:10,marginTop:16}} role="group" aria-label="연동 데이터">
        {healthMetrics.map(item=><button key={item.id} type="button" aria-pressed={metricId===item.id} onClick={()=>{setMetricId(item.id);setMessage('');}} style={{textAlign:'left',border:metricId===item.id?'2px solid #4169a5':'2px solid #e2e8f0',borderRadius:14,padding:14,background:metricId===item.id?'#f2f6ff':'#fff',color:'#17243b'}}>
          <span style={{display:'block',fontSize:12,color:item.state==='available'?'#315f96':'#64748b',marginBottom:7}}>{item.badge}</span>
          <strong style={{display:'block'}}>{item.title}</strong><span style={{fontSize:12,color:'#64748b'}}>{item.unit}</span>
        </button>)}
      </div>
      <div style={{marginTop:18}} aria-live="polite">
        <strong>{metric.title} · {metric.unit}</strong><p>{metric.description}</p>
        <p style={{color:'#64748b'}}>{metric.goalRule}</p>
        <p>{metric.trigger}</p>
        {!supported&&<p style={{background:'#f8fafc',padding:14,borderRadius:12}}>향후 확장 항목의 안내입니다. 현재는 연결·저장할 수 없고 값이 전송되지 않습니다. 지원 시 전용 데이터 수집과 목표 연결 기능이 함께 추가됩니다.</p>}
      </div>
    </section>
    {supported&&<section style={card}>
      <h2 style={{fontSize:20,fontWeight:700}}>2. {metric.title}를 반영할 목표</h2>
      {metricId==='workout'&&<>
      <label htmlFor="workout-goal">운동 완료 · 하루 최대 1회</label>
      <select id="workout-goal" disabled={demo||!status?.linked||busy} value={demo?'':goalId} onChange={e=>setGoalId(e.target.value)} style={{display:'block',width:'100%',padding:12,border:'1px solid #cbd5e1',borderRadius:10,marginTop:8}}>
        <option value="">{demo?'본인의 운동 목표 선택 · 미리보기':'연결할 개인 목표를 선택하세요'}</option>
        {!demo&&status?.goals.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      <p>기존 ‘운동’ 목표가 본인의 ‘회’ 단위 개인 목표라면 선택할 수 있습니다. 공통 목표와 km·분 단위 목표는 현재 지원하지 않습니다. 처음 연결하면 기본 운동 목표를 만듭니다.</p>
      <button style={button} disabled={demo||busy||!status?.linked||!goalId||goalId===status.goalId} onClick={()=>void act('PATCH')}>운동 목표 연결 저장</button>
      </>}
      {metricId==='steps'&&<>
      <label htmlFor="steps-goal"><strong>걸음수 저장 위치</strong></label>
      <p>{demo?'개인 목표 또는 참여 중인 공동 목표를 선택하는 화면입니다.':currentSteps?`현재 저장 위치: ${currentSteps.scope==='shared'?'공동 목표':'개인 목표'} · ${currentSteps.title} → ${status?.name}의 기록`:'연결할 목표를 확인해 주세요. 삭제되거나 참여가 해제된 목표라면 다시 선택해야 합니다.'}</p>
      <select id="steps-goal" disabled={demo||status?.mode!=='live'||busy} value={demo?'':stepsKey} onChange={e=>setStepsKey(e.target.value)} style={{display:'block',width:'100%',padding:12,border:'1px solid #cbd5e1',borderRadius:10,marginTop:8}}>
        <option value="">걸음수를 반영할 목표 선택</option>
        {!demo&&status?.stepsOptions?.map(g=><option key={destinationKey(g)} value={destinationKey(g)}>{g.scope==='shared'?'공동 목표':'개인 목표'} · {g.title}</option>)}
      </select>
      <button style={button} disabled={demo||busy||status?.mode!=='live'||!stepsKey||stepsKey===destinationKey(status?.stepsDestination)} onClick={()=>void saveSteps()}>걸음수 저장 위치 변경</button>
      <p>매일 반복하는 ‘보’ 단위 개인 목표와 참여 중인 공동 목표를 선택할 수 있습니다. 공동 목표에서도 현재 계정의 기록만 갱신합니다. 데모 시연 계정은 공동 목표 ‘하루 7,000보’에 연결해 두었습니다.</p>
      <p>기존 단축어와 연결 키는 그대로 사용합니다. 저장 위치 변경은 다음 전송부터 적용되며 이전 기록은 이동하지 않습니다. 오늘 누적값을 갱신하므로 3,000보 다음에 4,500보를 보내면 4,500보로 표시됩니다.</p>
      </>}
    </section>}
    {supported&&<section style={card}>
      <h2 style={{fontSize:20,fontWeight:700}}>3. 단축어 연결</h2>
      <p><strong>{metricId==='steps'?'걸음수 전송: 실행할 때 기기 하나를 선택합니다.':'운동 완료: 운동 종료 자동화에서 workout 입력을 전달해야 합니다. 일반 실행은 걸음수만 전송합니다.'}</strong></p>
      {demo?<p>미리보기에서는 키를 발급하지 않습니다. 로그인하거나 ‘내 연결 설정으로 돌아가기’를 누르면 실제로 연결할 수 있습니다.</p>:<p>운동과 걸음수에 같은 키를 사용합니다. 기존 키가 있으면 다시 만들 필요가 없습니다.</p>}
      {!demo&&status?.publicDemo&&<p style={{color:'#765923',background:'#fff8e7',padding:12,borderRadius:10}}>공용 데모에서도 실제 연동을 시연할 수 있습니다. 전송한 걸음수는 현재 데모 계정에 저장되어 같은 계정 사용자도 볼 수 있습니다. 새 키를 발급하면 이 계정의 이전 연결 키는 해제됩니다. 시연이 끝나면 ‘연결 해제’를 눌러 주세요.</p>}
      <button style={button} disabled={demo||busy||status?.mode!=='live'} onClick={()=>void act('POST')}>{status?.linked&&!demo?'새 연결 키 발급 · 기존 키 교체':'연결 키 만들기'}</button>
      <button style={button} disabled={demo||busy||!status?.linked} onClick={()=>void act('DELETE')}>연결 해제</button>
      {!demo&&token&&<label style={{display:'block',marginTop:16}}>개인 연결 키 · 공유하지 마세요<textarea readOnly value={token} style={{display:'block',width:'100%',padding:12,wordBreak:'break-all'}}/></label>}
      <p role="status">{message}</p>
      <p>공유용 단축어에 개인 연결 키나 특정 워치가 고정되어 있지 않습니다. 설치할 때 본인 연결 키를 입력하고 건강 데이터 접근을 허용하세요.</p>
      <a style={{...button,display:'inline-block',background:'#17243b',color:'#fff',textDecoration:'none'}} href="https://www.icloud.com/shortcuts/f180164b603f49ee8319727d2949c6f5" target="_blank" rel="noopener noreferrer">아이폰에 단축어 추가</a>
      <ol style={{listStyle:'decimal',paddingLeft:20,marginTop:16}}>
        <li>아이폰에서 설치 링크를 열고, 본인 연결 키를 입력해 단축어를 추가하세요.</li>
        <li>단축어 목록에서 카드 오른쪽 위 ▶를 눌러 실행하세요. 편집 화면에서는 기기 선택창이 뜨지 않습니다.</li>
        <li>건강 데이터 접근을 허용하고, 오늘 걸음수를 기록한 본인의 Apple Watch 또는 iPhone 하나를 선택하세요.</li>
        <li>전송 후 그룹 플래너에서 오늘 걸음수가 반영됐는지 확인하세요.</li>
      </ol>
      {demo&&<p>설치 링크는 열어볼 수 있지만, 이 미리보기 화면에서는 키를 발급하지 않습니다. 공용 데모 계정도 실제 연결 설정에서는 키 발급과 기록 전송이 가능합니다.</p>}
    </section>}
    <section style={card}>
      <h2 style={{fontSize:20,fontWeight:700}}>실행 방식과 기기 선택</h2>
      <ul style={{listStyle:'disc',paddingLeft:20}}>
        <li><strong>직접 실행:</strong> 기기를 선택하면 해당 기기의 오늘 걸음수를 전송합니다. 실행했다는 이유로 운동 완료를 기록하지 않습니다.</li>
        <li><strong>운동 종료 자동화:</strong> 아이폰에서 별도로 설정하고 단축어에 workout 입력을 전달하면 운동 완료 전송 후 걸음수 기기 선택으로 이어집니다. 걸음수 전송에는 기기를 선택하는 조작이 필요합니다.</li>
        <li><strong>정해진 시간 자동화:</strong> 아이폰에서 별도로 설정할 수 있지만, 현재 버전은 실행할 때마다 기기를 선택해야 하므로 완전한 무인 자동 전송은 아닙니다.</li>
      </ul>
      <p>공유 링크로 아이폰에 바로 추가할 수 있으며, 받는 사람이 맥에서 서명할 필요는 없습니다. 사이트 접속이나 단축어 설치만으로 자동화가 켜지지는 않습니다. 실시간 연속 동기화는 지원하지 않습니다.</p>
      <p>걸음수는 선택한 한 기기의 기록을 사용합니다. 건강 앱의 여러 기기 통합값과 다를 수 있으며, 건강 데이터 권한이나 네트워크 문제로 전송되지 않을 수 있습니다.</p>
    </section>
  </main>;
}

