CREATE TABLE steps_destinations (
 group_id TEXT NOT NULL, user_id TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('personal','shared')), goal_id TEXT NOT NULL,
 PRIMARY KEY(group_id,user_id)
);
--> statement-breakpoint
-- The public demonstration uses one shared goal, with a separate record per member.
INSERT INTO shared_participants(goal_id,user_id,target,target_value,joined_at)
SELECT g.id,m.user_id,7000,7000,strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM shared_goals g JOIN members m ON m.group_id=g.group_id
WHERE g.id='steps-watch-8bf216a56cf521416b8dc043df70e99b' AND g.group_id='course-demo-20261006'
AND g.deleted_at IS NULL AND m.kicked_at IS NULL AND m.blocked_at IS NULL
ON CONFLICT(goal_id,user_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO steps_destinations(group_id,user_id,scope,goal_id)
SELECT g.group_id,p.user_id,'shared',g.id FROM shared_goals g JOIN shared_participants p ON p.goal_id=g.id
WHERE g.id='steps-watch-8bf216a56cf521416b8dc043df70e99b' AND g.group_id='course-demo-20261006' AND g.deleted_at IS NULL;
--> statement-breakpoint
-- Preserve actual device values and timestamps; never create sample step counts.
INSERT INTO shared_checkins(goal_id,user_id,date,amount,performed_at,created_at)
SELECT d.goal_id,g.user_id,c.date,c.amount,c.performed_at,c.created_at
FROM goals g JOIN checkins c ON c.goal_id=g.id
JOIN steps_destinations d ON d.group_id=g.group_id AND d.user_id=g.user_id
WHERE g.id LIKE 'steps-watch-%' AND g.unit='보' AND g.period='daily' AND g.deleted_at IS NULL
ON CONFLICT(goal_id,user_id,date) DO UPDATE SET amount=excluded.amount,performed_at=excluded.performed_at
WHERE excluded.performed_at>shared_checkins.performed_at OR shared_checkins.performed_at IS NULL;
--> statement-breakpoint
UPDATE goals SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id LIKE 'steps-watch-%' AND unit='보' AND period='daily' AND deleted_at IS NULL
AND EXISTS(SELECT 1 FROM steps_destinations d WHERE d.group_id=goals.group_id AND d.user_id=goals.user_id AND d.scope='shared');
--> statement-breakpoint
UPDATE shared_goals SET memo='각자 연결 키로 단축어를 실행하면 본인의 걸음수가 반영됩니다. 기기는 실행할 때 선택하며, 자동 실행은 별도 설정이 필요합니다.'
WHERE id='steps-watch-8bf216a56cf521416b8dc043df70e99b' AND group_id='course-demo-20261006';
