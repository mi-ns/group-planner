import { env } from "@/lib/runtime";
import { postMember, visiblePost } from "@/lib/posts-server";
import { captureDemoFailure } from "@/lib/demo-record-diagnostics";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const member = await postMember(); if (!member) return new Response("Forbidden", { status: 403 });
    const post = await visiblePost(new URL(request.url).searchParams.get("id") ?? "", member.groupId);
    if (!post?.photoKey) return new Response("Not found", { status: 404 });
    const photo = await env.BUCKET!.get(post.photoKey); if (!photo) return new Response("Not found", { status: 404 });
    return new Response(photo.body, { headers: { "Content-Type": photo.httpMetadata?.contentType || "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    if (!captureDemoFailure("posts-photo-read", error)) console.error("Post photo failed", error);
    return new Response("Unavailable", { status: 503 });
  }
}
