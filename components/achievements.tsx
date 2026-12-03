import type { MemberSession } from "@/app/member-auth";
import { getAchievementSummary } from "@/lib/achievement-summary";
import AchievementView, { AchievementMessage } from "./achievement-view";

export default async function Achievements({ user }: { user: MemberSession | null }) {
  if (!user) return <AchievementMessage />;
  const summary = await getAchievementSummary(user).catch(() => null);
  return summary ? <AchievementView summary={summary} /> :
    <AchievementMessage error="기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." />;
}
