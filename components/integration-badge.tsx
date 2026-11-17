import { Link2 } from 'lucide-react';
export default function IntegrationBadge() {
  return <span className="steps-link-badge" role="img" aria-label="연동 완료" title="연동 완료 · 단축어 실행 후 선택한 기기의 걸음수가 반영됩니다." style={{position:'absolute',right:'3%',top:'0%',width:'20%',height:'20%',minWidth:11,minHeight:11,maxWidth:16,maxHeight:16,borderRadius:'50%',background:'#0071e3',boxShadow:'0 0 0 1.5px #fff',display:'grid',placeItems:'center',zIndex:3}}><Link2 style={{width:'78%',height:'78%',color:'#fff'}} strokeWidth={2.2} aria-hidden="true"/></span>;
}
