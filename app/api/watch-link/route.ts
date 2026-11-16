import { createHash, randomBytes } from 'node:crypto';
import { env } from '@/lib/runtime';
import { getMemberSession, sameOrigin } from '@/app/member-auth';
export const dynamic = 'force-dynamic';
const db = env.DB;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });
export async function DELETE(req: Request) {
  if (!await sameOrigin(req)) return json({error:'잘못된 출처입니다.'},403);
  const m = await getMemberSession();
  if (!m) return json({error:'로그인이 필요합니다.'},401);
  await db.prepare('DELETE FROM watch_links WHERE group_id=? AND user_id=?').bind(m.groupId,m.userId).run();
  return json({ok:true});
}
export async function POST(req: Request) {
  const authorization = req.headers.get('authorization');
  if (authorization) {
    if (!/^Bearer [a-f0-9]{64}$/.test(authorization)) return json({error:'연결 키를 확인하세요.'},401);
    const tokenHash = hash(authorization.slice(7));
    const now = new Date();
    const link = await db.prepare(`SELECT l.goal_id AS goalId FROM watch_links l JOIN members m ON m.group_id=l.group_id AND m.user_id=l.user_id JOIN goals g ON g.id=l.goal_id AND g.group_id=l.group_id AND g.user_id=l.user_id WHERE l.token_hash=? AND l.expires_at>? AND m.kicked_at IS NULL AND m.blocked_at IS NULL AND g.deleted_at IS NULL`).bind(tokenHash,now.toISOString()).first<{goalId:string}>();
    if (!link) return json({error:'연결이 만료되었거나 해제되었습니다.'},401);
    // Once per Korean calendar day: retries and multiple workouts cannot inflate this trial goal.
    const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const result = await db.prepare(`INSERT INTO checkins(goal_id,date,amount,performed_at,created_at) VALUES(?,?,1,?,?) ON CONFLICT(goal_id,date) DO NOTHING`).bind(link.goalId,date,now.toISOString(),now.toISOString()).run();
    return json({ok:true,date,recorded:result.meta.changes>0,message:'오늘 운동 완료 기록을 확인했습니다.'});
  }
  if (!await sameOrigin(req)) return json({error:'잘못된 출처입니다.'},403);
  const m = await getMemberSession();
  if (!m) return json({error:'먼저 본인 계정으로 로그인하세요.'},401);
  const group = await db.prepare('SELECT invite_code, owner_id FROM groups WHERE id=?').bind(m.groupId).first<{invite_code:string;owner_id:string}>();
  if (!group) return json({error:'모임을 찾을 수 없습니다.'},403);
  if (group.invite_code==='DEMOABCD' && group.owner_id!==m.userId) return json({error:'데모방에서는 방장 계정만 워치를 연결할 수 있습니다. 민서 계정으로 로그인하세요.'},403);
  const id = `watch-${hash(m.groupId+':'+m.userId).slice(0,32)}`;
  const now = new Date().toISOString();
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now()+30*86400000).toISOString();
  await db.batch([
    db.prepare(`INSERT INTO goals(id,group_id,user_id,title,period,target,target_value,unit,visibility,created_at) VALUES(?,?,?,'워치 운동 완료 · 연결 시험','daily',1,1,'회','private',?) ON CONFLICT(id) DO UPDATE SET deleted_at=NULL`).bind(id,m.groupId,m.userId,now),
    db.prepare('DELETE FROM watch_links WHERE group_id=? AND user_id=?').bind(m.groupId,m.userId),
    db.prepare('INSERT INTO watch_links VALUES(?,?,?,?,?)').bind(hash(token),m.groupId,m.userId,id,expires),
  ]);
  return json({token,expires});
}
