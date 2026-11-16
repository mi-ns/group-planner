'use client';
import { useState } from 'react';
export default function WatchLink() {
  const [token,setToken]=useState(''); const [message,setMessage]=useState(''); const [busy,setBusy]=useState(false);
  async function act(method:'POST'|'DELETE',test=false) {
    setBusy(true);
    try {
      const r=await fetch('/api/watch-link',{method,headers:test?{Authorization:`Bearer ${token}`}:{}});
      const data=await r.json();
      if(!r.ok) throw new Error(data.error);
      if(test) setMessage('수신 성공: 오늘의 비공개 운동 목표에 1회가 기록되었습니다. 다시 보내도 중복되지 않습니다.');
      else {setToken(data.token||'');setMessage(method==='DELETE'?'연결을 해제했습니다.':'30일 동안 사용할 연결 키를 만들었습니다.');}
    } catch(e) {setMessage(e instanceof Error?e.message:'연결에 실패했습니다.');} finally {setBusy(false);}
  }
  return <main style={{maxWidth:680,margin:'40px auto',padding:24,lineHeight:1.8}}>
    <a href="/">← 그룹 플래너</a><h1 style={{fontSize:28,fontWeight:700}}>애플워치 운동 연결 시험</h1>
    <p>운동을 끝내면 ‘오늘 운동 완료’를 하루 1회 기록하는 실험 기능입니다. 거리·심박수·건강 앱 기록은 읽지 않습니다.</p>
    <p>본인 계정으로 로그인한 뒤 연결하세요. 비공개 개인 목표가 만들어집니다. 데모방에서는 방장 계정만 연결할 수 있습니다. 공용 시연 계정 지우는 연결할 수 없습니다.</p>
    <p>기록은 로그인한 사람의 개인 목표 ‘워치 운동 완료 · 연결 시험’에 쌓입니다. 다른 모임원에게 보여주려면 목표 편집에서 공개 범위를 모임 공개로 변경하세요. 개인 연결 키는 공유하지 마세요.</p>
    <button disabled={busy} onClick={()=>act('POST')}>연결 키 만들기 · 기존 키 교체</button>{' / '}
    <button disabled={busy} onClick={()=>act('DELETE')}>연결 해제</button>
    <p role="status">{message}</p>
    {token&&<section><p>아래 키는 이 운동 목표 기록에만 쓰입니다. 공유하지 말고 아이폰 단축어에만 입력하세요. 새로고침하면 숨겨집니다.</p><textarea readOnly aria-label="운동 연결 키" value={token} style={{width:'100%'}}/><button disabled={busy} onClick={()=>act('POST',true)}>서버 수신 시험 · 오늘 1회 기록</button></section>}
    <h2 style={{fontSize:21,fontWeight:700,marginTop:24}}>아이폰에서 설정</h2>
    <ol style={{listStyle:'decimal',paddingLeft:24}}>
      <li>단축어 앱 → 자동화 → 새 자동화 → Apple Watch 운동을 선택하세요.</li>
      <li>운동 ‘종료’와 원하는 운동 종류를 선택하고 ‘즉시 실행’으로 설정하세요.</li>
      <li>‘URL’ 동작에 <code>https://group-planner-sigma.vercel.app/api/watch-link</code>를 입력하세요.</li>
      <li>‘URL 콘텐츠 가져오기’를 추가하고 방법을 POST로 설정하세요.</li>
      <li>헤더에 키 <code>Authorization</code>, 값 <code>Bearer 연결키</code>를 입력하세요. Bearer 뒤 공백 하나와 위에서 발급한 키를 넣습니다. 요청 본문은 필요 없습니다.</li>
      <li>단축어를 직접 실행해 시험한 뒤, 실제 워치 운동을 종료하고 개인 목표에서 기록을 확인하세요.</li>
    </ol>
    <p>이 시험은 종료 신호를 받는 방식입니다. 네트워크가 없으면 전송되지 않을 수 있으며 과거 운동을 복원하지 않습니다. 시험 버튼을 누른 날에는 실제 운동도 같은 하루 완료 기록으로 표시됩니다.</p>
  </main>;
}
