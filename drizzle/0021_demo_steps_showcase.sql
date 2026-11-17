-- Promote only the consenting demo owner's integration goal; retain original history.
INSERT INTO shared_goals(id,group_id,creator_id,title,icon,memo,period,target,target_value,unit,created_at)
SELECT p.id,p.group_id,p.user_id,'하루 7,000보 · 단축어 연동','run',
'연동 성공 사례 01. 민서의 실제 기기 걸음수를 단축어로 가져옵니다. 실행과 기기 선택 후 반영되며, 매일 자동 실행은 별도 설정이 필요합니다.',
p.period,p.target,p.target_value,p.unit,p.created_at
FROM goals p JOIN groups g ON g.id=p.group_id
WHERE p.id='steps-watch-8bf216a56cf521416b8dc043df70e99b'
AND p.group_id='course-demo-20261006' AND p.user_id='course-demo-20261006-member-0'
AND g.owner_id=p.user_id AND p.deleted_at IS NULL
ON CONFLICT(id) DO NOTHING;
--> statement-breakpoint
INSERT INTO shared_participants(goal_id,user_id,target,target_value,joined_at)
SELECT id,creator_id,target,target_value,created_at FROM shared_goals
WHERE id='steps-watch-8bf216a56cf521416b8dc043df70e99b'
AND group_id='course-demo-20261006' AND creator_id='course-demo-20261006-member-0'
ON CONFLICT(goal_id,user_id) DO NOTHING;
--> statement-breakpoint
INSERT INTO shared_checkins(goal_id,user_id,date,amount,performed_at,created_at)
SELECT c.goal_id,g.creator_id,c.date,c.amount,c.performed_at,c.created_at
FROM checkins c JOIN shared_goals g ON g.id=c.goal_id
WHERE g.id='steps-watch-8bf216a56cf521416b8dc043df70e99b'
AND g.group_id='course-demo-20261006' AND g.creator_id='course-demo-20261006-member-0'
ON CONFLICT(goal_id,user_id,date) DO NOTHING;
--> statement-breakpoint
UPDATE goals SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id='steps-watch-8bf216a56cf521416b8dc043df70e99b'
AND group_id='course-demo-20261006' AND user_id='course-demo-20261006-member-0'
AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM shared_goals s WHERE s.id=goals.id AND s.group_id=goals.group_id AND s.creator_id=goals.user_id);
