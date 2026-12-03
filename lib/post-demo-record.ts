import { demoClientRequest } from "./demo-client-request";
import { readApiResponse } from "./api-response";
import { plannerPath } from "./planner-path";

export function isRecordSave(action: unknown) {
  return action === "setPersonalRecord" || action === "setSharedRecord" || action === "saveDayRecords";
}

type TicketCache = { current: string | undefined };

async function getRecordTicket(cache: TicketCache, path: string): Promise<string | undefined> {
  if (cache.current) return cache.current;
  try {
    const response = await fetch(path, {
      mode: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (response.ok) {
      const result = await readApiResponse<{ ticket?: string }>(response);
      if (typeof result.ticket === "string" && result.ticket) cache.current ??= result.ticket;
    }
  } catch {
    // Ordinary same-origin saves are still supported when a ticket is unavailable.
  }
  return cache.current;
}

type SaveFailure = { error?: string; code?: string; requestId?: string };

async function readFailure(response: Response): Promise<SaveFailure> {
  try {
    return await readApiResponse<SaveFailure>(response) ?? {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : undefined };
  }
}

export async function postDemoRecord(payload: Record<string, unknown>, headers: Record<string, string>, viewerId: string | undefined, cache: TicketCache) {
  const ownRecord = Boolean(viewerId) && (payload.userId === undefined || payload.userId === viewerId);
  const boardPath = plannerPath("/api/board", true);
  const ticketPath = plannerPath("/api/record-ticket", true);
  let ticket = ownRecord ? await getRecordTicket(cache, ticketPath) : undefined;
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await demoClientRequest(boardPath, {
        method: "POST",
        mode: "same-origin",
        headers,
        body: JSON.stringify(ticket ? { ...payload, _demoRecordTicket: ticket } : payload),
      });
    } catch {
      throw new Error("서버와 연결되지 않아 저장 여부를 확인하지 못했습니다. 네트워크 연결 후 목표의 기록을 먼저 확인해 주세요.");
    }
    if (response.ok) return response;

    const failure = await readFailure(response);
    if (ticket && response.status === 403 && failure.code === "DEMO_RECORD_TICKET_EXPIRED") {
      if (cache.current === ticket) cache.current = undefined;
      if (attempt === 0) {
        ticket = await getRecordTicket(cache, ticketPath);
        if (ticket) continue;
      }
    }
    const message = failure.error || "기록을 저장하지 못했습니다.";
    const id = failure.requestId || response.headers.get("x-request-id");
    throw new Error(id && !message.includes(id) ? `${message} (문의 번호 ${id})` : message);
  }
}
