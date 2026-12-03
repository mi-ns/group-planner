import { createHash, randomUUID } from "node:crypto";
import { getMemberSession, sameOrigin } from "@/app/member-auth";
import { env } from "@/lib/runtime";
import { isDemoCopyGroup } from "@/lib/demo-copy-ids";
import { DEMO_REPORT_QUOTA } from "@/lib/demo-copy-lifecycle";
import { buildReportFacts, reportWindow, ruleReport, validReportDate, type GroupReport, type ReportRange } from "@/lib/group-report";
import { generateReportWriting, reportFailureNotice, reportModelInput, REPORT_MODEL, REPORT_VERSION, validateReportWriting } from "@/lib/report-ai";
import { loadReportSource } from "@/lib/report-source";
import { captureDemoFailure } from "@/lib/demo-record-diagnostics";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function POST(request: Request) {
  try {
    if (!(await sameOrigin(request))) return json({ error: "요청 출처를 확인할 수 없습니다." }, 403);
    const member = await getMemberSession();
    if (!member) return json({ error: "로그인이 필요합니다." }, 401);
    const raw = await request.text();
    if (raw.length > 2000) return json({ error: "요청이 너무 깁니다." }, 400);
    let body: { groupId?: unknown; range?: unknown; anchor?: unknown };
    try { body = JSON.parse(raw); } catch { return json({ error: "리포트 요청을 확인해 주세요." }, 400); }
    if (!body || typeof body !== "object") return json({ error: "리포트 요청을 확인해 주세요." }, 400);
    if (body.groupId !== member.groupId) return json({ error: "이 모임에 참여하지 않았습니다." }, 403);
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (!["weekly", "monthly", "yearly"].includes(String(body.range)) || !validReportDate(body.anchor) || body.anchor > today) return json({ error: "리포트 기간을 확인해 주세요." }, 400);
    const range = body.range as ReportRange;
    // Check before loading records or cached writing, including requests from older clients.
    if (reportWindow(range, body.anchor, today).partial) return json({ error: "리포트는 한국 시간 기준으로 해당 주·월·연이 완전히 끝난 뒤 생성하고 확인할 수 있습니다." }, 400);
    const source = await loadReportSource(member.groupId, range, body.anchor, today);
    const facts = buildReportFacts(source, range, body.anchor, today);
    if (facts.people.length > 6) return json({ error: "모임 인원을 확인해 주세요." }, 400);
    const fallback = (notice: string) => json({ facts, writing: ruleReport(facts), mode: "rules", generatedAt: new Date().toISOString(), cached: false, notice } satisfies GroupReport);
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return fallback("AI 해설이 아직 연결되지 않아, 실제 기록에 맞춘 기본 리포트로 보여드립니다.");
    if (facts.recordCount < 3) return fallback("분석할 기록이 아직 적어 기본 리포트로 정리했습니다. 기록이 쌓이면 AI 해설을 만들 수 있습니다.");
    // Preview visitors can read real demo records without spending the owner's API budget.
    if (member.name.startsWith("방문자-")) return fallback("체험 모드에서는 기록 기반 리포트를 제공합니다.");
    const cacheKey = createHash("sha256").update(JSON.stringify([REPORT_VERSION, REPORT_MODEL(), member.groupId, reportModelInput(facts)])).digest("hex");
    const DB = env.DB;
    try {
      const cached = await DB.prepare("SELECT writing_json AS writing, generated_at AS generatedAt FROM group_report_cache WHERE cache_key = ? AND group_id = ?").bind(cacheKey, member.groupId).first<{ writing: string; generatedAt: string }>();
      if (cached) {
        const writing = validateReportWriting(JSON.parse(cached.writing), facts);
        return json({ facts, writing, mode: "ai", generatedAt: cached.generatedAt, cached: true } satisfies GroupReport);
      }
      const now = new Date().toISOString();
      await DB.prepare("UPDATE group_report_attempts SET status = 'failed' WHERE status = 'pending' AND created_at < ?").bind(new Date(Date.now() - 120000).toISOString()).run();
      const id = randomUUID();
      const quotaGroup = isDemoCopyGroup(member.groupId) ? DEMO_REPORT_QUOTA : member.groupId;
      // One atomic statement enforces shared limits across Vercel instances.
      const inserted = await DB.prepare(`INSERT OR IGNORE INTO group_report_attempts (id, cache_key, group_id, day, created_at, status)
        SELECT ?, ?, ?, ?, ?, 'pending'
        WHERE (SELECT COUNT(*) FROM group_report_attempts WHERE day = ? AND group_id = ?) < 8
        AND (SELECT COUNT(*) FROM group_report_attempts WHERE day = ?) < 100`).bind(id, cacheKey, quotaGroup, today, now, today, quotaGroup, today).run();
      if (!inserted.meta.changes) return fallback("다른 리포트를 생성 중이거나 오늘의 AI 생성 횟수를 모두 사용했습니다. 기본 리포트는 계속 볼 수 있습니다.");
      try {
        const writing = await generateReportWriting(facts, apiKey);
        const generatedAt = new Date().toISOString();
        await DB.batch([
          DB.prepare("INSERT OR REPLACE INTO group_report_cache (cache_key, group_id, writing_json, generated_at) VALUES (?, ?, ?, ?)").bind(cacheKey, member.groupId, JSON.stringify(writing), generatedAt),
          DB.prepare("UPDATE group_report_attempts SET status = 'ready' WHERE id = ?").bind(id),
        ]);
        return json({ facts, writing, mode: "ai", generatedAt, cached: false } satisfies GroupReport);
      } catch (error) {
        captureDemoFailure("reports-generate", error);
        await DB.prepare("UPDATE group_report_attempts SET status = 'failed' WHERE id = ?").bind(id).run();
        return fallback(reportFailureNotice(error));
      }
    } catch (error) {
      captureDemoFailure("reports-cache", error);
      // A missing cache migration must not trigger an unlimited paid API path.
      return fallback("AI 리포트를 준비 중입니다. 기본 리포트는 바로 확인할 수 있습니다.");
    }
  } catch (error) {
    captureDemoFailure("reports-read", error);
    return json({ error: "리포트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." }, 503);
  }
}
