-- Refresh the existing course demo room once. Production migration history
-- records this batch, so later edits or deletions will not trigger a refill.
WITH events(slug, title, event_date, memo) AS (
  VALUES ('movie', '친구들과 영화 보기', '2026-11-14', '보고 싶은 영화 하나씩 골라오자! 시간과 장소는 같이 정해요.'),
         ('escape', '방탈출 모임', '2026-11-21', '테마 후보를 같이 골라요. 예약 시간은 정해지면 공유할게요.')
)
INSERT INTO shared_goals
  (id, group_id, creator_id, title, icon, memo, period, event_date, target, target_value, unit, created_at)
SELECT g.id || '-nov26-' || e.slug, g.id, g.owner_id, e.title, 'auto', e.memo,
       'meeting', e.event_date, 1, 1, '회', '2026-11-08T15:00:00.000Z'
FROM groups g CROSS JOIN events e
WHERE g.id = 'course-demo-20261006' AND g.invite_code = 'DEMOABCD'
ON CONFLICT(id) DO NOTHING;
--> statement-breakpoint
INSERT INTO shared_participants (goal_id, user_id, target, target_value, joined_at)
SELECT g.id, m.user_id, 1, 1, g.created_at
FROM shared_goals g
JOIN groups room ON room.id = g.group_id
JOIN members m ON m.group_id = room.id
WHERE room.id = 'course-demo-20261006' AND room.invite_code = 'DEMOABCD'
  AND g.id IN (room.id || '-nov26-movie', room.id || '-nov26-escape')
  AND g.deleted_at IS NULL AND m.kicked_at IS NULL AND m.blocked_at IS NULL
  AND m.user_id IN (room.id || '-member-0', room.id || '-member-1', room.id || '-member-2',
                    room.id || '-member-3', room.id || '-member-4')
ON CONFLICT(goal_id, user_id) DO NOTHING;
--> statement-breakpoint
WITH RECURSIVE days(day, n) AS (
  VALUES ('2026-10-07', 0)
  UNION ALL SELECT date(day, '+1 day'), n + 1 FROM days WHERE day < '2026-11-09'
), people(i, amount) AS (VALUES (0, 10), (1, 6), (2, 20), (3, 20), (4, 1))
INSERT INTO checkins (goal_id, date, amount, created_at)
SELECT g.id, d.day,
       CASE WHEN p.amount > 1 AND (d.n + p.i) % 6 = 0 THEN p.amount / 2.0 ELSE p.amount END,
       strftime('%Y-%m-%dT%H:%M:%fZ', d.day, '-9 hours')
FROM groups room
JOIN people p
JOIN goals g ON g.group_id = room.id AND g.id = room.id || '-personal-' || p.i
JOIN members m ON m.group_id = room.id AND m.user_id = g.user_id
CROSS JOIN days d
WHERE room.id = 'course-demo-20261006' AND room.invite_code = 'DEMOABCD'
  AND g.user_id = room.id || '-member-' || p.i
  AND g.deleted_at IS NULL AND g.period = 'daily'
  AND m.kicked_at IS NULL AND m.blocked_at IS NULL
  AND ((d.n + 2 * p.i) % 7 <> 3 OR d.day = '2026-11-09')
ON CONFLICT(goal_id, date) DO NOTHING;
--> statement-breakpoint
WITH RECURSIVE days(day, n) AS (
  VALUES ('2026-10-07', 0)
  UNION ALL SELECT date(day, '+1 day'), n + 1 FROM days WHERE day < '2026-11-09'
), examples AS (
  SELECT g.id AS goal_id, p.user_id, d.day,
         CASE
           WHEN g.period = 'daily' AND (d.n + CAST(substr(p.user_id, -1) AS INTEGER)) % 8 <> 2
             THEN MAX(1, round(COALESCE(p.target_value, p.target) *
               CASE WHEN (d.n + CAST(substr(p.user_id, -1) AS INTEGER)) % 5 = 0 THEN 0.55 ELSE 1 END))
           WHEN g.period = 'weekly' AND strftime('%w', d.day) IN ('1', '3', '6')
             THEN CASE WHEN g.unit = 'km' THEN round(COALESCE(p.target_value, p.target) / 3.0, 1) ELSE 1 END
           WHEN g.period = 'monthly' AND strftime('%d', d.day) IN ('08', '24') THEN 1
           ELSE 0
         END AS amount
  FROM groups room
  JOIN shared_goals g ON g.group_id = room.id
  JOIN shared_participants p ON p.goal_id = g.id
  JOIN members m ON m.group_id = room.id AND m.user_id = p.user_id
  CROSS JOIN days d
  WHERE room.id = 'course-demo-20261006' AND room.invite_code = 'DEMOABCD'
    AND g.id IN (room.id || '-shared-0', room.id || '-shared-1', room.id || '-shared-2',
                 room.id || '-shared-3', room.id || '-shared-4', room.id || '-extras-stretch')
    AND p.user_id IN (room.id || '-member-0', room.id || '-member-1', room.id || '-member-2',
                      room.id || '-member-3', room.id || '-member-4')
    AND g.deleted_at IS NULL AND m.kicked_at IS NULL AND m.blocked_at IS NULL
)
INSERT INTO shared_checkins (goal_id, user_id, date, amount, created_at)
SELECT goal_id, user_id, day, amount, strftime('%Y-%m-%dT%H:%M:%fZ', day, '-9 hours')
FROM examples WHERE amount > 0
ON CONFLICT(goal_id, user_id, date) DO NOTHING;
--> statement-breakpoint
WITH notes(i, day, body) AS (
  VALUES (0, '2026-11-04', '아침에 스트레칭부터 해두니까 몸이 좀 풀리네. 이번 주에도 계속 해볼게!'),
         (1, '2026-11-05', '물 마시기 오늘도 채웠다. 책상에 물병 올려두는 게 제일 잘 먹히네 ㅋㅋ'),
         (2, '2026-11-06', '영어 단어 복습 끝! 헷갈리던 것만 따로 모아두니까 훨씬 편하다.'),
         (3, '2026-11-07', '산책 다녀왔다. 날씨 좋아서 평소보다 한 바퀴 더 돌았어.'),
         (4, '2026-11-08', '이번 주 독서 기록 정리했어. 다음 주 영화도 기대된다!')
)
INSERT INTO posts (id, group_id, user_id, body, date, created_at)
SELECT room.id || '-nov26-post-' || n.i, room.id, m.user_id, n.body, n.day, n.day || 'T11:00:00.000Z'
FROM groups room
JOIN notes n
JOIN members m ON m.group_id = room.id AND m.user_id = room.id || '-member-' || n.i
WHERE room.id = 'course-demo-20261006' AND room.invite_code = 'DEMOABCD'
  AND m.kicked_at IS NULL AND m.blocked_at IS NULL
ON CONFLICT(id) DO NOTHING;
--> statement-breakpoint
UPDATE group_notices
SET body = '과제 시연용 모임입니다. 5명의 활동 기록은 11월 9일까지의 예시입니다. 11월 14일 영화 보기와 11월 21일 방탈출 일정을 확인해 보세요.',
    updated_at = '2026-11-08T15:00:00.000Z'
WHERE group_id = 'course-demo-20261006'
  AND body = '과제 시연용 모임입니다. 5명의 목표와 2026년 8월 10일~10월 6일 활동은 기능 시연을 위해 구성한 예시 데이터입니다.'
  AND EXISTS (SELECT 1 FROM groups g WHERE g.id = group_notices.group_id AND g.invite_code = 'DEMOABCD');
