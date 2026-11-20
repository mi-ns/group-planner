import { createHash } from 'node:crypto';
import { env } from '@/lib/runtime';
import { stepsDestination, personalStepsId } from '@/lib/steps-destination';

export const dynamic = 'force-dynamic';
const db = env.DB;
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

export async function POST(req: Request) {
  const authorization = req.headers.get('authorization') || '';
  if (!/^Bearer [a-f0-9]{64}$/.test(authorization)) return json({ error: '연결 키를 확인하세요.' }, 401);
  const now = new Date();
  const link = await db.prepare(`SELECT l.goal_id AS goalId, l.group_id AS groupId, l.user_id AS userId
    FROM watch_links l
    JOIN members m ON m.group_id=l.group_id AND m.user_id=l.user_id
    JOIN goals g ON g.id=l.goal_id AND g.group_id=l.group_id AND g.user_id=l.user_id
    WHERE l.token_hash=? AND l.expires_at>? AND m.kicked_at IS NULL AND m.blocked_at IS NULL AND g.deleted_at IS NULL`)
    .bind(createHash('sha256').update(authorization.slice(7)).digest('hex'), now.toISOString())
    .first<{ goalId: string; groupId: string; userId: string }>();
  if (!link) return json({ error: '연결이 만료되었거나 해제되었습니다.' }, 401);

  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: 'JSON 형식으로 걸음수를 보내세요.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: '잘못된 요청입니다.' }, 400);
  const { steps, date, sampledAt } = body as Record<string, unknown>;
  if (typeof steps !== 'number' || !Number.isInteger(steps) || steps < 0 || steps > 200000)
    return json({ error: 'steps는 0~200000 사이의 정수여야 합니다.' }, 400);
  if (typeof sampledAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(sampledAt))
    return json({ error: 'sampledAt에 시간대가 포함된 ISO 8601 조회 시각을 보내세요.' }, 400);
  const sampled = new Date(sampledAt);
  if (!Number.isFinite(sampled.getTime()) || sampled.getTime() > now.getTime() + 60000 ||
      typeof date !== 'string' || date !== day(now) || date !== day(sampled))
    return json({ error: '한국 시간 기준 오늘의 걸음수와 조회 시각을 보내세요.' }, 400);

  const destination=await stepsDestination(link.groupId,link.userId);
  const goalId=destination.goalId;
  const shared = await db.prepare(`SELECT g.deleted_at AS deletedAt, g.period, g.unit,
    COALESCE(p.target_value,p.target,g.target_value,g.target) AS target, p.user_id AS participantId
    FROM shared_goals g LEFT JOIN shared_participants p ON p.goal_id=g.id AND p.user_id=?
    WHERE g.id=? AND g.group_id=?`)
    .bind(link.userId, goalId, link.groupId)
    .first<{ deletedAt: string | null; period: string; unit: string; target: number; participantId: string | null }>();
  if (destination.scope === 'shared') {
    if (!shared || shared.deletedAt || !shared.participantId || shared.period !== 'daily' || shared.unit !== '보')
      return json({ error: '연결된 공동 걸음수 목표와 참여 상태를 확인하세요.' }, 409);
    const result = await db.prepare(`INSERT INTO shared_checkins(goal_id,user_id,date,amount,performed_at,created_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(goal_id,user_id,date)
      DO UPDATE SET amount=excluded.amount, performed_at=excluded.performed_at
      WHERE excluded.performed_at > shared_checkins.performed_at OR shared_checkins.performed_at IS NULL`)
      .bind(goalId, link.userId, date, steps, sampled.toISOString(), now.toISOString()).run();
    const record = await db.prepare('SELECT amount FROM shared_checkins WHERE goal_id=? AND user_id=? AND date=?')
      .bind(goalId, link.userId, date).first<{ amount: number }>();
    return json({ ok: true, destination, date, steps: record?.amount ?? steps, target: shared.target,
      recorded: result.meta.changes > 0,
      message: result.meta.changes > 0 ? '공동 목표의 오늘 걸음수를 갱신했습니다.' : '이미 반영한 기록이거나 더 최신 기록이 있습니다.' });
  }
  if(goalId!==personalStepsId(link.groupId,link.userId)) {
    const valid=await db.prepare("SELECT id FROM goals WHERE id=? AND group_id=? AND user_id=? AND period='daily' AND unit='보' AND deleted_at IS NULL").bind(goalId,link.groupId,link.userId).first();
    if(!valid)return json({error:'연결된 개인 걸음수 목표를 확인하세요.'},409);
  }
  const result = await db.batch([
    db.prepare(`INSERT INTO goals(id,group_id,user_id,title,period,target,target_value,unit,visibility,created_at)
      VALUES(?,?,?,'하루 7,000보','daily',7000,7000,'보','private',?) ON CONFLICT(id) DO NOTHING`)
      .bind(goalId, link.groupId, link.userId, now.toISOString()),
    db.prepare(`INSERT INTO checkins(goal_id,date,amount,performed_at,created_at)
      SELECT id,?,?,?,? FROM goals WHERE id=? AND group_id=? AND user_id=? AND deleted_at IS NULL
      ON CONFLICT(goal_id,date) DO UPDATE SET amount=excluded.amount, performed_at=excluded.performed_at
      WHERE excluded.performed_at > checkins.performed_at OR checkins.performed_at IS NULL`)
      .bind(date, steps, sampled.toISOString(), now.toISOString(), goalId, link.groupId, link.userId),
  ]);
  const goal = await db.prepare('SELECT target_value AS target FROM goals WHERE id=? AND deleted_at IS NULL').bind(goalId).first<{ target: number }>();
  if (!goal) return json({ error: '걸음수 목표가 삭제되었습니다. 목표를 복원한 뒤 다시 보내세요.' }, 409);
  const record = await db.prepare('SELECT amount FROM checkins WHERE goal_id=? AND date=?').bind(goalId, date).first<{ amount: number }>();
  return json({ ok: true, destination, date, steps: record?.amount ?? steps, target: goal.target,
    recorded: result[1].meta.changes > 0,
    message: result[1].meta.changes > 0 ? '오늘 걸음수를 갱신했습니다.' : '이미 반영한 기록이거나 더 최신 기록이 있습니다.' });
}


