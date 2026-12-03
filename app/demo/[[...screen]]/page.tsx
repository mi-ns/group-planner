import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Dashboard from "@/app/dashboard";
import { getPublicDemoMember } from "@/app/demo-group";
import Achievements from "@/components/achievements";
import WatchLink from "@/components/watch-link";
import { getBoardForMember } from "@/lib/board-data";
import { issueDemoRecordTicket } from "@/lib/demo-record-ticket";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "데모 모임 | 그룹 플래너",
  description: "로그인 없이 데모 모임에서 공동 목표와 사람별 달성률을 확인하고 활동을 기록해 보세요.",
};

const screens = ["calendar", "activity", "analysis", "achievements", "watch-link"] as const;

export default async function DemoPage({ params }: { params: Promise<{ screen?: string[] }> }) {
  const { screen = [] } = await params;
  const view = screen.length ? screens.find(name => name === screen[0]) : "goals";
  if (!view || screen.length > 1) notFound();

  const member = await getPublicDemoMember();
  if (!member) {
    return (
      <main className="board-redesign">
        <h1>데모를 열려면 쿠키를 허용해 주세요</h1>
        <p>이 브라우저의 쿠키로 내 데모 기록을 구분합니다. 쿠키를 허용한 뒤 다시 열어 주세요.</p>
        <p><a href="/demo">내 데모 다시 열기</a></p>
        <a href="/">그룹 플래너 홈으로</a>
      </main>
    );
  }
  if (view === "achievements") return <Achievements demo user={member} />;
  if (view === "watch-link") return <WatchLink demo />;

  const [initialBoard, initialDemoRecordTicket] = await Promise.all([
    getBoardForMember(member),
    issueDemoRecordTicket(member).catch(() => {
      // An already-authenticated same-origin save can still use the normal demo path.
      console.warn("[demo-record-ticket] Could not prepare an initial ticket");
      return undefined;
    }),
  ]);
  return (
    <Dashboard
      demo
      user={{ id: member.userId, groupId: member.groupId, name: member.name }}
      screen={view}
      initialBoard={initialBoard}
      initialDemoRecordTicket={initialDemoRecordTicket}
    />
  );
}
