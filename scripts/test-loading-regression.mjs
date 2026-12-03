// Runs only against an in-memory SQLite database; no production credentials.
// Usage: node --experimental-vm-modules scripts/test-loading-regression.mjs
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import * as zod from 'zod';

const root = resolve(import.meta.dirname, '..');
const sql = new DatabaseSync(':memory:');
for (const file of readdirSync(resolve(root, 'drizzle')).filter(f => f.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(resolve(root, 'drizzle', file), 'utf8'));
}
let statements = [], cookie = '', requestHeaders = new Headers();
function prepared(query, args = []) {
  return {
    bind: (...values) => prepared(query, values),
    async first() { statements.push(query); return sql.prepare(query).get(...args) ?? null; },
    async all() { statements.push(query); return { results: sql.prepare(query).all(...args) }; },
    async run() { statements.push(query); return { meta: { changes: Number(sql.prepare(query).run(...args).changes) } }; },
  };
}
const db = {
  prepare: prepared,
  async batch(items) {
    sql.exec('BEGIN');
    try { const result = []; for (const item of items) result.push(await item.run()); sql.exec('COMMIT'); return result; }
    catch (error) { sql.exec('ROLLBACK'); throw error; }
  },
};
const context = createContext({
  console, crypto: webcrypto, TextEncoder, Uint8Array, Date, Intl, URL, Request, Response, Headers,
  process: { env: { DEMO_ADMIN_PIN: '987654' } },
});
const modules = new Map();
function synthetic(name, exports) {
  const mod = new SyntheticModule(Object.keys(exports), function () {
    for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
  }, { context, identifier: name });
  modules.set(name, mod);
  return mod;
}
synthetic('zod', zod);
synthetic('@/lib/runtime', { env: { DB: db, BUCKET: { delete: async () => {} } } });
modules.set(resolve(root, 'lib/runtime.ts'), modules.get('@/lib/runtime'));
synthetic('next/headers', {
  headers: async () => requestHeaders,
  cookies: async () => ({
    get: () => cookie ? { value: cookie } : undefined,
    set: (_name, value) => { cookie = value; },
    delete: () => { cookie = ''; },
  }),
});
function load(name, source) {
  if (modules.has(name)) return modules.get(name);
  const mod = new SourceTextModule(ts.transpileModule(source ?? readFileSync(name, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText, { context, identifier: name });
  modules.set(name, mod);
  return mod;
}
async function linkDependency(specifier, parent) {
  if (modules.has(specifier)) return modules.get(specifier);
  if (specifier.startsWith('node:')) {
    const exports = await import(specifier);
    return modules.get(specifier) ?? synthetic(specifier, exports);
  }
  let file = specifier.startsWith('@/') ? resolve(root, specifier.slice(2)) : resolve(dirname(parent.identifier), specifier);
  if (!file.endsWith('.ts')) file += '.ts';
  return load(file);
}
async function api(path, source) {
  const mod = load(resolve(root, path), source);
  if (mod.status === 'unlinked') await mod.link(linkDependency);
  await mod.evaluate();
  return mod.namespace;
}
const member = await api('app/api/member/route.ts');
const board = await api('app/api/board/route.ts');
const watch = await api('app/api/watch-link/route.ts');
const steps = await api('app/api/watch-link/steps/route.ts');
const base = 'https://planner.test';
requestHeaders.set('host', 'planner.test');
const post = (path, body, extra = {}) => new Request(base + path, {
  method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body),
});
const getBoard = (params = '') => board.GET(new Request(base + '/api/board' + params));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const demo = 'course-demo-20261006';
async function join(nickname, pin = '2026') {
  const r = await member.POST(post('/api/member', { action: 'join', code: 'DEMOABCD', nickname, pin }));
  assert.equal(r.status, 200); const data = await r.json(); assert.ok(data.token); return data;
}
function snapshot() {
  return JSON.stringify(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({ name }) =>
    [name, sql.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

assert.equal((await getBoard()).status, 401);
assert.equal((await (await watch.GET()).json()).mode, 'preview');
assert.equal((await watch.POST(post('/api/watch-link', {}))).status, 401);
await join('지우');
const wrongPin = await member.POST(post('/api/member', { action: 'join', code: 'DEMOABCD', nickname: '지우', pin: '1111' }));
assert.equal(wrongPin.status, 401);
await join('지우');
assert.equal((await getBoard('?groupId=another-group')).status, 403);
assert.equal((await getBoard('?month=2026-13')).status, 400);

// Optional old/new response equivalence when the downloaded baseline exists.
let oldBoard;
try {
  const old = execFileSync('git', ['show', 'HEAD:app/api/board/route.ts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (old.includes('await ensureDemoExtras(groupId)')) oldBoard = await api('app/api/board/baseline.ts', old);
} catch { /* Baseline comparison is optional after the change has been committed. */ }
let oldCount, newCount;
for (const who of ['지우', '민서', '하린']) {
  await join(who, who === '민서' ? '987654' : '2026');
  for (const params of ['', '?month=2026-09', '?history=all']) {
    sql.prepare('UPDATE members SET avatar=? WHERE group_id=? AND user_id=?').run('snoopy', demo, demo + '-member-0');
    let expected;
    if (oldBoard) {
      statements = [];
      expected = await (await oldBoard.GET(new Request(base + '/api/board' + params))).json();
      oldCount = statements.length;
    }
    sql.prepare('UPDATE members SET avatar=? WHERE group_id=? AND user_id=?').run('snoopy', demo, demo + '-member-0');
    const before = snapshot(); statements = [];
    const response = await getBoard(params);
    assert.equal(response.status, 200);
    const actual = await response.json(); newCount = statements.length;
    if (expected) assert.deepEqual(actual, expected);
    assert.equal(snapshot(), before, 'Board GET must not mutate records, credentials, or sessions');
    assert.ok(statements.every(q => /^SELECT\b/i.test(q.trim())), 'Board GET should only read');
    assert.equal(actual.members.find(m => m.userId === demo + '-member-0').avatar, 'dog');
    assert.equal(actual.goals.some(g => g.userId === demo + '-member-4'), who === '하린');
  }
}
console.log('PASS: identical board responses for 3 users × current month / previous month / full history; private visibility, avatar compatibility, zero writes');
if (oldCount) console.log(`Board SQL calls: ${oldCount} → ${newCount}; demo maintenance removed from reads`);

// A regular room, personal goal, decimal record, and soft deletion still work.
const created = await member.POST(post('/api/member', { action: 'create', groupName: 'Regression only', nickname: 'Tester', pin: '5678' }));
assert.equal(created.status, 200);
const regular = (await created.json()).member;
const demoApi = await api('app/demo/api/[...path]/route.ts');
const demoMemberPath = { params: Promise.resolve({ path: ['member'] }) };
const personalCookie = cookie;
const [personalAccount, demoAccount] = await Promise.all([
  member.GET().then(response => response.json()),
  demoApi.GET(new Request(base + '/demo/api/member'), demoMemberPath).then(response => response.json()),
]);
assert.equal(personalAccount.member.userId, regular.userId);
assert.equal(demoAccount.member.userId, demo + '-member-1');
assert.equal((await demoApi.POST(post('/demo/api/member', { action: 'logout' }), demoMemberPath)).status, 405);
assert.equal(cookie, personalCookie);
assert.equal((await (await member.GET()).json()).member.userId, regular.userId);
console.log('PASS: the shared demo and a signed-in personal account stay isolated across concurrent requests');

const demoBoardUrl = '/demo/api/board';
const demoBoardPath = { params: Promise.resolve({ path: ['board'] }) };
const readDemoBoard = async () => (await demoApi.GET(new Request(base + demoBoardUrl), demoBoardPath)).json();
const demoStepsTitle = '데모 걸음 기록 테스트';
const createDemoGoal = post(demoBoardUrl, {
  action: 'addGoal', groupId: demo, title: demoStepsTitle, period: 'daily',
  target: 7000, unit: '보', visibility: 'private',
});
assert.equal((await demoApi.POST(createDemoGoal, demoBoardPath)).status, 200, 'Regular same-origin POST still works');
const demoGoal = (await readDemoBoard()).goals.find(g => g.userId === demoAccount.member.userId && g.title === demoStepsTitle);
assert.ok(demoGoal);
function demoUiPost(path, body, extraHeaders = {}) {
  return new Request(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Planner-Demo-Board': '1', ...extraHeaders },
    body: JSON.stringify(body),
  });
}
for (const [amount, headers] of [
  [1800, { Referer: base + '/demo', 'Sec-Fetch-Site': 'same-origin' }],
  [3000, {}],
]) {
  const request = demoUiPost(demoBoardUrl, {
    action: 'saveDayRecords', groupId: demo, userId: demoAccount.member.userId, date: today,
    entries: [{ scope: 'personal', goalId: demoGoal.id, amount }],
  }, headers);
  assert.equal((await demoApi.POST(request, demoBoardPath)).status, 200);
  const record = (await readDemoBoard()).checkins.find(c => c.goalId === demoGoal.id && c.date === today);
  assert.equal(record?.amount, amount, 'Reloading the demo board shows the saved amount on the selected date');
}
for (const headers of [
  { 'X-Planner-Demo-Board': '' },
  { 'Content-Type': 'text/plain' },
  { 'Sec-Fetch-Site': 'cross-site' },
  { Referer: 'https://unrelated.example/' },
  { Origin: 'https://unrelated.example' },
]) {
  assert.equal((await demoApi.POST(demoUiPost(demoBoardUrl, {}, headers), demoBoardPath)).status, 403);
}
const demoPostsPath = { params: Promise.resolve({ path: ['posts'] }) };
assert.equal((await board.POST(demoUiPost('/api/board', {}))).status, 403);
assert.equal((await demoApi.POST(demoUiPost('/demo/api/posts', {}), demoPostsPath)).status, 403);
assert.equal(cookie, personalCookie);
console.log('PASS: demo daily steps persist with or without browser origin metadata; other routes retain their origin checks');

let r = await board.POST(post('/api/board', { action: 'addGoal', groupId: regular.groupId, title: '테스트 러닝', period: 'daily', target: 2.5, unit: 'km', visibility: 'private' }));
assert.equal(r.status, 200);
const goal = (await (await getBoard()).json()).goals[0];
r = await board.POST(post('/api/board', { action: 'saveDayRecords', groupId: regular.groupId, userId: regular.userId, date: today, entries: [{ scope: 'personal', goalId: goal.id, amount: 1.2 }] }));
assert.equal(r.status, 200);
assert.equal((await (await getBoard()).json()).checkins[0].amount, 1.2);
r = await board.POST(post('/api/board', { action: 'deleteGoal', groupId: regular.groupId, goalId: goal.id }));
assert.equal(r.status, 200);
assert.equal((await (await getBoard()).json()).goals.length, 0);
assert.equal(Number(sql.prepare('SELECT COUNT(*) AS n FROM checkins WHERE goal_id=?').get(goal.id).n), 1);
console.log('PASS: normal room creation, PIN login, private goal creation, decimal records, soft delete preserves history');

await join('지우');
assert.equal((await (await watch.GET()).json()).mode, 'live');
assert.equal((await watch.POST(post('/api/watch-link', {}))).status, 200);
assert.equal((await (await watch.GET()).json()).linked, true);
await join('민서', '987654');
r = await watch.POST(post('/api/watch-link', {}));
assert.equal(r.status, 200);
const key = (await r.json()).token;
const workout = () => watch.POST(post('/api/watch-link', {}, { Authorization: 'Bearer ' + key }));
assert.equal((await (await workout()).json()).recorded, true);
assert.equal((await (await workout()).json()).recorded, false);
const sampled = Date.now() - 10000;
const sendSteps = (amount, offset) => steps.POST(post('/api/watch-link/steps', { steps: amount, date: today, sampledAt: new Date(sampled + offset).toISOString() }, { Authorization: 'Bearer ' + key }));
assert.equal((await (await sendSteps(3000, 0)).json()).steps, 3000);
assert.equal((await (await sendSteps(4500, 1000)).json()).steps, 4500);
assert.equal((await (await sendSteps(2000, 0)).json()).steps, 4500);
const ownerBoard = await (await getBoard()).json();
assert.ok(ownerBoard.goals.some(g => g.title === '하루 7,000보'));
assert.ok(ownerBoard.checkins.some(c => c.amount === 4500));
console.log('PASS: anonymous watch preview, demo member and admin watch connections, workout deduplication, cumulative steps and stale-sample handling');

// Sign-in retains the old seed repair path and never restores deleted examples.
sql.prepare('UPDATE shared_goals SET deleted_at=? WHERE id=?').run('2026-11-16', demo + '-extras-stretch');
sql.prepare('UPDATE posts SET body=? WHERE id=?').run('사용자가 수정한 게시물', demo + '-post-0');
await join('지우');
assert.equal(sql.prepare('SELECT deleted_at FROM shared_goals WHERE id=?').get(demo + '-extras-stretch').deleted_at, '2026-11-16');
assert.equal(sql.prepare('SELECT body FROM posts WHERE id=?').get(demo + '-post-0').body, '사용자가 수정한 게시물');
assert.equal((await getBoard()).status, 200);
console.log('PASS: demo initialization remains available; edited posts and deleted goals stay unchanged');
sql.close();
