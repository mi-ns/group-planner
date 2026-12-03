import { getPublicDemoMember } from "@/app/demo-group";
import { issueDemoRecordTicket } from "@/lib/demo-record-ticket";
import { withDemoDiagnostics } from "@/lib/demo-record-diagnostics";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin" };

export async function GET(request: Request) {
  return withDemoDiagnostics(request, "record-ticket", async at => {
    at("demo.member");
    const member = await getPublicDemoMember();
    if (!member) return Response.json({ error: "시연 계정을 사용할 수 없습니다." }, { status: 403, headers });
    at("ticket.issue");
    return Response.json({ ticket: await issueDemoRecordTicket(member) }, { headers });
  }, () => Response.json({ error: "기록 저장 준비에 실패했습니다. 잠시 후 다시 시도해 주세요." }, { status: 503, headers }));
}
