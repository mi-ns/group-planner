import { env, type D1PreparedStatement } from "@/lib/runtime";
import { hashPin, newSalt, type MemberSession } from "./member-auth";

export const DEMO_CODE = "DEMOABCD";
const GROUP = "course-demo-20261006";
const START = "2026-08-10T00:00:00.000Z";
const INITIALIZING = "2026-08-10T00:00:01.000Z";
const PEOPLE = ["민서", "지우", "서연", "도윤", "하린"];
const AVATARS = ["dog", "fox", "rabbit", "bear", "penguin"];
const user = (i: number) => `${GROUP}-member-${i}`;
let pendingInitialization: Promise<void> | undefined;

export function isPublicDemoMember(member: MemberSession) {
  return member.groupId === GROUP && member.userId === user(1) && member.name === PEOPLE[1];
}

export async function getPublicDemoMember(): Promise<MemberSession | null> {
  const db = env.DB!;
  const findMember = () => db.prepare(`
    SELECT m.group_id AS groupId, m.user_id AS userId, m.name
    FROM members m JOIN groups g ON g.id = m.group_id
    JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id
    WHERE g.id = ? AND g.invite_code = ? AND g.created_at <> ? AND m.user_id = ? AND m.name = ?
      AND g.owner_id <> m.user_id AND m.kicked_at IS NULL AND m.blocked_at IS NULL
  `).bind(GROUP, DEMO_CODE, INITIALIZING, user(1), PEOPLE[1]).first<MemberSession>();

  const member = await findMember();
  if (member) return member;
  const group = await db.prepare("SELECT invite_code AS code, created_at AS createdAt FROM groups WHERE id = ?")
    .bind(GROUP).first<{ code: string; createdAt: string }>();
  if (group && (group.code !== DEMO_CODE || group.createdAt !== INITIALIZING)) return null;
  pendingInitialization ??= ensureDemoGroup().finally(() => { pendingInitialization = undefined; });
  await pendingInitialization;
  return findMember();
}

const ORIGINAL_MESSAGES = ["퇴근 후 가볍게 뛰었어요. 이번 주 목표까지 조금 남았네요!", "잠들기 전에 독서 완료. 조금씩 읽으니 어느새 한 권을 다 읽었어요.", "오늘은 바빠서 영어 공부를 절반만 했어요. 내일 다시 이어갈게요.", "주말 운동 완료! 다음 주에도 꾸준히 해보겠습니다.", "이번 달 두 번째 책 완독. 다음 책도 함께 추천해 주세요."];
const DEMO_MESSAGES = ["오늘 4km 뛰고 왔다 ㅋㅋ 나가기 전엔 귀찮았는데 막상 뛰니까 좋네", "자기 전에 15쪽 읽음! 근데 재밌어서 조금 더 읽다 잘 듯 ㅋㅋ", "오늘 영어 반밖에 못 했다ㅠ 내일은 일찍 해놔야지", "운동 갔다 옴 ㅋㅋ 다들 주말이라고 누워만 있지 말고 일어나라", "책 한 권 다 읽었다! 다음엔 뭐 읽지? 재밌는 거 있으면 추천 좀", "비 올까 봐 빨리 뛰고 왔는데 집 오니까 바로 비 옴 ㅋㅋ 타이밍 좋았다", "오늘은 카페에서 책 읽었어. 폰 안 보니까 생각보다 많이 읽네", "영어 듣기 했는데 어제보다 좀 들리는 듯? 기분 탓인가 ㅋㅋ", "오늘 운동 쉬려다가 너희 기록 보고 다녀옴 ㅋㅋ", "읽던 책 끝! 마지막 부분 좋아서 다시 읽었어. 너희도 나중에 봐봐", "러닝 끝! 오늘 좀 천천히 뛰었는데 오히려 덜 힘들더라", "졸려서 독서 10쪽만 하고 잔다ㅠ 내일 이어 읽을게", "영어 끝냈다 ㅋㅋ 밀리기 전에 해두니까 편하네", "하체 운동했더니 계단 내려가는 게 더 힘듦 ㅋㅋ", "오늘 책 좀 읽다가 시간 다 갔다. 다들 주말 잘 보내고 있냐", "이번 주 러닝 목표 채웠다! 이제 편하게 쉬어도 되겠지 ㅋㅋ", "독서 완료! 지우 15쪽 성공했다~ 다들 오늘 기록했냐", "오늘 영어 40분 채움! 어제 못 한 거까지 하려니 집중력 바닥 ㅋㅋ", "운동 완료. 가기 싫을 땐 일단 운동복부터 입는 게 답인 듯", "요즘 자기 전에 폰 대신 책 보니까 좋네 ㅋㅋ 오늘도 기록하고 잔다"];
const DEMO_COMMENTS = ["오 ㅋㅋ 나도 저녁에 뛰러 가야겠다", "난 오늘 좀 쉬었다ㅠ 내일 같이 힘내자", "폰 안 본 게 제일 대단한데? ㅋㅋ", "계단 조심해라 ㅋㅋ 나도 내일 하체인데", "나도 기록 보고 책 폈다 ㅋㅋ", "목표 채운 거 축하 ㅋㅋ 다음 주도 가보자", "40분이면 오래 했네 ㅋㅋ 오늘은 푹 쉬어"];

// One requested, persistent demonstration room. All IDs are stable so a
// interrupted initialization can resume without duplicating records.
export async function ensureDemoGroup() {
  const db = env.DB!;
  if (await db.prepare("SELECT 1 FROM groups WHERE id = ? AND created_at = ?").bind(GROUP, START).first()) { await refreshDemoActivityText(GROUP); await ensureDemoExtras(GROUP); return; }
  const collision = await db.prepare("SELECT id FROM groups WHERE invite_code = ? AND id <> ?").bind(DEMO_CODE, GROUP).first();
  if (collision) throw new Error("Demo invite code already exists");
  await db.prepare("INSERT OR IGNORE INTO groups (id, name, invite_code, owner_id, deputy_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(GROUP, "함께 꾸준히 · 과제 시연", DEMO_CODE, user(0), user(1), INITIALIZING).run();
  for (let i = 0; i < PEOPLE.length; i++) {
    const salt = newSalt();
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO members (group_id, user_id, name, avatar, stamp_shapes, joined_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(GROUP, user(i), PEOPLE[i], AVATARS[i], JSON.stringify({ daily: "star", weekly: "heart", monthly: "moon" }), START),
      db.prepare("INSERT OR IGNORE INTO member_credentials (group_id, user_id, pin_salt, pin_hash) VALUES (?, ?, ?, ?)")
        .bind(GROUP, user(i), salt, await hashPin(i === 0 ? demoAdminPin() : "2026", salt)),
    ]);
  }
  const definitions = [
    { title: "독서", icon: "book", period: "daily", unit: "쪽", targets: [20, 15, 25, 10, 20] },
    { title: "영어 공부", icon: "study", period: "daily", unit: "분", targets: [30, 20, 40, 30, 25] },
    { title: "러닝", icon: "run", period: "weekly", unit: "km", targets: [10, 8, 12, 6, 10] },
    { title: "운동", icon: "fitness", period: "weekly", unit: "회", targets: [3, 3, 4, 2, 3] },
    { title: "책 완독", icon: "book", period: "monthly", unit: "권", targets: [2, 1, 2, 1, 2] },
  ];
  const statements: D1PreparedStatement[] = [];
  const add = (sql: string, ...values: (string | number | null)[]) => statements.push(db.prepare(sql).bind(...values));
  definitions.forEach((g, j) => {
    const id = `${GROUP}-shared-${j}`;
    add("INSERT OR IGNORE INTO shared_goals (id, group_id, creator_id, title, icon, memo, period, target, target_value, unit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, GROUP, user(0), g.title, g.icon, "각자 목표량에 맞춰 꾸준히 기록하기", g.period, g.targets[0], g.targets[0], g.unit, START);
    PEOPLE.forEach((_, i) => { if ((j === 2 && ![0, 2, 4].includes(i)) || (j === 3 && ![0, 1, 2, 3].includes(i))) return; add("INSERT OR IGNORE INTO shared_participants (goal_id, user_id, target, target_value, joined_at) VALUES (?, ?, ?, ?, ?)", id, user(i), g.targets[i], g.targets[i], START); });
  });
  PEOPLE.forEach((_, i) => add("INSERT OR IGNORE INTO goals (id, group_id, user_id, title, icon, memo, period, target, target_value, unit, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", `${GROUP}-personal-${i}`, GROUP, user(i), ["스트레칭", "물 마시기", "영어 단어", "산책", "일기 쓰기"][i], ["fitness", "water", "study", "run", "book"][i], "나만의 일일 루틴", "daily", [10, 6, 20, 20, 1][i], [10, 6, 20, 20, 1][i], ["분", "잔", "개", "분", "회"][i], i === 4 ? "private" : "group", START));
  for (let d = 0; d < 58; d++) {
    const day = new Date(Date.UTC(2026, 7, 10 + d));
    const date = day.toISOString().slice(0, 10);
    const recordedAt = `${date}T11:00:00.000Z`;
    PEOPLE.forEach((_, i) => {
      // Different patterns by person and week, including a recent steady streak.
      const busy = (Math.floor(d / 7) + i) % 4 === 2;
      const missed = !(i === 0 && d >= 48) && (d + i * 3) % (busy ? 3 : 9) === 0;
      if (missed) return;
      definitions.forEach((g, j) => {
        if ((j === 2 && ![0, 2, 4].includes(i)) || (j === 3 && ![0, 1, 2, 3].includes(i))) return;
        let amount = 0;
        if (g.period === "daily") {
          const partial = !(i === 0 && d >= 48) && (d + i + j) % 5 === 0;
          amount = Math.round(g.targets[i] * (partial ? 0.5 : 1 + ((d + i + j) % 3) * 0.1));
        } else if (j === 2 && [2, 5, 0].includes(day.getUTCDay())) amount = Math.round((g.targets[i] / 3) * (busy ? 0.7 : 1.15) * 10) / 10;
        else if (j === 3 && [1, 3, 6].includes(day.getUTCDay())) amount = 1;
        else if (j === 4 && [18, 28].includes(day.getUTCDate()) && (day.getUTCDate() === 18 || g.targets[i] > 1)) amount = 1;
        if (amount > 0) add("INSERT OR IGNORE INTO shared_checkins (goal_id, user_id, date, amount, created_at) VALUES (?, ?, ?, ?, ?)", `${GROUP}-shared-${j}`, user(i), date, amount, recordedAt);
      });
      if ((d + i) % 4 !== 0) add("INSERT OR IGNORE INTO checkins (goal_id, date, amount, created_at) VALUES (?, ?, ?, ?)", `${GROUP}-personal-${i}`, date, [10, 6, 20, 20, 1][i] * ((d + i) % 6 === 0 ? 0.5 : 1), recordedAt);
    });
  }

  for (let p = 0; p < 20; p++) {
    const date = new Date(Date.UTC(2026, 8, 5 + p)).toISOString().slice(0, 10);
    const i = p % 5;
    const id = `${GROUP}-post-${p}`;
    add("INSERT OR IGNORE INTO posts (id, group_id, user_id, body, date, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, GROUP, user(i), DEMO_MESSAGES[p], date, `${date}T12:00:00.000Z`);
    add("INSERT OR IGNORE INTO post_reactions (post_id, user_id) VALUES (?, ?)", id, user((i + 1) % 5));
    if (p % 3 === 0) add("INSERT OR IGNORE INTO post_comments (id, post_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)", `${GROUP}-comment-${p}`, id, user((i + 2) % 5), DEMO_COMMENTS[Math.floor(p / 3)], `${date}T12:20:00.000Z`);
  }
  for (let offset = 0; offset < statements.length; offset += 50) await db.batch(statements.slice(offset, offset + 50));
  // The group creation timestamp is finalized last. Removing the notice or
  // editing/deleting examples must not cause the dataset to be refilled.
  await db.prepare("INSERT OR IGNORE INTO group_notices (group_id, body, author_id, updated_at) VALUES (?, ?, ?, ?)")
    .bind(GROUP, "과제 시연용 모임입니다. 5명의 목표와 2026년 8월 10일~10월 6일 활동은 기능 시연을 위해 구성한 예시 데이터입니다.", user(0), "2026-10-06T06:00:00.000Z").run();
  await db.prepare("UPDATE groups SET created_at = ? WHERE id = ?").bind(START, GROUP).run();
  await ensureDemoExtras(GROUP);
}

// Update only the original seeded copy, preserving members' edits and deletions.
export async function refreshDemoActivityText(groupId: string) {
  if (groupId !== GROUP) return;
  const db = env.DB!;
  const posts = (await db.prepare("SELECT id, body FROM posts WHERE group_id = ?").bind(GROUP).all<{id: string; body: string}>()).results;
  const comments = (await db.prepare("SELECT c.id, c.body FROM post_comments c JOIN posts p ON p.id = c.post_id WHERE p.group_id = ?").bind(GROUP).all<{id: string; body: string}>()).results;
  const updates: D1PreparedStatement[] = [];
  for (let p = 0; p < 20; p++) {
    const id = `${GROUP}-post-${p}`;
    const original = ORIGINAL_MESSAGES[p % 5];
    if (posts.some(post => post.id === id && post.body === original)) updates.push(db.prepare("UPDATE posts SET body = ? WHERE id = ? AND group_id = ? AND body = ?").bind(DEMO_MESSAGES[p], id, GROUP, original));
    const commentId = `${GROUP}-comment-${p}`;
    const previous = "꾸준히 기록하는 모습 좋아요. 같이 이어가요!";
    if (p % 3 === 0 && comments.some(comment => comment.id === commentId && comment.body === previous)) updates.push(db.prepare("UPDATE post_comments SET body = ? WHERE id = ? AND post_id = ? AND body = ?").bind(DEMO_COMMENTS[Math.floor(p / 3)], commentId, id, previous));
  }
  if (updates.length) await db.batch(updates);
}

// One atomic additive seed. The first goal remains as a soft-deleted marker,
// so later changes, attendance edits and deletions are never refilled.
export async function ensureDemoExtras(groupId: string) {
  if (groupId !== GROUP) return;
  const db = env.DB!;
  await updateDemoAdminPin();
  const marker = `${GROUP}-extras-stretch`;
  if (await db.prepare("SELECT 1 FROM shared_goals WHERE id = ?").bind(marker).first()) { await updateDemoExerciseParticipants(); return; }
  if (!await db.prepare("SELECT 1 FROM groups WHERE id = ? AND created_at = ?").bind(GROUP, START).first()) return;
  await updateDemoExerciseParticipants(true);
  const definitions = [
    {key: "stretch", title: "아침 스트레칭", icon: "fitness", period: "daily", unit: "분", target: 10, people: [0, 2, 4], createdAt: "2026-09-23T00:00:00.000Z", eventDate: null, attended: [] as number[], memo: "아침에 10분만 풀어주자 ㅋㅋ"},
    {key: "walk", title: "동네 산책 모임", icon: "run", period: "meeting", unit: "회", target: 1, people: [0, 1, 3, 4], createdAt: "2026-09-20T00:00:00.000Z", eventDate: "2026-09-27", attended: [0, 1, 4], memo: "공원 입구에서 만나자! 편한 신발 신고 와 ㅋㅋ"},
    {key: "cafe", title: "카페 독서 모임", icon: "book", period: "meeting", unit: "회", target: 1, people: [0, 2, 4], createdAt: "2026-09-25T00:00:00.000Z", eventDate: "2026-10-03", attended: [0, 2, 4], memo: "각자 읽던 책 가져오기. 읽고 나서 수다도 좀 떨자"},
    {key: "study", title: "점심 공부 모임", icon: "study", period: "meeting", unit: "회", target: 1, people: [0, 1, 2], createdAt: "2026-10-01T00:00:00.000Z", eventDate: "2026-10-06", attended: [0, 1], memo: "점심 먹고 두 시간만 집중해보자 ㅋㅋ"},
    {key: "hike", title: "주말 가벼운 등산", icon: "run", period: "meeting", unit: "회", target: 1, people: [0, 1, 3, 4], createdAt: "2026-10-01T00:00:00.000Z", eventDate: "2026-10-10", attended: [] as number[], memo: "토요일 아침 9시! 물이랑 간식 챙겨 와"},
  ];
  const statements: D1PreparedStatement[] = [];
  const add = (sql: string, ...values: (string | number | null)[]) => statements.push(db.prepare(sql).bind(...values));
  for (const g of definitions) {
    const id = `${GROUP}-extras-${g.key}`;
    add("INSERT OR IGNORE INTO shared_goals (id, group_id, creator_id, title, icon, memo, period, event_date, target, target_value, unit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, GROUP, user(0), g.title, g.icon, g.memo, g.period, g.eventDate, g.target, g.target, g.unit, g.createdAt);
    for (const i of g.people) add("INSERT OR IGNORE INTO shared_participants (goal_id, user_id, target, target_value, joined_at) VALUES (?, ?, ?, ?, ?)", id, user(i), g.target, g.target, g.createdAt);
    const record = (i: number, date: string, amount: number) => add("INSERT OR IGNORE INTO shared_checkins (goal_id, user_id, date, amount, created_at) VALUES (?, ?, ?, ?, ?)", id, user(i), date, amount, `${date}T04:00:00.000Z`);
    if (g.eventDate) for (const i of g.attended) record(i, g.eventDate, 1);
    if (g.key === "stretch") for (let d = 0; d < 14; d++) {
      const date = new Date(Date.UTC(2026, 8, 23 + d)).toISOString().slice(0, 10);
      for (const i of g.people) if ((d + i) % 6 !== 0) record(i, date, (d + i) % 4 === 0 ? 5 : 10);
    }
  }
  await db.batch(statements);
}

// Apply the requested demonstration edit once, using removal of the old
// cycling example as the completion marker. Subsequent member edits remain intact.
async function updateDemoExerciseParticipants(initializingExtras = false) {
  const db = env.DB!;
  const cycling = `${GROUP}-extras-cycling`;
  if (!initializingExtras && !await db.prepare("SELECT 1 FROM shared_goals WHERE id = ? AND group_id = ?").bind(cycling, GROUP).first()) return;
  const statements: D1PreparedStatement[] = [];
  for (const [goal, excluded] of [[`${GROUP}-shared-2`, [1, 3]], [`${GROUP}-shared-3`, [4]]] as const) {
    for (const i of excluded) {
      statements.push(db.prepare("DELETE FROM shared_checkins WHERE goal_id = ? AND user_id = ?").bind(goal, user(i)));
      statements.push(db.prepare("DELETE FROM shared_participants WHERE goal_id = ? AND user_id = ?").bind(goal, user(i)));
    }
  }
  statements.push(db.prepare("DELETE FROM shared_checkins WHERE goal_id = ?").bind(cycling));
  statements.push(db.prepare("DELETE FROM shared_participants WHERE goal_id = ?").bind(cycling));
  statements.push(db.prepare("DELETE FROM shared_goals WHERE id = ? AND group_id = ?").bind(cycling, GROUP));
  await db.batch(statements);
}

// Replace only the administrator's original public demonstration credential.
// A subsequent personal PIN change is preserved.
async function updateDemoAdminPin() {
  const db = env.DB!;
  const credential = await db.prepare("SELECT pin_salt AS salt, pin_hash AS hash FROM member_credentials WHERE group_id = ? AND user_id = ?").bind(GROUP, user(0)).first<{salt: string; hash: string}>();
  if (!credential || await hashPin("2026", credential.salt) !== credential.hash) return;
  const salt = newSalt();
  await db.batch([
    db.prepare("UPDATE member_credentials SET pin_salt = ?, pin_hash = ?, failed_attempts = 0, locked_until = NULL WHERE group_id = ? AND user_id = ? AND pin_hash = ?").bind(salt, await hashPin(demoAdminPin(), salt), GROUP, user(0), credential.hash),
    db.prepare("DELETE FROM sessions WHERE group_id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM member_credentials WHERE group_id = ? AND user_id = ? AND pin_salt = ?)").bind(GROUP, user(0), GROUP, user(0), salt),
  ]);
}

function demoAdminPin() {
  const pin = process.env.DEMO_ADMIN_PIN;
  if (!pin || !/^\d{4,12}$/.test(pin) || pin === "2026") throw new Error("Set DEMO_ADMIN_PIN to a private 4–12 digit PIN distinct from 2026");
  return pin;
}
