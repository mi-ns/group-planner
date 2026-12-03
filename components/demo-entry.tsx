"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Dashboard, { type Board } from "@/app/dashboard";
import type { MemberSession } from "@/app/member-auth";
import DemoAchievements from "@/components/demo-achievements";
import WatchLink from "@/components/watch-link";
import { readApiResponse } from "@/lib/api-response";
import { startDemoTab } from "@/lib/demo-tab";
import { plannerPath } from "@/lib/planner-path";

type DemoScreen = "goals" | "calendar" | "activity" | "analysis" | "achievements" | "watch-link";
type OpenDemo = { member: MemberSession; board: Board | null; ticket: string | null };

export default function DemoEntry({ screen }: { screen: DemoScreen }) {
  const [opened, setOpened] = useState<OpenDemo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function open() {
      try {
        startDemoTab();
      } catch {
        throw new Error("이 탭의 데모 기록을 보관하려면 브라우저의 사이트 데이터 저장을 허용해 주세요.");
      }
      const standalone = screen === "watch-link" || screen === "achievements";
      const path = standalone ? `/api/open?screen=${screen}` : "/api/open";
      let response: Response;
      try {
        response = await fetch(plannerPath(path, true), { cache: "no-store", signal: controller.signal });
      } catch {
        throw new Error("데모 모임에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 열어 주세요.");
      }
      const data = await readApiResponse<OpenDemo & { error?: string }>(response);
      if (!response.ok || !data?.member || (!standalone && !data.board)) {
        throw new Error(data?.error || "데모 모임을 준비하지 못했습니다. 잠시 후 다시 열어 주세요.");
      }
      if (!controller.signal.aborted) setOpened(data);
    }
    void open().catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "데모 모임을 불러오지 못했습니다.");
    });
    return () => controller.abort();
  }, [screen]);

  if (opened) {
    if (screen === "achievements") return <DemoAchievements />;
    if (screen === "watch-link") return <WatchLink demo />;
    const { member, board, ticket } = opened;
    if (board) return <Dashboard demo screen={screen} user={{ id: member.userId, name: member.name, groupId: member.groupId }} initialBoard={board} initialDemoRecordTicket={ticket ?? undefined} />;
  }
  return (
    <main className="main-wrap board-redesign">
      <section className="empty-card">
        <h1>데모 모임</h1>
        {error ? <>
          <p role="alert">{error}</p>
          <p><a href={screen === "goals" ? "/demo" : `/demo/${screen}`}>데모 다시 열기</a></p>
          <Link href="/" prefetch={false}>그룹 플래너 홈으로</Link>
        </> : <>
          <p role="status">이 탭에서 사용할 모임을 준비하고 있습니다…</p>
          <noscript>데모를 열려면 브라우저에서 JavaScript를 허용한 뒤 새로고침해 주세요.</noscript>
        </>}
      </section>
    </main>
  );
}
