"use client";
import { demoClientRequest } from "@/lib/demo-client-request";
import { plannerPath } from "@/lib/planner-path";
import { useEffect, useRef, useState } from "react";
import { BarChart3, ChevronLeft, ChevronRight, Copy, ArrowRight, LoaderCircle, Sparkles } from "lucide-react";
import ProfileAvatar from "@/components/profile-avatar";
import { readApiResponse } from "@/lib/api-response";
import { moveReportPeriod, reportLabels, reportWindow, type GroupReport, type ReportRange } from "@/lib/group-report";
import styles from "./group-report.module.css";

export default function GroupReportPanel({ groupId, today, authHeaders }: { groupId: string; today: string; authHeaders: () => Record<string, string> }) {
  const [range, setRange] = useState<ReportRange>("weekly");
  const [anchor, setAnchor] = useState(() => moveReportPeriod("weekly", today, -1));
  const [report, setReport] = useState<GroupReport | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState(false);
  const request = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current++; request.current?.abort(); }, [groupId]);
  const window = reportWindow(range, anchor, today);
  const nextAnchor = moveReportPeriod(range, anchor, 1);
  const date = (value: string) => `${Number(value.slice(5, 7))}.${Number(value.slice(8, 10))}`;
  const label = range === "yearly" ? `${window.start.slice(0, 4)}년` : range === "monthly" ? `${window.start.slice(0, 4)}년 ${Number(window.start.slice(5, 7))}월` : `${window.start.slice(0, 4)}년 ${date(window.start)} – ${date(window.end)}`;
  function change(nextRange: ReportRange, nextAnchor: string) {
    sequence.current++; request.current?.abort(); setBusy(false); setError(""); setReport(null); setCopied(false); setRange(nextRange); setAnchor(nextAnchor);
  }
  async function generate() {
    if (busy || window.partial) return;
    const current = ++sequence.current;
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(""); setCopied(false);
    try {
      const response = await demoClientRequest(plannerPath("/api/reports"), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ groupId, range, anchor }), signal: controller.signal });
      const data = await readApiResponse<GroupReport & { error?: string }>(response);
      if (!response.ok) throw new Error(data.error || "리포트를 만들지 못했습니다.");
      if (current === sequence.current) setReport(data);
    } catch (e) { if (!controller.signal.aborted && current === sequence.current) setError(e instanceof Error ? e.message : "리포트를 만들지 못했습니다."); }
    finally { if (current === sequence.current) setBusy(false); }
  }
  async function copy() {
    if (!report || window.partial) return;
    const { facts, writing } = report;
    const lines = [`그룹 플래너 · ${reportLabels[range]} 리포트`, label, report.mode === "ai" ? "AI 해설" : "기록 기반 해설", ...(report.notice ? [report.notice] : []), "", writing.headline, writing.summary];
    for (const card of writing.cards) {
      const person = facts.people.find(p => p.id === card.memberId)!;
      lines.push("", `${person.name} · ${card.title}`, card.comment, ...card.evidenceIds.map(id => person.facts.find(f => f.id === id)!.label));
    }
    lines.push("", writing.pattern.title, writing.pattern.comment, ...writing.pattern.evidenceIds.map(id => facts.facts.find(f => f.id === id)!.label), "", writing.next.title, writing.next.body);
    try { await navigator.clipboard.writeText(lines.join("\n")); setCopied(true); } catch { setError("복사하지 못했습니다. 리포트 내용을 선택해 복사해 주세요."); }
  }
  return <section className={styles.panel} aria-label="모임 리포트">
    <header className={styles.header}>
      <div className={styles.kicker}><BarChart3 size={15}/> GROUP PLANNER REPORT</div>
      <h2>우리 모임,<br/>기록으로 들켰다.</h2>
      <p>목표는 자유. 결산은 솔직하게.<br/>잘한 일도, 미뤄둔 기록도 같이 펼쳐봅니다.</p>
      <div className={styles.tabs} role="group" aria-label="리포트 기간">{(["weekly", "monthly", "yearly"] as const).map(value => <button type="button" key={value} aria-pressed={range === value} onClick={() => change(value, moveReportPeriod(value, today, -1))}>{reportLabels[value]}</button>)}</div>
    </header>
    <div className={styles.controls}>
      <div className={styles.navigation}>
        <button type="button" aria-label={`이전 ${reportLabels[range]} 리포트`} disabled={window.start <= "2000-01-01"} onClick={() => change(range, moveReportPeriod(range, anchor, -1))}><ChevronLeft size={20}/></button>
        <div><strong>{label}</strong><small>{window.partial ? "기간 종료 후 확인할 수 있습니다" : "종료된 기간 · 한국 시간 기준"}</small></div>
        <button type="button" aria-label={`다음 ${reportLabels[range]} 리포트`} disabled={reportWindow(range, nextAnchor, today).partial} onClick={() => change(range, nextAnchor)}><ChevronRight size={20}/></button>
      </div>
      <p className="privacy-hint">AI 해설 생성 시 모임의 공개 목표와 달성 기록에서 집계한 정보가 OpenAI API로 전달될 수 있습니다. 비공개 목표, PIN, 사진, 원문 게시글은 AI 입력에 포함하지 않습니다. <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 처리방침</a></p>
      <button type="button" className={styles.generate} disabled={busy || window.partial} onClick={() => void generate()}>{busy ? <LoaderCircle size={17} className={styles.spin}/> : <Sparkles size={17}/>} {busy ? "기록을 읽고 결산하는 중…" : window.partial ? "기간 종료 후 생성 가능" : report ? "최신 기록으로 다시 보기" : `${reportLabels[range]} 리포트 만들기`}</button>
    </div>
    {busy && <p className={styles.status} role="status">기록을 모아 멤버별 해설을 준비하고 있습니다. 잠시만 기다려 주세요.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {(!report || window.partial) && !busy && <div className={styles.intro}><span>이번 결산의 구성</span><strong>모임 한 줄 평 · 멤버별 팩폭 · 다음 기간 처방</strong><p>완전히 끝난 기간만 선택해 작성할 수 있습니다. 주간은 다음 월요일, 월간은 다음 달 1일, 연간은 다음 해 1일 0시부터 열립니다. 버튼을 누르면 선택한 기간의 공개 목표와 기록으로 작성합니다.</p></div>}
    {report && !window.partial && <div className={styles.result}>
      <div className={styles.resultMeta}><span>{report.mode === "ai" ? "AI 해설" : "기록 기반 해설"}{report.cached ? " · 저장된 리포트" : ""}</span><button type="button" onClick={() => void copy()}><Copy size={14}/>{copied ? "복사 완료" : "텍스트 복사"}</button></div>
      {report.notice && <p className={styles.notice} role="status">{report.notice}</p>}
      <article className={styles.verdict}><span>모임 한 줄 평</span><h3>{report.writing.headline}</h3><p>{report.writing.summary}</p><div className={styles.numbers}><div><b>{report.facts.recordCount}</b><span>목표 기록</span></div><div><b>{report.facts.activeMembers}<em>/{report.facts.people.length}</em></b><span>기록한 멤버</span></div><div><b>{report.facts.rate === null ? "—" : `${report.facts.rate}%`}</b><span>종료 회차 달성률</span></div></div></article>
      <div className={styles.sectionTitle}><h3>멤버별 결산</h3><span>칭호 아래에 증거 있습니다.</span></div>
      <div className={styles.cards}>{report.writing.cards.map(card => {
        const person = report.facts.people.find(p => p.id === card.memberId)!;
        return <article key={card.memberId} className={styles.card}>
          <div className={styles.person}><ProfileAvatar name={person.name} avatar={person.avatar} className={styles.avatar}/><span>{person.name}</span></div>
          <h4>{card.title}</h4><p>{card.comment}</p>
          <details className={styles.evidence}><summary>기록 근거 보기</summary><ul>{card.evidenceIds.map(id => <li key={id}>{person.facts.find(f => f.id === id)!.label}</li>)}</ul></details>
        </article>;
      })}</div>
      {!report.facts.people.length && <p className={styles.notice}>이 기간에 참여한 현재 모임원이 없습니다. 다른 기간을 선택해 주세요.</p>}
      <article className={styles.pattern}><span>눈에 띈 패턴</span><h3>{report.writing.pattern.title}</h3><p>{report.writing.pattern.comment}</p><div className={styles.factList}>{report.writing.pattern.evidenceIds.map(id => <small key={id}>{report.facts.facts.find(f => f.id === id)!.label}</small>)}</div></article>
      <article className={styles.next}><ArrowRight size={23}/><div><span>다음 기간 처방</span><h3>{report.writing.next.title}</h3><p>{report.writing.next.body}</p></div></article>
      <p className={styles.footnote}>현재 모임원의 공개 목표와 활동 날짜 기준입니다. 현재 등록된 목표·목표량으로 계산하며, 선택 기간에 온전히 포함되어 끝난 회차만 달성률에 반영합니다. 기록이 없다는 사실이 실제 활동을 하지 않았다는 뜻은 아닙니다.<br/>{new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(report.generatedAt))} 작성</p>
    </div>}
  </section>;
}
