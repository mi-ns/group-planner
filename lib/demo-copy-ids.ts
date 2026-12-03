// Only the designated class showcase can supply public demo data.
export const DEMO_SOURCE_GROUP = "course-demo-20261006";

export const DEMO_INITIALIZING_TIMESTAMP = "2026-08-10T00:00:01.000Z";

export function isDemoCopyGroup(groupId: string) {
  return /^demo-copy-[a-f0-9]{32}$/.test(groupId);
}
