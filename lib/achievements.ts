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
  const periods = new Map<string, {amount:number;target:number;period:string;date:string}>();
  for (const r of unique.values()) {
    const date = periodKey(r.date,r.period), key = `${r.scope}:${r.goalId}:${date}`;
    const p = periods.get(key) || {amount:0,target:r.target,period:r.period,date};
    p.amount += r.amount; periods.set(key,p);
  }
  const completed = [...periods.values()].filter(p => p.amount + 1e-9 >= p.target);
  const days = [...new Set(completed.filter(p => p.period === 'daily').map(p => p.date))].sort();
  let bestStreak=0, run=0, previous='';
  for (const date of days) {run=previous && shift(previous,1)===date ? run+1 : 1;bestStreak=Math.max(bestStreak,run);previous=date;}
  const daySet=new Set(days); let currentStreak=0, cursor=daySet.has(today)?today:shift(today,-1);
  while(daySet.has(cursor)){currentStreak++;cursor=shift(cursor,-1);}
  return {total:completed.length,bestStreak,currentStreak};
}
export function achievementBadges(stats: ReturnType<typeof achievementStats>) {
  return [
    ...[3,7,30].map((target,i)=>({id:`streak-${target}`,kind:'streak' as const,title:['꾸준한 시작','일주일의 습관','한 달의 꾸준함'][i],description:`일일 목표 ${target}일 연속 달성`,target,value:stats.bestStreak,unit:'일'})),
    ...[10,50,100].map((target,i)=>({id:`total-${target}`,kind:'total' as const,title:['차곡차곡','성실한 발걸음','백 번의 성취'][i],description:`목표 누적 ${target}회 완료`,target,value:stats.total,unit:'회'})),
  ].map(b=>({...b,earned:b.value>=b.target,progress:Math.min(100,Math.floor(b.value/b.target*100))}));
}
