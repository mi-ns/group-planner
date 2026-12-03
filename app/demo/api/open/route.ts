import { getPublicDemoMember } from "@/app/demo-group";
import { getBoardForMember } from "@/lib/board-data";
import { captureDemoFailure, withDemoDiagnostics } from "@/lib/demo-record-diagnostics";
import { issueDemoRecordTicket } from "@/lib/demo-record-ticket";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const headers = { "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin" };

export async function GET(request: Request) {
  return withDemoDiagnostics(request, "open", async at => {
    at("demo.member");
    const member = await getPublicDemoMember(request);
    if (!member) {
      return Response.json({ error: "이 탭의 데모를 확인할 수 없습니다. 브라우저에서 쿠키를 허용한 뒤 다시 열어 주세요." }, { status: 403, headers });
    }
    const screen = new URL(request.url).searchParams.get("screen");
    if (screen === "watch-link" || screen === "achievements") {
      return Response.json({ member, board: null, ticket: null }, { headers });
    }
    at("board.read");
    const [board, ticket] = await Promise.all([
      getBoardForMember(member),
      issueDemoRecordTicket(member).catch(error => {
        // The board can still open and renew its record ticket on the next save.
        captureDemoFailure("ticket.issue", error);
        return null;
      }),
    ]);
    return Response.json({ member, board, ticket }, { headers });
  }, () => Response.json({ error: "데모 모임을 불러오지 못했습니다. 잠시 후 다시 열어 주세요." }, { status: 503, headers }));
}
