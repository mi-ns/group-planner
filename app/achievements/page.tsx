import { getMemberSession } from "@/app/member-auth";
import Achievements from "@/components/achievements";

export const dynamic = "force-dynamic";

export default async function AchievementsPage() {
  return <Achievements user={await getMemberSession()} />;
}
