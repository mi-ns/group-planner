import Dashboard from "@/app/dashboard";
import { getMemberSession } from "@/app/member-auth";

export const dynamic = "force-dynamic";
export default async function ActivityPage() {
  const member = await getMemberSession();
  return <Dashboard user={member ? { id: member.userId, name: member.name, groupId: member.groupId } : null} screen="activity"/>;
}
