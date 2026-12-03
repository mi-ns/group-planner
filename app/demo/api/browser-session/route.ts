import { getPublicDemoMember } from "@/app/demo-group";
import { canUseDemoBrowserSession, issueDemoBrowserSession } from "@/lib/demo-browser-session";
import { withDemoDiagnostics } from "@/lib/demo-record-diagnostics";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin" };
const denied = () => Response.json({ error: "이 브라우저에서 공용 데모 연결을 확인하지 못했습니다." }, { status: 403, headers });

export async function GET(request: Request) {
  return withDemoDiagnostics(request, "browser-session", async at => {
    at("browser.source");
    if (!canUseDemoBrowserSession(request)) return denied();
    at("demo.member");
    const member = await getPublicDemoMember(request);
    if (!member) return Response.json({ error: "데모 복사본을 찾을 수 없습니다. 쿠키를 허용하고 데모를 다시 열어 주세요." }, { status: 403, headers });
    at("browser.issue");
    const session = await issueDemoBrowserSession(request, member);
    if (!session) return denied();
    const response = Response.json({ proof: session.proof, expiresAt: session.expiresAt }, { headers });
    if (session.setCookie) response.headers.set("Set-Cookie", session.setCookie);
    return response;
  }, () => Response.json({ error: "공용 데모 연결을 준비하지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 503, headers }));
}
