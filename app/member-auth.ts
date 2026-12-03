import { env } from "@/lib/runtime";
import { withDemoTab } from "@/lib/demo-tab";
import { DEMO_BOARD_HEADER } from "@/lib/planner-path";
import { cookies, headers } from "next/headers";
import { AsyncLocalStorage } from "node:async_hooks";

const COOKIE = "harumate_session";
const SESSION_DAYS = 30;
const DB = env.DB!;

export type MemberSession = { groupId: string; userId: string; name: string };
type PublicDemoContext = { member: MemberSession; approvedRequest?: Request; tabId: string | null };
const publicDemoSession = new AsyncLocalStorage<PublicDemoContext>();

// Only the /demo API dispatcher enters this context, after resolving the seed member.
export function withPublicDemoSession<T>(member: MemberSession, handler: () => T, approvedRequest?: Request, tabId: string | null = null): T {
  return publicDemoSession.run({ member, approvedRequest, tabId }, handler);
}

export function memberPhotoUrl(path: string) {
  const demo = publicDemoSession.getStore();
  return demo ? withDemoTab(`/demo${path}`, demo.tabId) : path;
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function randomHex(size: number) {
  return hex(crypto.getRandomValues(new Uint8Array(size)));
}
async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
export async function hashPin(pin: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100000, hash: "SHA-256" }, key, 256)));
}
export const newSalt = () => randomHex(16);

export async function getMemberSession(): Promise<MemberSession | null> {
  const demo = publicDemoSession.getStore();
  if (demo) return demo.member;
  const authorization = (await headers()).get("authorization");
  const bearer = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  const token = bearer || (await cookies()).get(COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await DB.prepare("SELECT s.group_id AS groupId, s.user_id AS userId, m.name FROM sessions s JOIN members m ON m.group_id = s.group_id AND m.user_id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND m.kicked_at IS NULL")
    .bind(await sha256(token), new Date().toISOString()).first<MemberSession>();
  return row ?? null;
}

export async function createMemberSession(groupId: string, userId: string) {
  if (publicDemoSession.getStore()) throw new Error("Cannot issue an account session in the public demo");
  const token = randomHex(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await DB.prepare("INSERT INTO sessions (token_hash, group_id, user_id, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), groupId, userId, expiresAt).run();
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400 });
  return token;
}

export async function clearMemberSession() {
  if (publicDemoSession.getStore()) throw new Error("Cannot clear an account session in the public demo");
  const authorization = (await headers()).get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : (await cookies()).get(COOKIE)?.value;
  if (token) await DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  (await cookies()).delete(COOKIE);
}

export async function sameOrigin(request: Request, publicDemo = Boolean(publicDemoSession.getStore())) {
  if (publicDemoSession.getStore()?.approvedRequest === request) return true;
  const origin = request.headers.get("origin");
  // Next.js may use an internal server URL behind Vercel.
  const url = new URL(request.url);
  const host = (process.env.VERCEL ? request.headers.get("x-forwarded-host") : null) || request.headers.get("host") || url.host;
  const expected = `${process.env.VERCEL ? "https:" : url.protocol}//${host}`;
  if (origin === expected) return true;

  // Only allowlisted demo handlers enter this branch; private APIs retain the strict origin check.
  if (!publicDemo || !url.pathname.startsWith("/demo/api/")) return false;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;

  const trusted = new Set([expected]);
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    trusted.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  const sourceOrigin = origin && origin !== "null" ? origin : null;
  if (sourceOrigin && !trusted.has(sourceOrigin)) return false;
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const source = new URL(referer);
      return (source.protocol === "https:" || source.protocol === "http:") &&
        trusted.has(source.origin) && (!sourceOrigin || source.origin === sourceOrigin);
    }
    catch { return false; }
  }
  return Boolean(sourceOrigin);
}

// Older clients only use this fallback for an allowlisted self-record action.
export function isLegacyDemoRecordRequest(request: Request) {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/demo/api/board") return false;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== "null") || request.headers.has("referer") || (site && site !== "same-origin")) return false;
  if (request.headers.get(DEMO_BOARD_HEADER) !== "1") return false;
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return false;
  return origin !== "null" || site === "same-origin";
}
