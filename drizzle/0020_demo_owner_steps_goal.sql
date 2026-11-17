-- Prepare the demo owner's actual steps integration goal without fabricating checkins.
INSERT INTO goals (id, group_id, user_id, title, period, target, target_value, unit, visibility, created_at)
SELECT 'steps-watch-8bf216a56cf521416b8dc043df70e99b',
       m.group_id, m.user_id, '하루 7,000보', 'daily', 7000, 7000, '보', 'private',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM members m JOIN groups g ON g.id = m.group_id
WHERE m.group_id = 'course-demo-20261006'
  AND m.user_id = 'course-demo-20261006-member-0'
  AND g.owner_id = m.user_id
  AND m.kicked_at IS NULL AND m.blocked_at IS NULL
ON CONFLICT(id) DO NOTHING;
