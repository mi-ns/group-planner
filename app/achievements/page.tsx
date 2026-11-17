import { Flame, Medal, LockKeyhole, ArrowLeft, Check } from 'lucide-react';
import { getMemberSession } from '@/app/member-auth';
import { env } from '@/lib/runtime';
import { achievementStats, achievementBadges, type AchievementRecord } from '@/lib/achievements';
import SiteMenu from '@/components/site-menu';
import styles from './achievements.module.css';
export const dynamic = 'force-dynamic';
export default async function AchievementsPage() {
  const user=await getMemberSession();
  if(!user) return <main className={styles.page}><a href="/">← 그룹 플래너</a><h1>나의 업적</h1><p>모임 계정으로 연결하면 내 기록으로 쌓은 업적을 볼 수 있습니다.</p><a className={styles.link} href="/">계정 연결하기</a></main>;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let records: AchievementRecord[];
  try {
    const [personal,shared]=await Promise.all([
      env.DB.prepare(`SELECT g.id AS goalId,'personal' AS scope,g.period,COALESCE(g.target_value,g.target) AS target,c.date,c.amount
        FROM goals g JOIN checkins c ON c.goal_id=g.id
        WHERE g.group_id=? AND g.user_id=? AND g.deleted_at IS NULL AND c.date<=?`).bind(user.groupId,user.userId,today).all<AchievementRecord>(),
      env.DB.prepare(`SELECT g.id AS goalId,'shared' AS scope,g.period,g.event_date AS eventDate,
        COALESCE(p.target_value,p.target,g.target_value,g.target) AS target,c.date,c.amount
        FROM shared_goals g JOIN shared_participants p ON p.goal_id=g.id AND p.user_id=?
        JOIN shared_checkins c ON c.goal_id=g.id AND c.user_id=p.user_id
        WHERE g.group_id=? AND g.deleted_at IS NULL AND c.date<=?`).bind(user.userId,user.groupId,today).all<AchievementRecord>()
    ]);records=[...personal.results,...shared.results];
  } catch {return <main className={styles.page}><a href="/">← 그룹 플래너</a><h1>나의 업적</h1><p role="alert">기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p><a className={styles.link} href="/achievements">다시 불러오기</a></main>;}
  const stats=achievementStats(records,today),badges=achievementBadges(stats),earned=badges.filter(b=>b.earned).length;
  return <main className={styles.page}>
    <header className={styles.header}><a href="/" className={styles.back}><ArrowLeft size={16}/>목표 현황</a><SiteMenu current="achievements"/></header>
    <div className={styles.heading}><span>MY ACHIEVEMENTS</span><h1>나의 업적</h1><p>{user.name}님의 작은 실천이 모여 만든 기록이에요.</p></div>
    <section className={styles.summary} aria-label="내 달성 요약">
      <div><span>획득한 업적</span><strong>{earned}<small> / {badges.length}</small></strong></div>
      <div><span>현재 연속 달성</span><strong>{stats.currentStreak}<small>일</small></strong></div>
      <div><span>누적 완료</span><strong>{stats.total}<small>회</small></strong></div>
    </section>
    {stats.total===0&&<p className={styles.empty}>첫 목표를 달성하면 업적을 향한 기록이 시작됩니다. 조금씩 쌓아가 보세요.</p>}
    {(['streak','total'] as const).map(kind=><section key={kind} className={styles.section}>
      <div className={styles.sectionHeading}><h2>{kind==='streak'?'꾸준히 이어가기':'차곡차곡 쌓기'}</h2><span>{kind==='streak'?`최장 ${stats.bestStreak}일 연속`:`총 ${stats.total}회 완료`}</span></div>
      <div className={styles.grid}>{badges.filter(b=>b.kind===kind).map(b=>{const Icon=kind==='streak'?Flame:Medal;return <article key={b.id} className={`${styles.card} ${b.earned?styles.earned:styles.locked}`}>
        <div className={styles.cardTop}><span className={styles.emblem}><Icon size={27} strokeWidth={1.6}/></span><span className={styles.state}>{b.earned?<><Check size={12}/>획득</>:<><LockKeyhole size={11}/>도전 중</>}</span></div>
        <h3>{b.title}</h3><p>{b.description}</p>
        <div className={styles.progress} role="progressbar" aria-label={b.description} aria-valuemin={0} aria-valuemax={b.target} aria-valuenow={Math.min(b.value,b.target)}><span style={{width:`${b.progress}%`}}/></div>
        <div className={styles.progressText}><span>{Math.min(b.value,b.target)} / {b.target}{b.unit}</span><span>{b.earned?'달성했어요':`${b.target-b.value}${b.unit} 더 도전`}</span></div>
      </article>})}</div>
    </section>)}
    <details className={styles.rules}><summary>업적은 어떻게 계산하나요?</summary><ul>
      <li>현재 모임에서 본인이 참여한 공동 목표와 개인 목표의 저장된 기록으로 계산합니다.</li>
      <li>연속 달성은 일일 목표를 하나 이상 완료한 날이 이어진 최장 기록입니다. 오늘 아직 달성하지 않았어도 어제까지의 연속 기록은 유지됩니다.</li>
      <li>누적 완료는 목표별·회차별 1회입니다. 주간은 월요일부터, 월간은 매월 1일부터 합산하며 모임 참석도 1회로 셉니다.</li>
      <li>같은 날 걸음수를 여러 번 전송해도 중복 집계하지 않습니다. 기록이나 목표량을 수정하면 업적도 다시 계산되며 삭제된 목표는 제외합니다.</li>
      <li>데모 계정은 예시로 저장된 기록도 집계됩니다. 시간 기준은 한국 시간입니다.</li>
    </ul></details>
  </main>;
}
