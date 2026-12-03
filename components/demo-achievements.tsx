"use client";

import { useEffect, useState } from "react";
import type { AchievementSummary } from "@/lib/achievement-summary";
import { readApiResponse } from "@/lib/api-response";
import { plannerPath } from "@/lib/planner-path";
import AchievementView, { AchievementMessage } from "./achievement-view";

type Result = { summary: AchievementSummary } | { error: string };

export default function DemoAchievements() {
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(plannerPath("/api/achievements", true), {
          cache: "no-store", signal: controller.signal,
        });
        const data = await readApiResponse<Result>(response);
        if ("error" in data) throw new Error(data.error);
        if (!response.ok || !data.summary) throw new Error("업적을 불러오지 못했습니다.");
        if (!controller.signal.aborted) setResult(data);
      } catch (error) {
        if (!controller.signal.aborted) setResult({ error: error instanceof Error ? error.message : "업적을 불러오지 못했습니다." });
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (!result) return <AchievementMessage demo loading />;
  if ("error" in result) return <AchievementMessage demo error={result.error} />;
  return <AchievementView demo summary={result.summary} />;
}
