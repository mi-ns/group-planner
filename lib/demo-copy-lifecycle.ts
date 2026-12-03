import { env } from "./runtime";
import { isDemoCopyGroup } from "./demo-copy-ids";

export const DEMO_COPY_MAX_AGE_DAYS = 30;
export const DEMO_REPORT_QUOTA = "public-demo:ai-daily";

// Match the partial index and admission trigger in migration 0024. A prefix alone
// is never sufficient authorization to remove a group's data.
const registered = `id GLOB 'demo-copy-*' AND length(id) = 42 AND substr(id, 11) NOT GLOB '*[^0-9a-f]*' AND invite_code = 'copy:' || id`;
const inFlightGraceMinutes = 5;
const cutoff = `strftime('%Y-%m-%dT%H:%M:%fZ','now','-${DEMO_COPY_MAX_AGE_DAYS} days','-${inFlightGraceMinutes} minutes')`;

async function expireOldestCopy() {
  const db = env.DB;
  const copy = await db.prepare(`SELECT id, created_at FROM groups WHERE ${registered} AND created_at <= ${cutoff} ORDER BY created_at, id LIMIT 1`)
    .first<{id: string; created_at: string}>();
  if (!copy || !isDemoCopyGroup(copy.id)) return;

  // Compare the creation timestamp again inside the write transaction. Another
  // request can finish cleaning this generation between selection and deletion.
  const target = `WITH target AS (SELECT id FROM groups WHERE id = ? AND created_at = ? AND ${registered} AND created_at <= ${cutoff})`;
  const forCopy = "group_id IN (SELECT id FROM target)";
  const personal = `SELECT id FROM goals WHERE ${forCopy}`;
  const shared = `SELECT id FROM shared_goals WHERE ${forCopy}`;
  const media = `((scope = 'personal' AND goal_id IN (${personal})) OR (scope = 'shared' AND goal_id IN (${shared})))`;
  const post = `post_id IN (SELECT id FROM posts WHERE ${forCopy})`;
  const statements = [
    // Inherited aliases and source-directory keys cannot enter this outbox.
    `INSERT OR IGNORE INTO demo_copy_photo_deletions (photo_key, group_id)
     SELECT photos.photo_key, t.id FROM target t JOIN (
       SELECT photo_key FROM posts WHERE ${forCopy} UNION ALL SELECT photo_key FROM activity_media WHERE ${media}
     ) photos ON substr(photos.photo_key, 1, length(t.id) + 1) = t.id || '/'`,
    `DELETE FROM post_comments WHERE ${post}`,
    `DELETE FROM post_reactions WHERE ${post}`,
    `DELETE FROM activity_media WHERE ${media}`,
    `DELETE FROM shared_checkins WHERE goal_id IN (${shared})`,
    `DELETE FROM shared_participants WHERE goal_id IN (${shared})`,
    `DELETE FROM checkins WHERE goal_id IN (${personal})`,
    ...["posts", "watch_links", "steps_destinations", "group_notices", "group_report_cache", "group_report_attempts",
      "sessions", "member_credentials", "shared_goals", "goals", "members"].map(table => `DELETE FROM ${table} WHERE ${forCopy}`),
    "DELETE FROM groups WHERE id IN (SELECT id FROM target)",
  ];
  await db.batch(statements.map(stmt => db.prepare(target + " " + stmt).bind(copy.id, copy.created_at)));
}

async function removeQueuedPhotos() {
  const db = env.DB;
  const now = new Date().toISOString();
  const { results } = await db.prepare("SELECT photo_key, group_id FROM demo_copy_photo_deletions WHERE retry_after <= ? ORDER BY retry_after, photo_key LIMIT 4")
    .bind(now).all<{photo_key: string; group_id: string}>();
  for (const { photo_key: key, group_id: groupId } of results) {
    // Only the two UUID-based formats our upload handlers generate may reach Blob.
    const prefix = groupId + "/";
    const validKey = isDemoCopyGroup(groupId) && key.startsWith(prefix) &&
      /^(?:posts\/)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:jpg|webp)$/.test(key.slice(prefix.length));
    if (validKey) {
      try {
        await env.BUCKET.delete(key);
      } catch {
        const retry = new Date(Date.now() + 3600000).toISOString();
        await db.prepare("UPDATE demo_copy_photo_deletions SET retry_after = ? WHERE photo_key = ? AND group_id = ?").bind(retry, key, groupId).run();
        console.warn("[demo-copy-cleanup] Private photo deletion scheduled for retry");
        continue;
      }
    }
    await db.prepare("DELETE FROM demo_copy_photo_deletions WHERE photo_key = ? AND group_id = ?").bind(key, groupId).run();
  }
}

// Run before admitting a new visitor. Each call reaps at most one room and
// four private photos. Repeated calls resume an interrupted media cleanup.
export async function maintainDemoCopies() {
  await expireOldestCopy();
  await removeQueuedPhotos();
  await env.DB.prepare(`DELETE FROM group_report_attempts WHERE rowid IN (
    SELECT rowid FROM group_report_attempts WHERE group_id = ? AND day < date('now', '-31 days') ORDER BY day LIMIT 16
  )`).bind(DEMO_REPORT_QUOTA).run();
}
