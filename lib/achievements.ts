export type AchievementRecord = { goalId: string; scope: string; period: string; target: number; date: string; amount: number; eventDate?: string | null };
const shift = (date: string, days: number) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
function periodKey(date: string, period: string) {
  if (period === 'monthly') return date.slice(0, 7);
  if (period === 'weekly') return shift(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
  return date;
}
export function achievementStats(records: AchievementRecord[], today: string) {
  const unique = new Map<string, AchievementRecord>();
  for (const r of records) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || r.date > today || !Number.isFinite(r.amount) || r.amount < 0 || !(r.target > 0)) continue;
    if (!['daily','weekly','monthly','meeting'].includes(r.period)) continue;
    if (r.period === 'meeting' && r.date !== r.eventDate) continue;
    unique.set(`${r.scope}:${r.goalId}:${r.date}`, r);
  }
  const periods = new Map<string, {amount:number;target:number;period:string;date:string;goalKey:string;scope:string}>();
  for (const r of unique.values()) {
    const date = periodKey(r.date,r.period), key = `${r.scope}:${r.goalId}:${date}`;
    const p = periods.get(key) || {amount:0,target:r.target,period:r.period,date,goalKey:`${r.scope}:${r.goalId}`,scope:r.scope};
    p.amount += r.amount; periods.set(key,p);
  }
  const completed = [...periods.values()].filter(p => p.amount + 1e-9 >= p.target);
  const days = [...new Set(completed.filter(p => p.period === 'daily').map(p => p.date))].sort();
  let bestStreak=0, run=0, previous='';
  for (const date of days) {run=previous && shift(previous,1)===date ? run+1 : 1;bestStreak=Math.max(bestStreak,run);previous=date;}
  const daySet=new Set(days); let currentStreak=0, cursor=daySet.has(today)?today:shift(today,-1);
  while(daySet.has(cursor)){currentStreak++;cursor=shift(cursor,-1);}
  const dailyCounts = new Map<string,number>();
  for (const p of completed.filter(p=>p.period==='daily')) dailyCounts.set(p.date,(dailyCounts.get(p.date)||0)+1);
  return {total:completed.length,bestStreak,currentStreak,
    weekly:completed.filter(p=>p.period==='weekly').length,
    monthly:completed.filter(p=>p.period==='monthly').length,
    shared:completed.filter(p=>p.scope==='shared').length,
    meetings:completed.filter(p=>p.period==='meeting').length,
    variety:new Set(completed.map(p=>p.goalKey)).size,
    multi:Math.max(0,...dailyCounts.values()),days:days.length};
}
export const achievementCategories = [
  {id:'total',title:'첫걸음부터 천 번까지',description:'목표를 완료할 때마다 쌓이는 성취'},
  {id:'streak',title:'꾸준히 이어가기',description:'일일 목표를 하나 이상 달성한 날의 최장 연속 기록'},
  {id:'days',title:'다시 시작해도 괜찮아',description:'연속이 아니어도, 일일 목표를 달성한 날이 쌓여요'},
  {id:'weekly',title:'한 주의 약속',description:'주간 목표의 회차별 완료 횟수'},
  {id:'monthly',title:'한 달의 결실',description:'월간 목표의 회차별 완료 횟수'},
  {id:'shared',title:'함께라서 더 멀리',description:'공동 목표에서 내가 달성한 횟수'},
  {id:'meeting',title:'만나서 반가워',description:'내가 참석 완료한 모임 수'},
  {id:'variety',title:'새로운 도전',description:'한 번 이상 달성한 서로 다른 목표 수'},
  {id:'multi',title:'알찬 하루',description:'하루에 달성한 서로 다른 일일 목표의 최다 개수'},
] as const;
export type AchievementKind = typeof achievementCategories[number]['id'];
export function achievementBadges(stats: ReturnType<typeof achievementStats>) {
  type Tier = [number,string];
  const tiers = (kind:AchievementKind,value:number,unit:string,items:Tier[],description:(n:number)=>string) => items.map(([target,title])=>({id:`${kind}-${target}`,kind,title,description:description(target),target,value,unit}));
  return [
    ...tiers('total',stats.total,'회',[[1,'첫 번째 체크'],[5,'작은 자신감'],[10,'차곡차곡'],[25,'이제는 익숙해'],[50,'성실한 발걸음'],[100,'백 번의 성취'],[250,'쌓이는 내공'],[500,'오백 번의 실천'],[1000,'천 번의 약속']],n=>`목표 누적 ${n.toLocaleString('ko-KR')}회 완료`),
    ...tiers('streak',stats.bestStreak,'일',[[3,'꾸준한 시작'],[7,'일주일의 습관'],[14,'두 주의 리듬'],[30,'한 달의 꾸준함'],[60,'생활이 된 습관'],[100,'백 일의 기록']],n=>`일일 목표 ${n}일 연속 달성`),
    ...tiers('days',stats.days,'일',[[7,'일곱 번의 좋은 날'],[30,'서른 날의 실천'],[100,'백 일이 모였어요'],[365,'일 년치의 성취']],n=>`일일 목표를 달성한 날 누적 ${n}일`),
    ...tiers('weekly',stats.weekly,'회',[[1,'이번 주 해냈다'],[5,'한 주씩 차근차근'],[10,'주간 목표 달인'],[25,'약속을 지키는 힘']],n=>`주간 목표 ${n}회 완료`),
    ...tiers('monthly',stats.monthly,'회',[[1,'첫 달의 결실'],[3,'길게 보는 사람'],[6,'묵직한 성취'],[12,'큰 목표의 달인']],n=>`월간 목표 ${n}회 완료`),
    ...tiers('shared',stats.shared,'회',[[1,'함께 첫 성공'],[10,'든든한 동료'],[30,'우리 모임의 꾸준함'],[100,'함께 쌓은 백 번']],n=>`공동 목표에서 본인 기록 ${n}회 달성`),
    ...tiers('meeting',stats.meetings,'회',[[1,'첫 만남'],[3,'반가운 얼굴'],[10,'모임 단골'],[20,'함께 만든 추억']],n=>`모임 참석 ${n}회 완료`),
    ...tiers('variety',stats.variety,'개',[[3,'세 가지 도전'],[5,'다재다능'],[10,'도전 수집가']],n=>`서로 다른 목표 ${n}개를 한 번 이상 달성`),
    ...tiers('multi',stats.multi,'개',[[2,'두 가지 해낸 날'],[3,'오늘의 트리플'],[5,'빈틈없이 알찬 하루']],n=>`하루에 서로 다른 일일 목표 ${n}개 달성`),
  ].map(b=>({...b,earned:b.value>=b.target,progress:Math.min(100,Math.floor(b.value/b.target*100))}));
}
