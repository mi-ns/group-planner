import { createHash, randomBytes } from 'node:crypto';
import { env } from '@/lib/runtime';
import { getMemberSession, sameOrigin } from '@/app/member-auth';
import { stepsDestination, stepsOptions, personalStepsId } from '@/lib/steps-destination';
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
  const member = await db.prepare('SELECT blocked_at FROM members WHERE group_id=? AND user_id=? AND kicked_at IS NULL').bind(m.groupId,m.userId).first<{blocked_at:string|null}>();
  if (!member || member.blocked_at) return json({error:'현재 참여 중인 계정만 연결할 수 있습니다.'},403);
  const existing = await db.prepare('SELECT goal_id AS goalId FROM watch_links WHERE group_id=? AND user_id=?').bind(m.groupId,m.userId).first<{goalId:string}>();
  const id = existing?.goalId || `watch-${hash(m.groupId+':'+m.userId).slice(0,32)}`;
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

export async function GET() {
  const m = await getMemberSession();
  if (!m) return json({mode:'preview',reason:'로그인 전 미리보기',linked:false,goals:[]});
  const group = await db.prepare('SELECT invite_code, owner_id FROM groups WHERE id=?').bind(m.groupId).first<{invite_code:string;owner_id:string}>();
  const member = await db.prepare('SELECT blocked_at FROM members WHERE group_id=? AND user_id=? AND kicked_at IS NULL').bind(m.groupId,m.userId).first<{blocked_at:string|null}>();
  if (!group || !member || member.blocked_at)
    return json({mode:'preview',reason:'공용 데모 · 화면 미리보기',linked:false,goals:[]});
  const link = await db.prepare('SELECT goal_id AS goalId, expires_at AS expires FROM watch_links WHERE group_id=? AND user_id=? AND expires_at>?').bind(m.groupId,m.userId,new Date().toISOString()).first<{goalId:string;expires:string}>();
  const goals = await db.prepare("SELECT id,title FROM goals WHERE group_id=? AND user_id=? AND unit='회' AND deleted_at IS NULL ORDER BY created_at").bind(m.groupId,m.userId).all<{id:string;title:string}>();
  const destination=await stepsDestination(m.groupId,m.userId);
  const destinations=await stepsOptions(m.groupId,m.userId);
  return json({stepsDestination:destination,stepsOptions:destinations,mode:'live',publicDemo:group.invite_code==='DEMOABCD',name:m.name,linked:!!link,goalId:link?.goalId,expires:link?.expires,goals:goals.results});
}
export async function PATCH(req: Request) {
  if (!await sameOrigin(req)) return json({error:'잘못된 출처입니다.'},403);
  const m = await getMemberSession();
  if (!m) return json({error:'로그인이 필요합니다.'},401);
  const group = await db.prepare('SELECT invite_code,owner_id FROM groups WHERE id=?').bind(m.groupId).first<{invite_code:string;owner_id:string}>();
  if (!group) return json({error:'모임을 찾을 수 없습니다.'},403);
  let body: {goalId?:unknown;kind?:unknown;scope?:unknown};
  try { body=await req.json(); } catch { return json({error:'잘못된 요청입니다.'},400); }
  if(body?.kind==='steps') {
    if(typeof body.goalId!=='string'||(body.scope!=='personal'&&body.scope!=='shared'))return json({error:'걸음수를 반영할 목표를 선택하세요.'},400);
    const member=await db.prepare('SELECT user_id FROM members WHERE group_id=? AND user_id=? AND blocked_at IS NULL AND kicked_at IS NULL').bind(m.groupId,m.userId).first();
    if(!member)return json({error:'현재 참여 중인 계정만 설정할 수 있습니다.'},403);
    const options=await stepsOptions(m.groupId,m.userId);
    if(!options.some(g=>g.goalId===body.goalId&&g.scope===body.scope))return json({error:'본인의 개인 목표 또는 참여 중인 공동 걸음수 목표만 선택할 수 있습니다.'},400);
    const now=new Date().toISOString();
    const statements=[];
    if(body.scope==='personal'&&body.goalId===personalStepsId(m.groupId,m.userId)) {
      statements.push(db.prepare("INSERT INTO goals(id,group_id,user_id,title,period,target,target_value,unit,visibility,created_at) VALUES(?,?,?,'하루 7,000보','daily',7000,7000,'보','private',?) ON CONFLICT(id) DO UPDATE SET deleted_at=NULL").bind(body.goalId,m.groupId,m.userId,now));
    }
    statements.push(db.prepare('INSERT INTO steps_destinations(group_id,user_id,scope,goal_id) VALUES(?,?,?,?) ON CONFLICT(group_id,user_id) DO UPDATE SET scope=excluded.scope,goal_id=excluded.goal_id').bind(m.groupId,m.userId,body.scope,body.goalId));
    await db.batch(statements);
    return json({ok:true});
  }
  if (!body || typeof body.goalId!=='string') return json({error:'운동 목표를 선택하세요.'},400);
  const goal = await db.prepare("SELECT g.id FROM goals g JOIN members m ON m.group_id=g.group_id AND m.user_id=g.user_id WHERE g.id=? AND g.group_id=? AND g.user_id=? AND g.unit='회' AND g.deleted_at IS NULL AND m.blocked_at IS NULL AND m.kicked_at IS NULL").bind(body.goalId,m.groupId,m.userId).first<{id:string}>();
  if (!goal) return json({error:'본인의 회 단위 개인 목표만 연결할 수 있습니다.'},400);
  const result=await db.prepare('UPDATE watch_links SET goal_id=? WHERE group_id=? AND user_id=? AND expires_at>?').bind(goal.id,m.groupId,m.userId,new Date().toISOString()).run();
  if (!result.meta.changes) return json({error:'먼저 유효한 연결 키를 만드세요.'},409);
  return json({ok:true});
}

