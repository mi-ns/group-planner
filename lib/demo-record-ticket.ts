import { Buffer } from "node:buffer";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isPublicDemoMember } from "@/app/demo-group";
import type { MemberSession } from "@/app/member-auth";
import { env } from "@/lib/runtime";

const ttlSeconds = 5 * 60;
const ticketFormat = /^(v1\.([0-9]{10})\.[a-f0-9]{32})\.([a-f0-9]{64})$/;

type DemoPurpose = "public-demo:self-record" | "public-demo:browser-session";

export async function signPublicDemoPayload(member: MemberSession, purpose: DemoPurpose, ...parts: string[]) {
  const row = await env.DB!.prepare("SELECT key_hex AS keyHex FROM demo_record_ticket_key WHERE id = 1")
    .first<{ keyHex: string }>();
  if (!row || !/^[a-f0-9]{64}$/.test(row.keyHex)) throw new Error("Demo record signing key unavailable");
  return createHmac("sha256", Buffer.from(row.keyHex, "hex"))
    .update(JSON.stringify([purpose, member.groupId, member.userId, ...parts]))
    .digest();
}

// Callers resolve the active public member from the database before issuing or verifying.
export async function issueDemoRecordTicket(member: MemberSession, now = Date.now()) {
  if (!isPublicDemoMember(member)) throw new Error("Invalid demo member");
  const expires = Math.floor(now / 1000) + ttlSeconds;
  const payload = `v1.${expires}.${randomBytes(16).toString("hex")}`;
  return `${payload}.${(await signPublicDemoPayload(member, "public-demo:self-record", payload)).toString("hex")}`;
}

export async function verifyDemoRecordTicket(ticket: unknown, member: MemberSession, now = Date.now()) {
  if (typeof ticket !== "string" || ticket.length !== 111 || !isPublicDemoMember(member)) return "invalid";
  const match = ticketFormat.exec(ticket);
  if (!match || !timingSafeEqual(await signPublicDemoPayload(member, "public-demo:self-record", match[1]), Buffer.from(match[3], "hex"))) return "invalid";
  const expires = Number(match[2]);
  const current = Math.floor(now / 1000);
  if (expires <= current) return "expired";
  return expires <= current + ttlSeconds + 15 ? "valid" : "invalid";
}
