import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { isDemoTab } from "./demo-tab";

export const secureVisitCookie = "__Host-planner_demo_visit";
const localVisitCookie = "planner_demo_visit_local";
const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

export function demoVisitCookieName(requestHeaders: Pick<Headers, "get">, url?: URL) {
  const scheme = requestHeaders.get("x-forwarded-proto");
  if (process.env.VERCEL === "1" || url?.protocol === "https:" || scheme === "https") return secureVisitCookie;
  const hosts = [requestHeaders.get("host"), requestHeaders.get("x-forwarded-host"), url?.host]
    .filter((host): host is string => host != null);
  if (hosts.length && hosts.every(host => loopback.test(host)) && (!scheme || scheme === "http")) return localVisitCookie;
  return scheme === "http" || url?.protocol === "http:" ? null : secureVisitCookie;
}

// Inspect the raw field. Cookie stores may silently select one of two cookies with the same name.
export function readDemoVisit(requestHeaders: Pick<Headers, "get">, name: string) {
  let nonce: string | undefined;
  for (const field of (requestHeaders.get("cookie") ?? "").split(";")) {
    if (field.includes(",") && field.split(",").some(part => part.split("=", 1)[0].trim() === name)) return null;
    const separator = field.indexOf("=");
    const key = (separator < 0 ? field : field.slice(0, separator)).trim();
    if (key !== name) continue;
    const value = separator < 0 ? "" : field.slice(separator + 1).trim();
    if (nonce !== undefined || !/^[a-f0-9]{64}$/.test(value)) return null;
    nonce = value;
  }
  return nonce;
}

export async function getDemoCopyGroupId(request: Request): Promise<string | null> {
  const tabs = new URL(request.url).searchParams.getAll("tab");
  if (tabs.length !== 1 || !isDemoTab(tabs[0])) return null;
  const requestHeaders = await headers();
  const name = demoVisitCookieName(requestHeaders);
  const nonce = name && readDemoVisit(requestHeaders, name);
  return nonce ? `demo-copy-${createHash("sha256").update(nonce + ":" + tabs[0], "ascii").digest("hex").slice(0, 32)}` : null;
}
