import { getMemberSession } from "../member-auth";
import Dashboard from "../dashboard";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const user = await getMemberSession();
  return <Dashboard screen="calendar" user={user ? { id: user.userId, name: user.name, groupId: user.groupId } : null}/>;
}
