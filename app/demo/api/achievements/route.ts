import { getPublicDemoMember } from "@/app/demo-group";
import { getAchievementSummary } from "@/lib/achievement-summary";
import { withDemoDiagnostics } from "@/lib/demo-record-diagnostics";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin" };

export async function GET(request: Request) {
  return withDemoDiagnostics(request, "achievements", async at => {
    at("demo.member");
    const member = await getPublicDemoMember(request);
    if (!member) return Response.json({ error: "데모 복사본을 찾을 수 없습니다. 데모를 다시 열어 주세요." }, { status: 403, headers });
    at("achievements.read");
    return Response.json({ summary: await getAchievementSummary(member) }, { headers });
  }, () => Response.json({ error: "업적을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 503, headers }));
}
