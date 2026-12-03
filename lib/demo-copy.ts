import { createHash } from "node:crypto";
import type { MemberSession } from "@/app/member-auth";
import { env } from "@/lib/runtime";
import { DEMO_COPY_MAX_AGE_DAYS } from "@/lib/demo-copy-lifecycle";
import { DEMO_INITIALIZING_TIMESTAMP, DEMO_SOURCE_GROUP, isDemoCopyGroup } from "@/lib/demo-copy-ids";

// Only this deliberately public showcase may be used as a template.
const templateViewer = `${DEMO_SOURCE_GROUP}-member-1`;

// The UI accepts UUID-shaped post and comment IDs. The group-specific namespace
// and the source row's key make every reference reproducible within a snapshot.
function copiedUuid(row: string, namespace: string) {
  const rowHex = `printf('%016x', ${row})`;
  return `(${namespace} || substr(${rowHex}, 1, 4) || '-' || substr(${rowHex}, 5))`;
}

function uuidNamespace(groupId: string, kind: string) {
  const hex = createHash("sha256").update(groupId + "/" + kind).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-`;
}

// Tables are projected from the same write transaction. Only active, published
// rows are represented in the mapping, so joins also enforce visibility on children.
const mappings = `WITH settings AS (
  SELECT ? AS source_group, ? AS target_group, ? AS source_viewer, ? AS initializing_template,
         ? AS post_namespace, ? AS comment_namespace
), template AS (
  SELECT g.* FROM groups g, settings s
  WHERE g.id = s.source_group AND g.created_at <> s.initializing_template AND g.owner_id <> s.source_viewer
    AND EXISTS (SELECT 1 FROM members m JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id
                WHERE m.group_id = g.id AND m.user_id = s.source_viewer AND m.name = '지우' AND m.kicked_at IS NULL AND m.blocked_at IS NULL)
    AND EXISTS (SELECT 1 FROM members m WHERE m.group_id = g.id AND m.user_id = g.owner_id AND m.kicked_at IS NULL AND m.blocked_at IS NULL)
), people AS (
  SELECT m.*, s.target_group AS copy_group, CASE WHEN m.user_id = s.source_viewer THEN s.target_group || '-member'
                   ELSE s.target_group || '-m' || m.rowid END AS new_id
  FROM members m JOIN template g ON g.id = m.group_id CROSS JOIN settings s
  WHERE m.kicked_at IS NULL AND m.blocked_at IS NULL AND m.name NOT LIKE '방문자-%'
), personal AS (
  SELECT g.*, m.copy_group, m.copy_group || '-p' || g.rowid AS new_id, m.new_id AS new_user
  FROM goals g JOIN template t ON t.id = g.group_id JOIN people m ON m.user_id = g.user_id
  WHERE g.deleted_at IS NULL AND g.visibility = 'group'
), shared AS (
  SELECT g.*, m.copy_group, m.copy_group || '-s' || g.rowid AS new_id, m.new_id AS new_creator
  FROM shared_goals g JOIN template t ON t.id = g.group_id JOIN people m ON m.user_id = g.creator_id
  WHERE g.deleted_at IS NULL
), published AS (
  SELECT p.*, m.copy_group, ${copiedUuid('p.rowid', 's.post_namespace')} AS new_id, m.new_id AS new_user,
         COALESCE(pg.new_id, sg.new_id) AS new_goal,
         CASE WHEN substr(p.photo_key, 1, length(s.source_group) + 1) = s.source_group || '/'
              THEN 'demo-source:' || p.photo_key END AS copied_photo
  FROM posts p JOIN template t ON t.id = p.group_id JOIN people m ON m.user_id = p.user_id CROSS JOIN settings s
  LEFT JOIN personal pg ON p.scope = 'personal' AND pg.id = p.goal_id AND pg.user_id = p.user_id
  LEFT JOIN shared sg ON p.scope = 'shared' AND sg.id = p.goal_id
  WHERE p.deleted_at IS NULL AND (p.goal_id IS NULL OR pg.id IS NOT NULL OR sg.id IS NOT NULL)
)`;

const projections = [
  // A duplicate group ID aborts the transaction before any existing copy can be touched.
  `INSERT INTO groups (id, name, invite_code, owner_id, deputy_id, created_at)
   SELECT s.target_group, t.name, 'copy:' || s.target_group, owner.new_id, deputy.new_id, strftime('%Y-%m-%dT%H:%M:%fZ','now')
   FROM template t JOIN people owner ON owner.user_id = t.owner_id LEFT JOIN people deputy ON deputy.user_id = t.deputy_id CROSS JOIN settings s`,
  `INSERT INTO members (group_id, user_id, name, avatar, stamp_shapes, joined_at)
   SELECT copy_group, new_id, name, avatar, stamp_shapes, joined_at FROM people`,
  // Handlers check this row to distinguish members from anonymous guests. The
  // sentinel is not a valid PIN hash; login secrets and device keys stay in the original.
  `INSERT INTO member_credentials (group_id, user_id, pin_salt, pin_hash)
   SELECT copy_group, new_id, lower(hex(randomblob(16))), '!copy' FROM people`,
  `INSERT INTO group_notices (group_id, body, author_id, updated_at)
   SELECT m.copy_group, n.body, m.new_id, n.updated_at FROM group_notices n JOIN template t ON t.id = n.group_id JOIN people m ON m.user_id = n.author_id`,
  `INSERT INTO goals (id, group_id, user_id, title, icon, memo, period, target, target_value, unit, visibility, created_at)
   SELECT new_id, copy_group, new_user, title, icon, memo, period, target, target_value, unit, visibility, created_at FROM personal`,
  `INSERT INTO checkins (goal_id, date, amount, performed_at, created_at)
   SELECT g.new_id, c.date, c.amount, c.performed_at, c.created_at FROM checkins c JOIN personal g ON g.id = c.goal_id`,
  `INSERT INTO shared_goals (id, group_id, creator_id, title, icon, memo, period, event_date, target, target_value, unit, created_at)
   SELECT new_id, copy_group, new_creator, title, icon, memo, period, event_date, target, target_value, unit, created_at FROM shared`,
  `INSERT INTO shared_participants (goal_id, user_id, target, target_value, joined_at)
   SELECT g.new_id, m.new_id, p.target, p.target_value, p.joined_at FROM shared_participants p
   JOIN shared g ON g.id = p.goal_id JOIN people m ON m.user_id = p.user_id`,
  `INSERT INTO shared_checkins (goal_id, user_id, date, amount, performed_at, created_at)
   SELECT g.new_id, m.new_id, c.date, c.amount, c.performed_at, c.created_at FROM shared_checkins c
   JOIN shared g ON g.id = c.goal_id JOIN people m ON m.user_id = c.user_id`,
  `INSERT INTO posts (id, group_id, user_id, body, photo_key, scope, goal_id, goal_title, amount, unit, date, created_at, updated_at)
   SELECT new_id, copy_group, new_user, body, copied_photo, scope, new_goal, goal_title, amount, unit, date, created_at, updated_at FROM published`,
  `INSERT INTO post_comments (id, post_id, user_id, body, created_at, updated_at)
   SELECT ${copiedUuid('c.rowid', 's.comment_namespace')}, p.new_id, m.new_id, c.body, c.created_at, c.updated_at
   FROM post_comments c JOIN published p ON p.id = c.post_id JOIN people m ON m.user_id = c.user_id CROSS JOIN settings s`,
  `INSERT INTO post_reactions (post_id, user_id)
   SELECT p.new_id, m.new_id FROM post_reactions r JOIN published p ON p.id = r.post_id JOIN people m ON m.user_id = r.user_id`,
  `INSERT INTO activity_media (scope, goal_id, user_id, date, photo_key, uploaded_by, created_at)
   SELECT a.scope, COALESCE(pg.new_id, sg.new_id), m.new_id, a.date, 'demo-source:' || a.photo_key, uploader.new_id, a.created_at
   FROM activity_media a JOIN people m ON m.user_id = a.user_id JOIN people uploader ON uploader.user_id = a.uploaded_by
   LEFT JOIN personal pg ON a.scope = 'personal' AND pg.id = a.goal_id AND pg.user_id = a.user_id
   LEFT JOIN shared sg ON a.scope = 'shared' AND sg.id = a.goal_id CROSS JOIN settings s
   WHERE substr(a.photo_key, 1, length(s.source_group) + 1) = s.source_group || '/'
     AND ((pg.id IS NOT NULL AND EXISTS (SELECT 1 FROM checkins c WHERE c.goal_id = pg.id AND c.date = a.date))
       OR (sg.id IS NOT NULL AND EXISTS (SELECT 1 FROM shared_checkins c WHERE c.goal_id = sg.id AND c.user_id = a.user_id AND c.date = a.date)))`,
  `INSERT INTO steps_destinations (group_id, user_id, scope, goal_id)
   SELECT m.copy_group, m.new_id, d.scope, COALESCE(pg.new_id, sg.new_id) FROM steps_destinations d
   JOIN template t ON t.id = d.group_id JOIN people m ON m.user_id = d.user_id
   LEFT JOIN personal pg ON d.scope = 'personal' AND pg.id = d.goal_id AND pg.user_id = d.user_id
   LEFT JOIN shared sg ON d.scope = 'shared' AND sg.id = d.goal_id
   WHERE pg.id IS NOT NULL OR EXISTS (SELECT 1 FROM shared_participants sp WHERE sp.goal_id = sg.id AND sp.user_id = d.user_id)`,
];

export async function ensureDemoCopy(targetGroupId: string, beforeCreate?: () => Promise<void>): Promise<MemberSession> {
  if (!isDemoCopyGroup(targetGroupId)) throw new Error("Invalid public demo copy");
  const db = env.DB;
  const userId = targetGroupId + "-member";
  const viewer = () => db.prepare(`SELECT m.group_id AS groupId, m.user_id AS userId, m.name FROM members m
    JOIN groups g ON g.id = m.group_id JOIN member_credentials c ON c.group_id = g.id AND c.user_id = m.user_id
    WHERE g.id = ? AND g.invite_code = ? AND m.user_id = ? AND m.name = '지우' AND g.owner_id <> m.user_id
      AND m.kicked_at IS NULL AND m.blocked_at IS NULL
      AND g.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-${DEMO_COPY_MAX_AGE_DAYS} days')`).bind(targetGroupId, "copy:" + targetGroupId, userId).first<MemberSession>();
  const existing = await viewer();
  if (existing) return existing;
  await beforeCreate?.();

  const args = [
    DEMO_SOURCE_GROUP, targetGroupId, templateViewer, DEMO_INITIALIZING_TIMESTAMP,
    uuidNamespace(targetGroupId, "post"), uuidNamespace(targetGroupId, "comment"),
  ];
  try {
    const result = await db.batch(projections.map(sql => db.prepare(`${mappings}\n${sql}`).bind(...args)));
    if (result[0].meta.changes !== 1) throw new Error("The demonstration template is unavailable");
  } catch (error) {
    // Another request may already have completed the same whole transaction.
    const concurrent = await viewer();
    if (concurrent) return concurrent;
    throw error;
  }
  return { groupId: targetGroupId, userId, name: "지우" };
}
