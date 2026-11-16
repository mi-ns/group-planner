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
    <a href="/">← 그룹 플래너</a><h1 style={{fontSize:28,fontWeight:700}}>애플워치 운동·걸음수 연결</h1>
    <p>운동을 끝내면 ‘오늘 운동 완료’를 하루 1회 기록하는 실험 기능입니다. 걸음수는 별도 단축어로 전송한 값만 기록하며, 웹사이트가 건강 앱을 직접 읽지는 않습니다.</p>
    <p>본인 계정으로 로그인한 뒤 연결하세요. 비공개 개인 목표가 만들어집니다. 데모방에서는 방장 계정만 연결할 수 있습니다. 공용 시연 계정 지우는 연결할 수 없습니다.</p>
    <p>기록은 로그인한 사람의 개인 목표 ‘워치 운동 완료 · 연결 시험’에 쌓입니다. 다른 모임원에게 보여주려면 목표 편집에서 공개 범위를 모임 공개로 변경하세요. 개인 연결 키는 공유하지 마세요.</p>
    <button disabled={busy} onClick={()=>act('POST')}>연결 키 만들기 · 기존 키 교체</button>{' / '}
    <button disabled={busy} onClick={()=>act('DELETE')}>연결 해제</button>
    <p role="status">{message}</p>
    {token&&<section><p>아래 키는 본인의 운동 완료와 걸음수 기록에만 쓰입니다. 공유하지 말고 아이폰 단축어에만 입력하세요. 새로고침하면 숨겨집니다.</p><textarea readOnly aria-label="운동 연결 키" value={token} style={{width:'100%'}}/><button disabled={busy} onClick={()=>act('POST',true)}>서버 수신 시험 · 오늘 1회 기록</button></section>}
    <section style={{marginTop:28,padding:20,border:'1px solid #ddd',borderRadius:16}}>
      <h2 style={{fontSize:21,fontWeight:700}}>하루 7,000보 연결</h2>
      <p>기존 연결 키를 그대로 사용하세요. 첫 걸음수 전송 시 비공개 개인 목표 ‘하루 7,000보’가 만들어집니다. 같은 날 다시 보내면 최신 누적값으로 교체하며 더하지 않습니다. 목표를 삭제하면 전송이 중단됩니다.</p>
      <p>아래 프롬프트를 아이폰 단축어 생성 화면에 붙여 넣으세요. 기존 운동 단축어와 별도로 만들고, 연결 키는 아이폰에서 직접 입력하세요.</p>
      <textarea readOnly aria-label="걸음수 단축어 생성 프롬프트" value={"아이폰에서 수동 실행할 ‘그룹 플래너 걸음수 기록’ 단축어를 만들어줘. 기존 운동 완료 단축어는 변경하지 마.\n1. 맨 위 텍스트 동작에 ‘여기에_기존_연결키_입력’을 넣어줘. 실제 키는 내가 직접 입력할게.\n2. 실행 시작 시 현재 시각을 한 번 저장하고 sampledAt으로 사용할 ISO 8601 문자열(시간대 포함)을 만들어줘. 같은 시각의 한국 시간(Asia/Seoul) 날짜를 yyyy-MM-dd로 만들어 date에 저장해줘.\n3. 건강 앱에서 한국 시간 오늘 0시부터 저장한 현재 시각까지의 걸음수 샘플을 모두 찾아줘. 샘플 개수 제한은 해제하고, 현재 사용하는 Apple Watch 한 기기를 출처로 선택하게 해줘. 아이폰과 다른 워치의 샘플을 함께 더하지 마. 출처 선택이 지원되지 않으면 진행하지 말고 안내해줘.\n4. 찾은 샘플의 걸음수 값을 합산해서 정수 steps로 만들어줘. 샘플 개수를 세면 안 돼. 건강 데이터 접근이 거부되거나 샘플이 없으면 전송하지 말고 안내 후 종료해줘.\n5. URL https://group-planner-sigma.vercel.app/api/watch-link/steps 에 POST 요청을 보내줘. Authorization 헤더 값은 ‘Bearer ’ 뒤에 첫 텍스트 동작의 연결키 변수를 붙여줘.\n6. 요청 본문은 JSON이고 steps는 숫자 변수, date는 날짜 문자열 변수, sampledAt은 ISO 8601 시각 문자열 변수로 넣어줘. 변수 이름을 글자로 보내면 안 돼.\n7. 응답의 ok가 불리언 참(Yes)이면 응답 steps와 target을 사용해 ‘오늘 걸음수: [steps] / [target]보’ 알림을 보여줘. 실패하면 응답 error를 보여줘.\n자동화는 아직 만들지 말고 수동 실행으로 시험할 수 있게 해줘."} rows={12} style={{width:'100%',padding:12,border:'1px solid #ddd',borderRadius:8}} />
      <p>현재 워치 한 기기의 기록을 합산하는 시험입니다. 여러 기기를 통합하는 건강 앱의 표시값과 다를 수 있습니다. 첫 실행에서는 건강 데이터 접근을 허용하고, 기록이 반영되는지 확인하세요. 아직 주기적으로 자동 갱신되지는 않습니다.</p>
      <p>공유하려면 개인 목표의 제목을 눌러 공개 범위를 ‘모임 공개’로 변경하세요. 연결 키는 공유하지 마세요.</p>
    </section>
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
