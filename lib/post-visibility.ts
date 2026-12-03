// Shared by the feed, reactions, photo reads, and inherited demo media.
export const postVisibility = `(p.deleted_at IS NULL AND (p.goal_id IS NULL OR
  (p.scope = 'shared' AND EXISTS (SELECT 1 FROM shared_goals g WHERE g.deleted_at IS NULL AND g.id = p.goal_id AND g.group_id = p.group_id)) OR
  (p.scope = 'personal' AND EXISTS (SELECT 1 FROM goals g WHERE g.deleted_at IS NULL AND g.id = p.goal_id AND g.group_id = p.group_id AND g.user_id = p.user_id AND g.visibility = 'group'))))`;
