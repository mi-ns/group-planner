import { env } from "@/lib/runtime";
import { memberPhotoUrl, sameOrigin } from "@/app/member-auth";
import { postDb as DB, postMember, postVisibility, visiblePost } from "@/lib/posts-server";
import { captureDemoFailure } from "@/lib/demo-record-diagnostics";

export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status });
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function GET(request: Request) {
  try {
    const member = await postMember();
    if (!member) return json({ error: "이름을 설정하면 모임 게시물을 볼 수 있어요." }, 403);
    const params = new URL(request.url).searchParams;
    const author = params.get("author") || null;
    const cursor = params.get("before")?.split("|");
    const before = cursor?.[0] ?? null, beforeId = cursor?.[1] ?? "";
    const rows = await DB.prepare(`SELECT p.id, p.user_id AS userId, m.name, m.avatar, p.body, p.photo_key AS photoKey,
      p.scope, p.goal_id AS goalId, p.goal_title AS title, p.amount, p.unit, p.date, p.created_at AS createdAt, p.updated_at AS updatedAt,
      (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.id) AS comments,
      (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id) AS cheers,
      EXISTS(SELECT 1 FROM post_reactions r WHERE r.post_id = p.id AND r.user_id = ?) AS cheered
      FROM posts p JOIN members m ON m.group_id = p.group_id AND m.user_id = p.user_id
      WHERE p.group_id = ? AND ${postVisibility} AND (? IS NULL OR p.user_id = ?) AND (? IS NULL OR p.created_at < ? OR (p.created_at = ? AND p.id < ?))
      ORDER BY p.created_at DESC, p.id DESC LIMIT 31`).bind(member.userId, member.groupId, author, author, before, before, before, beforeId).all<Record<string, unknown>>();
    const more = rows.results.length > 30, page = rows.results.slice(0, 30);
    return json({ activities: page.map(({ photoKey, ...row }) => ({ ...row, cheered: !!row.cheered, photoUrl: photoKey ? memberPhotoUrl(`/api/posts/photo?id=${row.id}${row.updatedAt ? `&v=${encodeURIComponent(String(row.updatedAt))}` : ""}`) : null })), nextCursor: more ? `${page.at(-1)?.createdAt}|${page.at(-1)?.id}` : null });
  } catch (error) {
    if (!captureDemoFailure("posts-read", error)) console.error("Posts load failed", error);
    return json({ error: "게시물을 불러오지 못했습니다." }, 503);
  }
}

export async function POST(request: Request) {
  if (!await sameOrigin(request)) return json({ error: "요청 출처를 확인해 주세요." }, 403);
  let photoKey: string | null = null;
  try {
    const member = await postMember();
    if (!member) return json({ error: "먼저 이름과 PIN을 설정해 주세요." }, 403);
    const form = await request.formData();
    const id = String(form.get("id") ?? "");
    if (!/^[a-f0-9-]{36}$/.test(id)) return json({ error: "새 게시물 창을 열어 다시 시도해 주세요." }, 400);
    const previous = await DB.prepare("SELECT group_id AS groupId, user_id AS userId FROM posts WHERE id = ?").bind(id).first<{ groupId: string; userId: string }>();
    if (previous) return previous.groupId === member.groupId && previous.userId === member.userId ? json({ ok: true, id }) : json({ error: "잘못된 게시물입니다." }, 403);
    const body = String(form.get("body") ?? "").trim(), goalId = String(form.get("goalId") ?? ""), scope = String(form.get("scope") ?? "");
    const date = String(form.get("date") ?? today()), time = String(form.get("time") ?? "");
    const file = form.get("photo");
    const parsedDate = new Date(`${date}T12:00:00Z`);
    if (body.length > 1000 || (!body && !(file instanceof File)) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today() || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return json({ error: "사진 또는 글을 입력하고 수행 날짜를 확인해 주세요." }, 400);
    let goal: { title: string; unit: string; createdAt: string; eventDate?: string; joinedAt?: string } | null = null;
    let amount: number | null = null;
    if (goalId) {
      if (!['shared', 'personal'].includes(scope)) return json({ error: "연결할 목표를 확인해 주세요." }, 400);
      goal = scope === "shared"
        ? await DB.prepare("SELECT g.title, g.unit, g.event_date AS eventDate, g.created_at AS createdAt, p.joined_at AS joinedAt FROM shared_goals g JOIN shared_participants p ON p.goal_id = g.id AND p.user_id = ? WHERE g.deleted_at IS NULL AND g.id = ? AND g.group_id = ?").bind(member.userId, goalId, member.groupId).first()
        : await DB.prepare("SELECT title, unit, created_at AS createdAt FROM goals WHERE deleted_at IS NULL AND id = ? AND group_id = ? AND user_id = ? AND visibility = 'group'").bind(goalId, member.groupId, member.userId).first();
      amount = Number(form.get("amount"));
      if (!goal || (goal.eventDate && (goal.eventDate !== date || Number(form.get("amount")) !== 1)) || (!goal.eventDate && (goal.createdAt.slice(0, 10) > date || (goal.joinedAt && goal.joinedAt.slice(0, 10) > date)))) return json({ error: "이 날짜에 기록할 수 있는 공개 목표를 선택해 주세요." }, 403);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000 || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 1e-7) return json({ error: "수행량은 소수 셋째 자리까지 입력해 주세요." }, 400);
    }
    if (file instanceof File) {
      if (file.size < 1 || file.size > 1000000 || !["image/jpeg", "image/webp"].includes(file.type)) return json({ error: "사진 파일을 확인해 주세요." }, 400);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const webp = file.type === "image/webp" && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
      const jpeg = file.type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
      if (!webp && !jpeg) return json({ error: "지원되는 사진 파일이 아닙니다." }, 400);
      photoKey = `${member.groupId}/posts/${crypto.randomUUID()}.${webp ? 'webp' : 'jpg'}`;
      await env.BUCKET!.put(photoKey, bytes, { httpMetadata: { contentType: file.type } });
    }
    const now = new Date().toISOString(), performedAt = time ? `${date}T${time}:00+09:00` : null;
    const statements = [DB.prepare("INSERT INTO posts (id, group_id, user_id, body, photo_key, scope, goal_id, goal_title, amount, unit, date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, member.groupId, member.userId, body, photoKey, goal ? scope : null, goal ? goalId : null, goal?.title ?? null, amount, goal?.unit ?? null, date, now)];
    if (goal) statements.push(scope === "shared"
      ? DB.prepare("INSERT INTO shared_checkins (goal_id, user_id, date, amount, performed_at, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(goal_id, user_id, date) DO UPDATE SET amount = excluded.amount, performed_at = excluded.performed_at").bind(goalId, member.userId, date, amount, performedAt, now)
      : DB.prepare("INSERT INTO checkins (goal_id, date, amount, performed_at, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(goal_id, date) DO UPDATE SET amount = excluded.amount, performed_at = excluded.performed_at").bind(goalId, date, amount, performedAt, now));
    await DB.batch(statements);
    return json({ ok: true, id });
  } catch (error) {
    if (photoKey) await env.BUCKET!.delete(photoKey).catch(() => {});
    if (!captureDemoFailure("posts-create", error)) console.error("Post create failed", error);
    return json({ error: "게시물을 올리지 못했습니다. 입력 내용은 유지됩니다." }, 503);
  }
}

export async function PATCH(request: Request) {
  if (!await sameOrigin(request)) return json({ error: "잘못된 요청입니다." }, 403);
  try {
    const member = await postMember(); if (!member) return json({ error: "모임 참여가 필요합니다." }, 403);
    const { id } = await request.json() as { id: string };
    if (typeof id !== "string" || !await visiblePost(id, member.groupId)) return json({ error: "게시물을 찾지 못했습니다." }, 404);
    const existing = await DB.prepare("SELECT 1 FROM post_reactions WHERE post_id = ? AND user_id = ?").bind(id, member.userId).first();
    await DB.prepare(existing ? "DELETE FROM post_reactions WHERE post_id = ? AND user_id = ?" : "INSERT OR IGNORE INTO post_reactions (post_id, user_id) VALUES (?, ?)").bind(id, member.userId).run();
    const state = await DB.prepare("SELECT COUNT(*) AS cheers, EXISTS(SELECT 1 FROM post_reactions WHERE post_id = ? AND user_id = ?) AS cheered FROM post_reactions WHERE post_id = ?").bind(id, member.userId, id).first<{ cheers: number; cheered: number }>();
    return json({ ok: true, cheers: state?.cheers ?? 0, cheered: !!state?.cheered });
  } catch (error) {
    if (!captureDemoFailure("posts-reaction", error)) console.error("Reaction failed", error);
    return json({ error: "응원을 저장하지 못했습니다." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!await sameOrigin(request)) return json({ error: "잘못된 요청입니다." }, 403);
  try {
    const member = await postMember(); if (!member) return json({ error: "모임 참여가 필요합니다." }, 403);
    const { id } = await request.json() as { id: string };
    const post = await DB.prepare("SELECT photo_key AS photoKey FROM posts WHERE id = ? AND group_id = ? AND user_id = ?").bind(id, member.groupId, member.userId).first<{ photoKey: string | null }>();
    if (!post) return json({ error: "내 게시물만 삭제할 수 있습니다." }, 403);
    await DB.prepare("UPDATE posts SET deleted_at = ? WHERE id = ? AND group_id = ? AND user_id = ? AND deleted_at IS NULL").bind(new Date().toISOString(), id, member.groupId, member.userId).run();
    return json({ ok: true });
  } catch (error) {
    if (!captureDemoFailure("posts-delete", error)) console.error("Post delete failed", error);
    return json({ error: "게시물을 삭제하지 못했습니다." }, 503);
  }
}

export async function PUT(request: Request) {
  if (!await sameOrigin(request)) return json({ error: "잘못된 요청입니다." }, 403);
  let photoKey: string | null = null;
  try {
    const member = await postMember();
    if (!member) return json({ error: "모임 참여가 필요합니다." }, 403);
    const form = await request.formData();
    const id = String(form.get("id") ?? "");
    const post = await visiblePost(id, member.groupId);
    if (!post || post.userId !== member.userId) return json({ error: "내 게시물만 수정할 수 있습니다." }, 403);
    const body = String(form.get("body") ?? "").trim();
    const file = form.get("photo");
    const removePhoto = form.get("removePhoto") === "true";
    if (body.length > 1000 || (!body && !(file instanceof File) && (removePhoto || !post.photoKey))) return json({ error: "사진 또는 글을 입력해 주세요." }, 400);
    if (file instanceof File) {
      if (file.size < 1 || file.size > 1000000 || !["image/jpeg", "image/webp"].includes(file.type)) return json({ error: "사진 파일을 확인해 주세요." }, 400);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const webp = file.type === "image/webp" && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
      const jpeg = file.type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217;
      if (!webp && !jpeg) return json({ error: "지원되는 사진 파일이 아닙니다." }, 400);
      photoKey = `${member.groupId}/posts/${crypto.randomUUID()}.${webp ? 'webp' : 'jpg'}`;
      await env.BUCKET!.put(photoKey, bytes, { httpMetadata: { contentType: file.type } });
    }

    const nextKey = photoKey || (removePhoto ? null : post.photoKey);
    const updatedAt = new Date().toISOString();
    const result = await DB.prepare("UPDATE posts SET body = ?, photo_key = ?, updated_at = ? WHERE id = ? AND group_id = ? AND user_id = ? AND deleted_at IS NULL").bind(body, nextKey, updatedAt, id, member.groupId, member.userId).run();
    if (!result.meta.changes) { if (photoKey) await env.BUCKET!.delete(photoKey); return json({ error: "게시물이 삭제되었습니다." }, 409); }
    photoKey = null;
    if (post.photoKey && post.photoKey !== nextKey) await env.BUCKET!.delete(post.photoKey).catch(error => console.error("Old photo cleanup", error));
    return json({ ok: true, body, updatedAt, photoUrl: nextKey ? memberPhotoUrl(`/api/posts/photo?id=${id}&v=${encodeURIComponent(updatedAt)}`) : null });
  } catch (error) {
    if (photoKey) await env.BUCKET!.delete(photoKey).catch(() => {});
    if (!captureDemoFailure("posts-edit", error)) console.error("Post edit failed", error);
    return json({ error: "수정하지 못했습니다. 입력 내용은 유지됩니다." }, 503);
  }
}
