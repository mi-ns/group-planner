import { readApiResponse } from "./api-response";

// Exact relative paths keep browser proofs within the public demo.
const protectedMethods = new Map<string, readonly string[]>([
  ["/demo/api/board", ["POST"]],
  ["/demo/api/activity", ["POST", "DELETE"]],
  ["/demo/api/posts", ["POST", "PUT", "PATCH", "DELETE"]],
  ["/demo/api/comments", ["POST", "PATCH", "DELETE"]],
  ["/demo/api/reports", ["POST"]],
  ["/demo/api/trash", ["POST"]],
  ["/demo/api/watch-link", ["POST", "PATCH", "DELETE"]],
]);

type Proof = { proof: string; expiresAt: number };
let cached: Proof | undefined;
let issuing: Promise<Proof | undefined> | undefined;

async function issueProof(): Promise<Proof> {
  const response = await fetch("/demo/api/browser-session", {
    headers: { Accept: "application/json", "X-Planner-Demo-Client": "1" },
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(2500),
  });
  const result = await readApiResponse<Partial<Proof> & { error?: string }>(response);
  if (!response.ok || typeof result?.proof !== "string" || !result.proof ||
      typeof result.expiresAt !== "number" || !Number.isFinite(result.expiresAt) || result.expiresAt <= Date.now()) {
    throw new Error("공용 데모 연결을 준비하지 못했습니다.");
  }
  return { proof: result.proof, expiresAt: result.expiresAt };
}

async function getProof(): Promise<Proof | undefined> {
  if (cached && cached.expiresAt > Date.now() + 1000) return cached;
  issuing ??= issueProof().then(session => {
    cached = session;
    return session;
  }).catch(() => undefined).finally(() => { issuing = undefined; });
  return issuing;
}

export async function demoClientRequest(path: string, init: RequestInit): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  if (!protectedMethods.get(path)?.includes(method)) return fetch(path, init);

  const send = (session?: Proof) => {
    init.signal?.throwIfAborted();
    const headers = new Headers(init.headers);
    headers.delete("Authorization");
    if (session) {
      headers.set("X-Planner-Demo-Client", "1");
      headers.set("X-Planner-Demo-Proof", session.proof);
    }
    return fetch(path, { ...init, headers, credentials: "same-origin", mode: "same-origin", redirect: "error" });
  };

  init.signal?.throwIfAborted();
  const original = await getProof();
  const response = await send(original);
  if (!original || response.status !== 403) return response;
  const failure = await response.clone().json().catch(() => null);
  if (failure?.code !== "DEMO_SESSION_RENEW") return response;

  // The dispatcher returns this code only before invoking the mutation handler.
  init.signal?.throwIfAborted();
  if (cached === original) cached = undefined;
  const renewed = await getProof();
  return renewed ? send(renewed) : response;
}
