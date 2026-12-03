import { env } from "@/lib/runtime";
import { getMemberSession, memberPhotoUrl, sameOrigin } from "@/app/member-auth";
import { captureDemoFailure } from "@/lib/demo-record-diagnostics";

export const dynamic = "force-dynamic";
const DB = env.DB!;
const BUCKET = env.BUCKET!;
const json = (value: unknown, status = 200) => Response.json(value, { status });
type Activity = { scope: "shared" | "personal"; goalId: string; userId: string; name: string; avatar: string | null; title: string; icon: string | null; unit: string; date: string; amount: number; performedAt: string | null; createdAt: string; photoKey: string | null };

async function registered(groupId: string, userId: string) {
  return !!(await DB.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(groupId, userId).first());
}
async function recordExists(scope: string, groupId: string, goalId: string, userId: string, date: string) {
  return scope === "shared"
    ? !!(await DB.prepare("SELECT 1 FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN shared_participants p ON p.goal_id = c.goal_id AND p.user_id = c.user_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND c.goal_id = ? AND c.user_id = ? AND c.date = ?").bind(groupId, goalId, userId, date).first())
    : !!(await DB.prepare("SELECT 1 FROM checkins c JOIN goals g ON g.id = c.goal_id WHERE g.deleted_at IS NULL AND g.group_id = ? AND g.visibility = 'group' AND c.goal_id = ? AND g.user_id = ? AND c.date = ?").bind(groupId, goalId, userId, date).first());
}

export async function GET(request: Request) {
  const member = await getMemberSession();
  if (!member || !(await registered(member.groupId, member.userId))) return json({ error: "모임에 참여한 뒤 활동을 볼 수 있습니다." }, 403);
  const limit = Math.min(50, Math.max(1, Number(new URL(request.url).searchParams.get("limit")) || 3));
  try {
    const rows = await DB.prepare(`SELECT * FROM (
      SELECT 'shared' AS scope, c.goal_id AS goalId, c.user_id AS userId, m.name, m.avatar, g.title, g.icon, g.unit, c.date, c.amount, c.performed_at AS performedAt, c.created_at AS createdAt, a.photo_key AS photoKey
      FROM shared_checkins c JOIN shared_goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = c.user_id
      LEFT JOIN activity_media a ON a.scope = 'shared' AND a.goal_id = c.goal_id AND a.user_id = c.user_id AND a.date = c.date WHERE g.deleted_at IS NULL AND g.group_id = ?
      UNION ALL
      SELECT 'personal' AS scope, c.goal_id AS goalId, g.user_id AS userId, m.name, m.avatar, g.title, g.icon, g.unit, c.date, c.amount, c.performed_at AS performedAt, c.created_at AS createdAt, a.photo_key AS photoKey
      FROM checkins c JOIN goals g ON g.id = c.goal_id JOIN members m ON m.group_id = g.group_id AND m.user_id = g.user_id
      LEFT JOIN activity_media a ON a.scope = 'personal' AND a.goal_id = c.goal_id AND a.user_id = g.user_id AND a.date = c.date WHERE g.deleted_at IS NULL AND g.group_id = ? AND g.visibility = 'group'
    ) ORDER BY createdAt DESC LIMIT ?`).bind(member.groupId, member.groupId, limit).all<Activity>();
    return json({ activities: rows.results.map(({ photoKey, ...row }) => ({ ...row, hasPhoto: !!photoKey, photoUrl: photoKey ? memberPhotoUrl(`/api/activity/photo?scope=${row.scope}&goalId=${encodeURIComponent(row.goalId)}&userId=${encodeURIComponent(row.userId)}&date=${row.date}`) : null })) });
  } catch (error) {
    if (!captureDemoFailure("activity-read", error)) console.error("Activity load failed", error);
    return json({ error: "활동을 불러오지 못했습니다." }, 503);
  }
}

export async function POST(request: Request) {
  if (!(await sameOrigin(request))) return json({ error: "요청 출처를 확인해 주세요." }, 403);
  const member = await getMemberSession();
  if (!member || !(await registered(member.groupId, member.userId))) return json({ error: "모임 참여가 필요합니다." }, 403);
  try {
    const form = await request.formData();
    const scope = String(form.get("scope") ?? ""), goalId = String(form.get("goalId") ?? ""), userId = String(form.get("userId") ?? ""), date = String(form.get("date") ?? "");
    const file = form.get("photo");
    if (!["shared", "personal"].includes(scope) || !/^[\w-]{1,100}$/.test(goalId) || userId !== member.userId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(file instanceof File) || file.size < 1 || file.size > 1_000_000 || !["image/webp", "image/jpeg"].includes(file.type)) return json({ error: "사진과 기록을 확인해 주세요." }, 400);
    if (!(await recordExists(scope, member.groupId, goalId, userId, date))) return json({ error: "먼저 공개된 목표의 기록을 저장해 주세요." }, 403);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const webp = file.type === "image/webp" && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
    const jpeg = file.type === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
    if (!webp && !jpeg) return json({ error: "이미지 파일 형식을 확인해 주세요." }, 400);
    const old = await DB.prepare("SELECT photo_key AS photoKey FROM activity_media WHERE scope = ? AND goal_id = ? AND user_id = ? AND date = ?").bind(scope, goalId, userId, date).first<{ photoKey: string }>();
    const key = `${member.groupId}/${crypto.randomUUID()}.${webp ? "webp" : "jpg"}`;
    await BUCKET.put(key, bytes, { httpMetadata: { contentType: file.type } });
    try {
      await DB.prepare("INSERT INTO activity_media (scope, goal_id, user_id, date, photo_key, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(scope, goal_id, user_id, date) DO UPDATE SET photo_key = excluded.photo_key, uploaded_by = excluded.uploaded_by, created_at = excluded.created_at").bind(scope, goalId, userId, date, key, member.userId, new Date().toISOString()).run();
    } catch (error) { await BUCKET.delete(key); throw error; }
    if (old?.photoKey) await BUCKET.delete(old.photoKey).catch(error => console.error("Old activity photo cleanup failed", error));
    return json({ ok: true });
  } catch (error) {
    if (!captureDemoFailure("activity-upload", error)) console.error("Activity upload failed", error);
    return json({ error: "사진을 저장하지 못했습니다. 다시 시도해 주세요." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!(await sameOrigin(request))) return json({ error: "요청 출처를 확인해 주세요." }, 403);
  const member = await getMemberSession();
  if (!member || !(await registered(member.groupId, member.userId))) return json({ error: "모임 참여가 필요합니다." }, 403);
  const { scope, goalId, userId, date } = await request.json() as { scope?: string; goalId?: string; userId?: string; date?: string };
  if (!["shared", "personal"].includes(scope ?? "") || !scope || !goalId || !date || userId !== member.userId || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") || !(await recordExists(scope!, member.groupId, goalId, userId, date!))) return json({ error: "사진을 지울 수 없는 기록입니다." }, 403);
  try {
    const old = await DB.prepare("SELECT photo_key AS photoKey FROM activity_media WHERE scope = ? AND goal_id = ? AND user_id = ? AND date = ?").bind(scope, goalId, userId, date).first<{ photoKey: string }>();
    await DB.prepare("DELETE FROM activity_media WHERE scope = ? AND goal_id = ? AND user_id = ? AND date = ?").bind(scope, goalId, userId, date).run();
    if (old?.photoKey) await BUCKET.delete(old.photoKey).catch(error => console.error("Activity photo cleanup failed", error));
    return json({ ok: true });
  } catch (error) {
    if (!captureDemoFailure("activity-delete", error)) console.error("Activity photo delete failed", error);
    return json({ error: "사진을 삭제하지 못했습니다." }, 503);
  }
}
