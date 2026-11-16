'use client';
import { useEffect, useState } from 'react';
type Status = { mode:'preview'|'live'; reason?:string; name?:string; linked:boolean; goalId?:string; expires?:string; goals:{id:string;title:string}[] };
export default function WatchLink() {
  const [status,setStatus]=useState<Status|null>(null);
  const [preview,setPreview]=useState(false);
  const [token,setToken]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [goalId,setGoalId]=useState('');
  async function refresh() {
    const r=await fetch('/api/watch-link',{cache:'no-store'});
    if(!r.ok) throw Error('연결 상태를 불러오지 못했습니다.');
    const s:Status=await r.json(); setStatus(s); setGoalId(s.goalId||'');
  }
  useEffect(()=>{let active=true;
    fetch('/api/watch-link',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then((s:Status)=>{if(active){setStatus(s);setGoalId(s.goalId||'');}}).catch(()=>{if(active)setMessage('상태를 불러오지 못했습니다. 새로고침해 주세요.');});
    return()=>{active=false;};
  },[]);
  const demo=preview||status?.mode==='preview';
  async function act(method:'POST'|'DELETE'|'PATCH') {
    if(demo||status?.mode!=='live')return;
    setBusy(true);setMessage('');
    try {
      const r=await fetch('/api/watch-link',{method,headers:method==='PATCH'?{'Content-Type':'application/json'}:{},...(method==='PATCH'?{body:JSON.stringify({goalId})}:{})});
      const data=await r.json();if(!r.ok)throw Error(data.error||'처리하지 못했습니다.');
      if(method==='POST'){setToken(data.token);setMessage('새 연결 키를 발급했습니다. 단축어에 입력하세요. 기존 키는 더 이상 사용할 수 없습니다.');}
      if(method==='DELETE'){setToken('');setMessage('연결을 해제했습니다. 저장된 목표와 기록은 유지됩니다.');}
      if(method==='PATCH')setMessage('앞으로 전송할 운동 목표를 변경했습니다. 기존 기록은 이동하지 않습니다.');
      await refresh();
    }catch(e){setMessage(e instanceof Error?e.message:'처리하지 못했습니다.');}finally{setBusy(false);}
  }
  const card={background:'#fff',border:'1px solid #e2e8f0',borderRadius:20,padding:24,marginTop:18};
  const button={padding:'10px 15px',border:'1px solid #cbd5e1',borderRadius:10,marginRight:8,marginTop:8};
  return <main style={{maxWidth:760,margin:'32px auto',padding:'0 20px 48px',lineHeight:1.75,color:'#17243b'}}>
    <a href="/">← 그룹 플래너</a>
    <h1 style={{fontSize:30,fontWeight:750,marginTop:24}}>운동·걸음수 연결</h1>
    <p>하나의 아이폰 단축어로 운동 완료와 오늘 걸음수를 기록합니다.</p>
    <p style={{color:'#64748b'}}>단축어 통합본은 기기 검증 중입니다. 검증된 iCloud 설치 링크는 아직 제공되지 않습니다.</p>
    {status?.mode==='live'&&<button style={button} onClick={()=>{setPreview(!preview);setMessage('');}}>{preview?'내 연결 설정으로 돌아가기':'데모 화면 미리보기'}</button>}
    <section style={{...card,background:demo?'#fff8e7':'#f2f6ff'}} aria-label="연결 상태">
      <strong>{!status?'연결 상태 확인 중…':demo?'화면 미리보기 · 실제 연결 안 함':status.linked?'유효한 연결 키 있음':'아직 연결 키가 없습니다'}</strong>
      <p>{demo?'이 화면은 기능 소개용입니다. 건강 데이터를 읽거나 전송하지 않으며, 목표와 기록도 생성하지 않습니다.':status?.linked?'키가 있다는 뜻이며, 아이폰 자동화가 켜졌거나 건강 데이터가 수신됐다는 뜻은 아닙니다.':'본인 계정에서 연결 키를 만든 뒤 아이폰 단축어에 입력하세요.'}</p>
      {!demo&&status?.expires&&<p>키 만료: {new Date(status.expires).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})}</p>}
      {!demo&&!status&&<p role="status">{message}</p>}
    </section>
    <section style={card}>
      <h2 style={{fontSize:20,fontWeight:700}}>1. 기록할 목표</h2>
      <label htmlFor="workout-goal">운동 완료 · 하루 최대 1회</label>
      <select id="workout-goal" disabled={demo||!status?.linked||busy} value={demo?'':goalId} onChange={e=>setGoalId(e.target.value)} style={{display:'block',width:'100%',padding:12,border:'1px solid #cbd5e1',borderRadius:10,marginTop:8}}>
        <option value="">{demo?'본인의 운동 목표 선택 · 미리보기':'연결할 개인 목표를 선택하세요'}</option>
        {!demo&&status?.goals.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      <p>기존 ‘운동’ 목표가 본인의 ‘회’ 단위 개인 목표라면 선택할 수 있습니다. 공통 목표와 km·분 단위 목표는 현재 지원하지 않습니다. 처음 연결하면 기본 운동 목표를 만듭니다.</p>
      <button style={button} disabled={demo||busy||!status?.linked||!goalId||goalId===status.goalId} onClick={()=>void act('PATCH')}>운동 목표 연결 저장</button>
      <hr style={{margin:'20px 0',borderColor:'#e2e8f0'}}/>
      <strong>걸음수 · 하루 7,000보</strong>
      <p>첫 실제 전송 때 비공개 개인 목표가 생성됩니다. 오늘 누적값으로 갱신하며 같은 값을 다시 더하지 않습니다. 예를 들어 3,000보 다음에 4,500보를 보내면 4,500보로 표시됩니다. 이 숫자는 설명용 예시입니다.</p>
    </section>
    <section style={card}>
      <h2 style={{fontSize:20,fontWeight:700}}>2. 내 아이폰 연결</h2>
      {demo?<p>공용 데모에서는 연결 키를 발급하지 않습니다. 실제 연결은 개인 계정 또는 데모방 방장 계정에서 가능합니다.</p>:<p>운동과 걸음수에 같은 키를 사용합니다. 기존 키가 있으면 다시 만들 필요가 없습니다.</p>}
      <button style={button} disabled={demo||busy||status?.mode!=='live'} onClick={()=>void act('POST')}>{status?.linked&&!demo?'새 연결 키 발급 · 기존 키 교체':'연결 키 만들기'}</button>
      <button style={button} disabled={demo||busy||!status?.linked} onClick={()=>void act('DELETE')}>연결 해제</button>
      {!demo&&token&&<label style={{display:'block',marginTop:16}}>개인 연결 키 · 공유하지 마세요<textarea readOnly value={token} style={{display:'block',width:'100%',padding:12,wordBreak:'break-all'}}/></label>}
      <p role="status">{message}</p>
      <p>공유용 단축어에는 개인 키와 작성자의 워치를 고정하지 않습니다. 설치자는 자신의 키와 기록 출처를 설정해야 합니다.</p>
      <button style={button} disabled>통합 단축어 설치 링크 · 준비 중</button>
    </section>
    <section style={card}>
      <h2 style={{fontSize:20,fontWeight:700}}>3. 언제 기록되나요?</h2>
      <ul style={{listStyle:'disc',paddingLeft:20}}>
        <li><strong>직접 실행:</strong> 오늘 걸음수를 전송합니다. 실행했다는 이유로 운동 완료를 기록하지 않습니다.</li>
        <li><strong>운동 종료 자동화:</strong> 아이폰에서 별도로 설정한 뒤, 통합 단축어에 workout 입력을 전달하면 운동 완료와 걸음수를 순서대로 전송하도록 구성합니다.</li>
        <li><strong>정해진 시간 자동화:</strong> 아이폰에서 시간 자동화를 별도로 설정하고 입력 없이 실행하면 걸음수만 갱신할 수 있습니다.</li>
      </ul>
      <p>사이트 접속이나 단축어 설치만으로 자동화가 켜지지는 않습니다. 현재 통합본은 맥 서명과 실제 아이폰 시험이 필요합니다. 실시간 연속 동기화는 지원하지 않습니다.</p>
      <p>걸음수는 선택한 한 기기의 기록을 사용합니다. 건강 앱의 여러 기기 통합값과 다를 수 있으며, 건강 데이터 권한이나 네트워크 문제로 전송되지 않을 수 있습니다.</p>
    </section>
  </main>;
}
