import { env } from "@/lib/runtime";
import { getMemberSession } from "@/app/member-auth";
import { postVisibility } from "./post-visibility";

export const postDb = env.DB!;
export { postVisibility };
export async function postMember() {
  const member = await getMemberSession();
  if (!member || !await postDb.prepare("SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(member.groupId, member.userId).first()) return null;
  return member;
}
export async function visiblePost(id: string, groupId: string) {
  return postDb.prepare(`SELECT p.id, p.user_id AS userId, p.photo_key AS photoKey FROM posts p WHERE p.id = ? AND p.group_id = ? AND ${postVisibility}`).bind(id, groupId).first<{ id: string; userId: string; photoKey: string | null }>();
}
