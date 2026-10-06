import { env } from "@/lib/runtime";
import { getMemberSession } from "@/app/member-auth";

export const postDb = env.DB!;
// Every feed, photo and reaction read uses the same visibility rule.
export const postVisibility = `(p.deleted_at IS NULL AND (p.goal_id IS NULL OR
  (p.scope = 'shared' AND EXISTS (SELECT 1 FROM shared_goals g WHERE g.deleted_at IS NULL AND g.id = p.goal_id AND g.group_id = p.group_id)) OR
  (p.scope = 'personal' AND EXISTS (SELECT 1 FROM goals g WHERE g.deleted_at IS NULL AND g.id = p.goal_id AND g.group_id = p.group_id AND g.user_id = p.user_id AND g.visibility = 'group'))))`;
export async function postMember() {
  const member = await getMemberSession();
  if (!member || !await postDb.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(member.groupId, member.userId).first()) return null;
  return member;
}
export async function visiblePost(id: string, groupId: string) {
  return postDb.prepare(`SELECT p.id, p.user_id AS userId, p.photo_key AS photoKey FROM posts p WHERE p.id = ? AND p.group_id = ? AND ${postVisibility}`).bind(id, groupId).first<{ id: string; userId: string; photoKey: string | null }>();
}
