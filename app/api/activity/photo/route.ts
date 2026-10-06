import { env } from "@/lib/runtime";
import { getMemberSession } from "@/app/member-auth";

export const dynamic = "force-dynamic";
const DB = env.DB!;
export async function GET(request: Request) {
  const member = await getMemberSession();
  if (!member || !(await DB.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(member.groupId, member.userId).first())) return new Response("Forbidden", { status: 403 });
  const params = new URL(request.url).searchParams;
  const scope = params.get("scope"), goalId = params.get("goalId"), userId = params.get("userId"), date = params.get("date");
  if (!["shared", "personal"].includes(scope ?? "") || !goalId || !userId || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return new Response("Bad request", { status: 400 });
  const query = scope === "shared"
    ? "SELECT a.photo_key AS photoKey FROM activity_media a JOIN shared_goals g ON g.id = a.goal_id JOIN shared_checkins c ON c.goal_id = a.goal_id AND c.user_id = a.user_id AND c.date = a.date WHERE a.scope = 'shared' AND g.deleted_at IS NULL AND g.group_id = ? AND a.goal_id = ? AND a.user_id = ? AND a.date = ?"
    : "SELECT a.photo_key AS photoKey FROM activity_media a JOIN goals g ON g.id = a.goal_id JOIN checkins c ON c.goal_id = a.goal_id AND c.date = a.date WHERE a.scope = 'personal' AND g.deleted_at IS NULL AND g.group_id = ? AND g.visibility = 'group' AND a.goal_id = ? AND a.user_id = ? AND a.date = ?";
  const media = await DB.prepare(query).bind(member.groupId, goalId, userId, date).first<{ photoKey: string }>();
  if (!media) return new Response("Not found", { status: 404 });
  const object = await env.BUCKET!.get(media.photoKey);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, { headers: { "Content-Type": object.httpMetadata?.contentType || "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
