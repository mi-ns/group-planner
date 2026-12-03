import { Buffer } from "node:buffer";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { isPublicDemoMember } from "@/app/demo-group";
import type { MemberSession } from "@/app/member-auth";
import { signPublicDemoPayload } from "@/lib/demo-record-ticket";

const secureCookie = "__Host-planner_demo_browser";
const localCookie = "planner_demo_browser_local";
const ttlSeconds = 5 * 60;
const proofFormat = /^(b1\.([0-9]{10}))\.([a-f0-9]{64})$/;

function cookieName(request: Request) {
  const url = new URL(request.url);
  if (url.protocol === "https:") return secureCookie;
  if (url.protocol !== "http:") return null;
  if (process.env.VERCEL === "1") return secureCookie;
  const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/i;
  return [url.host, request.headers.get("host"), request.headers.get("x-forwarded-host")]
    .every(host => {
      if (host === null) return true;
      const match = loopback.exec(host);
      return match !== null && (match[1] || "80") === (url.port || "80");
    }) ? localCookie : null;
}

export function canUseDemoBrowserSession(request: Request): boolean {
  const url = new URL(request.url);
  const name = cookieName(request);
  if (!url.pathname.startsWith("/demo/api/") || !name || request.headers.get("x-planner-demo-client") !== "1") return false;
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;

  const trusted = new Set<string>();
  if (url.protocol === "https:") trusted.add(url.origin);
  if (name === localCookie) {
    // Next may normalize 127.0.0.1 to localhost. Both authorities were checked above for the same loopback port.
    const host = request.headers.get("host") ?? url.host;
    trusted.add(new URL("http://" + host).origin);
  }
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    trusted.add("https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  }

  const origin = request.headers.get("origin");
  if (origin !== null && origin !== "null" && !trusted.has(origin)) return false;
  const referer = request.headers.get("referer");
  if (referer === null) return true;
  if (referer.includes(", ")) return false;
  try {
    const source = new URL(referer);
    return (source.protocol === "https:" || source.protocol === "http:") &&
      trusted.has(source.origin) && (origin === null || origin === "null" || origin === source.origin);
  } catch { return false; }
}

// Distinguish an absent cookie (may issue) from an ambiguous/invalid one (reject).
function readNonce(request: Request, name: string): string | null | undefined {
  let nonce: string | undefined;
  for (const pair of (request.headers.get("cookie") ?? "").split(";")) {
    // Repeated Cookie fields may be comma-joined by the Fetch Headers API.
    if (pair.includes(",") && pair.split(",").some(part => part.split("=")[0].trim() === name)) return null;
    const index = pair.indexOf("=");
    const key = (index < 0 ? pair : pair.slice(0, index)).trim();
    if (key !== name) continue;
    const value = index < 0 ? "" : pair.slice(index + 1).trim();
    if (nonce !== undefined || !/^[a-f0-9]{64}$/.test(value)) return null;
    nonce = value;
  }
  return nonce;
}

export async function issueDemoBrowserSession(request: Request, member: MemberSession, now = Date.now()) {
  if (request.method !== "GET" || new URL(request.url).pathname !== "/demo/api/browser-session" ||
      !isPublicDemoMember(member) || !canUseDemoBrowserSession(request)) return null;
  const name = cookieName(request)!;
  const previous = readNonce(request, name);
  if (previous === null) return null;
  const nonce = previous ?? randomBytes(32).toString("hex");
  const expires = Math.floor(now / 1000) + ttlSeconds;
  const payload = `b1.${expires}`;
  const signature = await signPublicDemoPayload(member, "public-demo:browser-session", payload, nonce);
  const setCookie = previous === undefined
    ? `${name}=${nonce}; Path=/; HttpOnly; SameSite=Strict${name === secureCookie ? "; Secure" : ""}`
    : undefined;
  return { proof: `${payload}.${signature.toString("hex")}`, expiresAt: expires * 1000, setCookie };
}

// The dispatcher obtains the active public demo member from the database before calling.
export async function verifyDemoBrowserProof(request: Request, member: MemberSession, now = Date.now()): Promise<boolean> {
  if (!isPublicDemoMember(member) || !canUseDemoBrowserSession(request)) return false;
  const nonce = readNonce(request, cookieName(request)!);
  const proof = request.headers.get("x-planner-demo-proof");
  if (!nonce || proof?.length !== 78) return false;
  const match = proofFormat.exec(proof);
  if (!match) return false;
  const current = Math.floor(now / 1000);
  const expires = Number(match[2]);
  if (expires <= current || expires > current + ttlSeconds + 15) return false;
  const signature = await signPublicDemoPayload(member, "public-demo:browser-session", match[1], nonce);
  return timingSafeEqual(signature, Buffer.from(match[3], "hex"));
}
