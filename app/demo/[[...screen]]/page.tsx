import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DemoEntry from "@/components/demo-entry";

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
  return <DemoEntry key={view} screen={view} />;
}
