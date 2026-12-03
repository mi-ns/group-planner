// In-memory fixtures and mocked OpenAI only. Never calls a live API or database.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const sql = new DatabaseSync(':memory:');
for (const file of readdirSync(resolve(root, 'drizzle')).filter(f => f.endsWith('.sql')).sort()) sql.exec(readFileSync(resolve(root, 'drizzle', file), 'utf8'));
let queries = 0;
function prepare(query, args = []) {
  queries++;
  return { bind: (...values) => prepare(query, values),
    async first() { return sql.prepare(query).get(...args) ?? null; },
    async all() { return { results: sql.prepare(query).all(...args) }; },
    async run() { return { meta: { changes: Number(sql.prepare(query).run(...args).changes) } }; },
  };
}
const DB = { prepare, async batch(items) { sql.exec('BEGIN'); try { const rows = []; for (const item of items) rows.push(await item.run()); sql.exec('COMMIT'); return rows; } catch (e) { sql.exec('ROLLBACK'); throw e; } } };
let session = { groupId: 'report-test', userId: 'alice', name: '민서' };
const environment = {};
let now = Date.parse('2026-11-16T12:00:00Z');
class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
let calls = 0, fakeKind = 'success', lastInput, release;
const context = createContext({ console, Date: FixedDate, Intl, URL, Request, Response, Headers, AbortSignal, process: { env: environment },
  fetch: async (_url, init) => {
    calls++;
    const request = JSON.parse(init.body); lastInput = request;
    assert.equal(request.store, false); assert.equal(request.text.format.strict, true);
    if (fakeKind === 'hold') await new Promise(resolve => { release = resolve; });
    if (fakeKind === 'failure') return Response.json({ error: 'mock failure' }, { status: 429 });
    if (fakeKind === 'auth') return Response.json({ error: { code: 'invalid_api_key', message: 'SECRET-PROVIDER-DETAIL' } }, { status: 401 });
    if (fakeKind === 'credit') return Response.json({ error: { code: 'insufficient_quota', message: 'SECRET-PROVIDER-DETAIL' } }, { status: 429 });
    if (fakeKind === 'permission') return Response.json({ error: { code: 'permission_denied', message: 'SECRET-PROVIDER-DETAIL' } }, { status: 403 });
    if (fakeKind === 'model') return Response.json({ error: { code: 'model_not_found', message: 'SECRET-PROVIDER-DETAIL' } }, { status: 404 });
    if (fakeKind === 'timeout') throw Object.assign(new Error('SECRET-PROVIDER-DETAIL'), { name: 'TimeoutError' });
    if (fakeKind === 'incomplete') return Response.json({ status: 'incomplete', output: [] });
    const f = JSON.parse(request.input);
    const writing = {
      headline: '출석부 다음에는 완료 목록을 펼치세요',
      cards: f.people.map((p, i) => ({ memberId: p.id, title: ['출석의 지분', '목표의 견적', '기록의 무게', '결산의 차이', '완료의 조건', '계획의 뒷면'][i],
        comment: `${['꾸준함을', '목표 설정을', '기록의 흐름을', '남긴 증거를', '완료 기준을', '계획의 크기를'][i]} 살펴볼 차례입니다. 기록한 내용만으로 정해 둔 목표량까지 저절로 채워지지는 않으니 출석과 완료를 구분해 봐야 합니다. 목표를 더 늘리기 전에 지금의 분량을 점검하고, 다음 결산에는 실제 기록에 맞는 계획을 가져와 보세요. 계획의 크기만 키우면 결산에서 확인할 빈칸도 커지니, 이미 남긴 기록이 목표와 어떻게 연결되는지 살펴봐야 합니다. 좋은 의도를 실적처럼 더해서 계산하지 말고, 실제로 채운 부분을 먼저 정리하는 편이 좋겠습니다. 다음에 확인할 기준도 그 자료 안에서 정해 보세요.` })),
      patternTitle: '등장한 사람과 끝낸 목표', next: { title: '목표에 현실 반영하기', body: f.nextSuggestion },
    };
    writing.cards = Object.fromEntries(writing.cards.map(({ memberId, ...card }) => [memberId, card]));
    const firstId = f.people[0].id, secondId = f.people[1]?.id;
    const schema = request.text.format.schema.properties;
    assert.deepEqual(schema.cards.required, f.people.map(p => p.id));
    assert.equal(schema.cards.additionalProperties, false);
    Object.values(schema.cards.properties).forEach(card => {
      assert.equal(card.properties.comment.type, 'string');
      assert.ok(!('minLength' in card.properties.comment), 'Validate prose length after decoding instead of forcing padding');
      assert.ok(!('evidenceIds' in card.properties), 'The model cannot assign or rewrite evidence');
    });
    assert.ok(!('summary' in schema) && !('pattern' in schema), 'Calculated summaries cannot be replaced by AI');
    if (fakeKind === 'wrong-member') { writing.cards['secret-member'] = writing.cards[firstId]; delete writing.cards[firstId]; }
    if (fakeKind === 'invented-number') writing.cards[firstId].comment += ' 99번 실패했습니다.';
    if (fakeKind === 'repeated-title') writing.cards[secondId].title = writing.cards[firstId].title;
    if (fakeKind === 'format-fragment') writing.cards[firstId].comment += '}],';
    if (fakeKind === 'repeated-body') writing.cards[secondId].comment = writing.cards[firstId].comment;
    if (fakeKind === 'too-long') writing.cards[firstId].comment = '가'.repeat(501);
    if (fakeKind === 'too-short') writing.cards[firstId].comment = '기록을 더 남겨 주세요.';
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(writing) }] }] });
  },
});
const modules = new Map();
function synthetic(name, exports) {
  const mod = new SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context, identifier: name });
  modules.set(name, mod); return mod;
}
synthetic('@/lib/runtime', { env: { DB } });
modules.set(resolve(root, 'lib/runtime.ts'), modules.get('@/lib/runtime'));
synthetic('@/app/member-auth', { getMemberSession: async () => session, sameOrigin: async request => request.headers.get('origin') === 'https://planner.test' });
async function load(name) {
  if (modules.has(name)) return modules.get(name);
  const mod = new SourceTextModule(ts.transpileModule(readFileSync(name, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText, { context, identifier: name });
  modules.set(name, mod);
  await mod.link(async (specifier, parent) => {
    if (modules.has(specifier)) return modules.get(specifier);
    if (!specifier.startsWith('@/') && !specifier.startsWith('.')) return synthetic(specifier, await import(specifier));
    let file = specifier.startsWith('@/') ? resolve(root, specifier.slice(2)) : resolve(dirname(parent.identifier), specifier);
    if (!file.endsWith('.ts')) file += '.ts';
    return load(file);
  });
  return mod;
}
async function api(path) { const mod = await load(resolve(root, path)); await mod.evaluate(); return mod.namespace; }
const calculations = await api('lib/group-report.ts');
const { reportWindow, moveReportPeriod, validReportDate, buildReportFacts } = calculations;
const plain = object => JSON.parse(JSON.stringify(object));
assert.deepEqual(plain(reportWindow('weekly', '2027-01-01', '2027-01-05')), { start: '2026-12-28', end: '2027-01-03', through: '2027-01-03', partial: false });
assert.equal(reportWindow('monthly', '2024-02-12', '2024-03-01').end, '2024-02-29');
assert.equal(reportWindow('yearly', '2026-11-16', '2026-11-16').through, '2026-11-16');
assert.equal(moveReportPeriod('yearly', '2026-11-16', -1), '2025-01-01');
assert.equal(moveReportPeriod('monthly', '2026-01-31', -1), '2025-12-01');
assert.equal(validReportDate('2026-02-29'), false); assert.equal(validReportDate('2024-02-29'), true); assert.equal(validReportDate('9999-01-01'), false);
const person = { userId: 'alice', name: '민서', avatar: null, joinedAt: '2026-01-01T00:00:00Z' };
const goal = { id: 'g', scope: 'personal', userId: 'alice', title: '독서', period: 'daily', target: 1, unit: '회', visibility: 'group', createdAt: '2026-11-08T16:00:00Z' };
const records = Array.from({ length: 7 }, (_, i) => ({ scope: 'personal', goalId: 'g', userId: 'alice', date: `2026-11-${String(9 + i).padStart(2, '0')}`, amount: 1 }));
let facts = buildReportFacts({ members: [person], goals: [goal], records }, 'weekly', '2026-11-09', '2026-11-16');
assert.equal(facts.done, 7); assert.equal(facts.total, 7); assert.equal(facts.people[0].streak, 7);
facts = buildReportFacts({ members: [person], goals: [goal], records }, 'weekly', '2026-11-09', '2026-11-11');
assert.equal(facts.total, 2, 'Today is an unfinished day, not a missed goal'); assert.equal(facts.recordCount, 3);
facts = buildReportFacts({ members: [person], goals: [{ ...goal, period: 'monthly' }], records }, 'weekly', '2026-11-09', '2026-11-16');
assert.equal(facts.total, 0, 'A week cannot judge an unfinished monthly goal');
facts = buildReportFacts({ members: [person], goals: [{ ...goal, visibility: 'private' }], records }, 'weekly', '2026-11-09', '2026-11-16');
assert.equal(facts.recordCount, 0); assert.equal(facts.total, 0);
console.log('PASS: KST eligibility, leap year, year/week boundaries, unfinished cycles, private goal exclusion');

const { validateReportWriting, reportEditorialAssignments, reportEditorialInput } = await api('lib/report-ai.ts');
const voiceBase = buildReportFacts({ members: [person], goals: [goal], records }, 'weekly', '2026-11-09', '2026-11-16');
for (const traits of [
  { records: 0, activeDays: 0, streak: 0, done: 0, total: 0, rate: null },
  { records: 2, activeDays: 1, streak: 1, done: 1, total: 7, rate: 14 },
  { records: 5, done: 1, total: 7, rate: 14 },
  { sundayPercent: 80, done: 4, total: 7, rate: 57 },
  { latePercent: 80, done: 4, total: 7, rate: 57 },
  { done: 7, total: 7, rate: 100 },
  { records: 7, previousComparable: true, previousRecords: 20, done: 4, total: 7, rate: 57 },
  { records: 20, previousComparable: true, previousRecords: 7, done: 4, total: 7, rate: 57 },
  { streak: 6, done: 4, total: 7, rate: 57 },
  { streak: 2, done: 4, total: 7, rate: 57 },
]) {
  const sample = plain(voiceBase);
  sample.people = Array.from({ length: 6 }, (_, i) => {
    const p = { ...plain(voiceBase.people[0]), ...traits, id: `m${i}`, name: `멤버${i}` };
    p.facts = p.facts.map(f => ({ ...f, id: f.id.replace('m0-', `m${i}-`) }));
    if (!p.facts.some(f => f.id.endsWith('-previous'))) p.facts.push({ id: `${p.id}-previous`, label: `이전 ${p.previousRecords}건, 이번 ${p.records}건` });
    return p;
  });
  const writing = calculations.ruleReport(sample);
  validateReportWriting(writing, sample);
  const withTrailingSyntax = plain(writing); withTrailingSyntax.cards[0].comment += '}],';
  assert.equal(validateReportWriting(withTrailingSyntax, sample).cards[0].comment, writing.cards[0].comment);
  assert.equal(new Set(writing.cards.map(c => c.title)).size, 6, 'Identical member patterns still need distinct titles');
  assert.equal(new Set(writing.cards.map(c => c.comment)).size, 6, 'Identical member patterns still need distinct commentary');
  assert.ok(writing.cards.every(c => c.comment.includes('\n\n') && c.comment.length >= 120 && c.comment.length <= 600));
  assert.deepEqual(plain(calculations.ruleReport(sample)), plain(writing), 'Refreshing identical data must not randomly change commentary');
  const repeated = plain(writing); repeated.cards[1].title = repeated.cards[0].title + '!';
  assert.throws(() => validateReportWriting(repeated, sample), /repeats/);
}
console.log('PASS: six-member title/body variety across ten patterns, detailed paragraphs, evidence validation, stable results');

for (const [range, anchor] of [['weekly', '2026-12-28'], ['monthly', '2026-12-01'], ['yearly', '2026-01-01']]) {
  for (let count = 1; count <= 6; count++) {
    const sample = plain(voiceBase); sample.range = range;
    sample.window = plain(reportWindow(range, anchor, '2030-01-01'));
    sample.people = Array.from({ length: count }, (_, i) => ({ ...plain(voiceBase.people[0]), id: `m${i}` }));
    const assigned = plain(reportEditorialAssignments(sample));
    const counts = ['dry', 'friend', 'direct'].map(id => assigned.filter(item => item.tone.id === id).length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, 'Tone allocation must remain balanced for every roster size');
    assert.equal(new Set(assigned.map(item => item.frame.motif)).size, count, 'Every member needs a distinct metaphor');
    assert.equal(new Set(assigned.map(item => item.frame.ending)).size, count, 'Every member needs a distinct ending direction');
    sample.people.forEach(p => { p.records++; });
    assert.deepEqual(plain(reportEditorialAssignments(sample)), assigned, 'Refreshing or editing records cannot reshuffle tones');
    const seen = assigned.map(item => new Set([item.tone.id]));
    for (let step = 1; step <= 2; step++) {
      sample.window = plain(reportWindow(range, moveReportPeriod(range, anchor, step), '2030-01-01'));
      reportEditorialAssignments(sample).forEach((item, i) => seen[i].add(item.tone.id));
    }
    assert.ok(seen.every(tones => tones.size === 3), 'Every member cycles through all three voices, including year boundaries');
  }
}
const styleInput = reportEditorialInput(voiceBase);
assert.equal(styleInput.people[0].editorialStyle.memberId, voiceBase.people[0].id);
console.log('PASS: balanced tone rotation for one to six members, distinct metaphors/endings, stable refresh, week/month/year rollover');

function insert(table, row) { sql.prepare(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row)); }
insert('groups', { id: 'report-test', name: '리포트 테스트', invite_code: 'TESTREPO', owner_id: 'alice', created_at: '2026-01-01T00:00:00Z' });
for (const user of ['alice', 'bob', 'kicked']) insert('members', { group_id: 'report-test', user_id: user, name: user === 'alice' ? '민서' : user === 'bob' ? '지우' : '이전멤버', joined_at: '2026-01-01T00:00:00Z', kicked_at: user === 'kicked' ? '2026-11-01' : null });
for (const [id, user, visibility, deleted] of [['public', 'alice', 'group', null], ['secret', 'alice', 'private', null], ['other-private', 'bob', 'private', null], ['deleted', 'alice', 'group', '2026-11-15'], ['kicked-goal', 'kicked', 'group', null]]) {
  insert('goals', { id, group_id: 'report-test', user_id: user, title: id === 'secret' ? 'PRIVATE-SECRET-TITLE' : id, period: 'daily', target: 1, target_value: 1, unit: '회', visibility, deleted_at: deleted, created_at: '2026-01-01T00:00:00Z' });
  for (let day = '2026-09-01'; day <= '2026-11-15'; day = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10)) insert('checkins', { goal_id: id, date: day, amount: 1, created_at: day });
}
insert('shared_goals', { id: 'shared', group_id: 'report-test', creator_id: 'alice', title: '공동 운동', period: 'weekly', target: 5, unit: '회', created_at: '2026-01-01T00:00:00Z' });
for (const [user, target] of [['alice', 1.2], ['bob', 5]]) {
  insert('shared_participants', { goal_id: 'shared', user_id: user, target, target_value: target, joined_at: '2026-01-01T00:00:00Z' });
  insert('shared_checkins', { goal_id: 'shared', user_id: user, date: '2026-11-10', amount: 1.2, created_at: '2026-11-10' });
}
const route = await api('app/api/reports/route.ts');
const sourceApi = await api('lib/report-source.ts');
await sourceApi.loadReportSource('report-test', 'weekly', '2026-11-09', '2026-11-16');
const req = (body = {}, origin = 'https://planner.test') => new Request('https://planner.test/api/reports', { method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ groupId: 'report-test', range: 'weekly', anchor: '2026-11-09', ...body }) });
const run = async body => { const r = await route.POST(req(body)); assert.equal(r.status, 200); return r.json(); };
session = null; assert.equal((await route.POST(req())).status, 401);
session = { groupId: 'report-test', userId: 'alice', name: '민서' };
assert.equal((await route.POST(req({}, 'https://elsewhere.test'))).status, 403);
assert.equal((await route.POST(req({ groupId: 'another-group' }))).status, 403);
assert.equal((await route.POST(req({ anchor: '2026-11-17' }))).status, 400);
assert.equal((await route.POST(req({ anchor: '2026-02-30' }))).status, 400);
assert.equal((await route.POST(req({ range: 'all' }))).status, 400);
assert.equal((await route.POST(new Request('https://planner.test/api/reports', { method: 'POST', headers: { Origin: 'https://planner.test' }, body: 'null' }))).status, 400);
for (const [range, anchor] of [['weekly', '2026-11-16'], ['monthly', '2026-11-01'], ['yearly', '2026-01-01']]) {
  const beforeQueries = queries;
  const rejected = await route.POST(req({ range, anchor }));
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /완전히 끝난 뒤/);
  assert.equal(queries, beforeQueries, 'Open periods must not read records or return cached reports');
  assert.equal(calls, 0, 'Open periods must not call OpenAI');
}
const normalNow = now;
for (const [range, anchor, lastDay] of [['weekly', '2026-11-09', '2026-11-15'], ['monthly', '2026-10-01', '2026-10-31'], ['yearly', '2026-01-01', '2026-12-31'], ['monthly', '2024-02-01', '2024-02-29']]) {
  now = Date.parse(`${lastDay}T14:59:59.999Z`);
  const beforeQueries = queries;
  assert.equal((await route.POST(req({ range, anchor }))).status, 400, `${range} must stay closed through its final KST day`);
  assert.equal(queries, beforeQueries);
  now++;
  const opened = await run({ range, anchor });
  assert.equal(opened.facts.window.partial, false, `${range} opens at the next KST midnight`);
  assert.equal(opened.facts.window.through, lastDay);
}
now = normalNow;
console.log('PASS: completed periods only, no early record/cache/API access, exact KST week/month/year/leap-day rollover');
let report = await run();
assert.equal(report.mode, 'rules'); assert.equal(calls, 0); assert.equal(report.facts.recordCount, 9); assert.equal(report.facts.people.length, 2);
assert.equal(report.facts.people[0].done, 8, 'Participant decimal target uses their own amount');
assert.equal(report.facts.people[1].done, 0);
assert.ok(!JSON.stringify(report).includes('PRIVATE-SECRET-TITLE'));
const snapshot = () => JSON.stringify(['goals', 'checkins', 'shared_goals', 'shared_checkins', 'members'].map(table => sql.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
const original = snapshot();
environment.OPENAI_API_KEY = 'test-only-not-a-real-key';
report = await run(); assert.equal(report.mode, 'ai'); assert.equal(calls, 1); assert.equal(report.cached, false);
assert.ok(!lastInput.input.includes('PRIVATE-SECRET-TITLE')); assert.ok(!lastInput.input.includes('avatar')); assert.ok(!lastInput.input.includes('alice'));
for (const p of JSON.parse(lastInput.input).people) assert.equal(report.writing.cards.find(c => c.memberId === p.id).comment.split('\n\n')[0], p.verifiedParagraph, 'The factual paragraph must remain exact');
assert.equal(report.writing.summary, calculations.ruleReport(report.facts).summary);
assert.equal(report.writing.pattern.comment, calculations.ruleReport(report.facts).pattern.comment);
report = await run(); assert.equal(report.mode, 'ai'); assert.equal(report.cached, true); assert.equal(calls, 1);
assert.equal(snapshot(), original, 'Reports never change existing records');
sql.prepare("UPDATE goals SET title = 'NEW-PRIVATE-TITLE' WHERE id = 'secret'").run();
report = await run(); assert.equal(report.cached, true); assert.equal(calls, 1, 'Private edits must not change a public report cache');
sql.prepare("UPDATE checkins SET amount=2 WHERE goal_id='public' AND date='2026-11-10'").run();
report = await run(); assert.equal(report.cached, false); assert.equal(calls, 2, 'Public edits invalidate cached results');
for (const [kind, expected] of [['failure', /요청 한도/], ['incomplete', /끝까지 생성/], ['wrong-member', /멤버/], ['invented-number', /검증/], ['repeated-title', /반복/], ['repeated-body', /반복/], ['format-fragment', /기호/], ['too-long', /분량/], ['too-short', /분량/], ['auth', /키 인증/], ['credit', /크레딧 또는 결제 한도/], ['permission', /호출 권한/], ['model', /모델을 사용할 수 없/], ['timeout', /대기 시간/]]) {
  fakeKind = kind; sql.exec('DELETE FROM group_report_cache; DELETE FROM group_report_attempts'); report = await run(); assert.equal(report.mode, 'rules'); assert.match(report.notice, expected);
  assert.ok(!JSON.stringify(report).includes('SECRET-PROVIDER-DETAIL'));
}
console.log('PASS: auth, group scope, private/deleted/kicked exclusion, per-member decimal goals, cache reuse/invalidation, API failure/refusal validation');

fakeKind = 'hold'; sql.exec('DELETE FROM group_report_cache; DELETE FROM group_report_attempts');
const pending = run();
while (!release) await new Promise(resolve => setTimeout(resolve, 1));
const beforeConcurrent = calls;
const second = await run(); assert.equal(second.mode, 'rules'); assert.equal(calls, beforeConcurrent);
release(); assert.equal((await pending).mode, 'ai'); release = undefined;
fakeKind = 'success'; sql.exec('DELETE FROM group_report_cache; DELETE FROM group_report_attempts');
const anchors = ['2026-11-09', '2026-11-02', '2026-10-26', '2026-10-19', '2026-10-12', '2026-10-05'];
for (const anchor of anchors) assert.equal((await run({ anchor })).mode, 'ai');
assert.equal((await run({ range: 'monthly', anchor: '2026-10-01' })).mode, 'ai');
assert.equal((await run({ range: 'monthly', anchor: '2026-09-01' })).mode, 'ai');
const beforeLimit = calls;
report = await run({ anchor: '2026-09-28' }); assert.equal(report.mode, 'rules'); assert.equal(calls, beforeLimit);
report = await run(); assert.equal(report.cached, true, 'Cached reports remain available after the quota');
session.name = '방문자-123'; sql.exec('DELETE FROM group_report_cache; DELETE FROM group_report_attempts');
report = await run(); assert.equal(report.mode, 'rules'); assert.equal(calls, beforeLimit);
console.log('PASS: concurrent request deduplication, persisted daily quota, cached access after quota, visitor budget isolation');
// Independent public rooms share one daily AI allowance, while the manager's
// original room still uses its own allowance and each room has its own cache.
const publicA = 'demo-copy-' + 'a'.repeat(32);
const publicB = 'demo-copy-' + 'b'.repeat(32);
const ownerGroup = 'course-demo-20261006';
const { DEMO_REPORT_QUOTA } = await api('lib/demo-copy-lifecycle.ts');
for (const groupId of [publicA, publicB, ownerGroup]) {
  const isCopy = groupId !== ownerGroup;
  const userId = groupId + '-member';
  sql.prepare('INSERT OR IGNORE INTO groups (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)').run(groupId, 'quota fixture', isCopy ? 'copy:' + groupId : 'quota-fixture-only', userId, new Date(now).toISOString());
  insert('members', { group_id: groupId, user_id: userId, name: '지우', joined_at: '2026-01-01' });
  insert('goals', { id: groupId + '-goal', group_id: groupId, user_id: userId, title: '독서', period: 'daily', target: 1, unit: '회', visibility: 'group', created_at: '2026-01-01' });
  for (const date of ['2026-11-09', '2026-11-10', '2026-11-11']) insert('checkins', { goal_id: groupId + '-goal', date, amount: 1, created_at: date });
}
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date(now));
for (let i = 0; i < 7; i++) insert('group_report_attempts', { id: 'prior-' + i, cache_key: 'prior-' + i, group_id: DEMO_REPORT_QUOTA, day: today, created_at: new Date(now).toISOString(), status: 'failed' });
async function visitReport(groupId) {
  session = { groupId, userId: groupId + '-member', name: '지우' };
  return run({ groupId });
}
const beforePublic = calls;
assert.equal((await visitReport(publicA)).mode, 'ai');
assert.equal((await visitReport(publicB)).mode, 'rules');
assert.equal(calls, beforePublic + 1, 'A fresh copy must not gain eight more paid requests');
assert.equal((await visitReport(ownerGroup)).mode, 'ai');
assert.equal((await visitReport(publicA)).cached, true);
assert.equal(calls, beforePublic + 2, 'Manager quota stays separate and cached visits incur no cost');
console.log('PASS: daily AI attempts shared across disposable copies, independent owner allowance, per-copy caches');
console.log('All report tests passed (no live API calls).');

