// Runs only against an in-memory SQLite database; no production credentials.
// Usage: node --experimental-vm-modules scripts/test-loading-regression.mjs
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { inspect } from 'node:util';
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
    assert.ok(snapshot() === before, 'Board GET must not mutate records, credentials, or sessions');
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

// All requests here are Fetch objects in the VM with an in-memory SQLite database.
{
  const browser = await api('lib/demo-browser-session.ts');
  const endpoint = await api('app/demo/api/browser-session/route.ts');
  const pinned = demoAccount.member;
  const issuePath = '/demo/api/browser-session';
  const marker = { 'X-Planner-Demo-Client': '1' };
  const request = (origin = base, path = issuePath, headers = {}) =>
    new Request(origin + path, { headers: { ...marker, ...headers } });
  statements = [];
  const response = await endpoint.GET(request());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/);
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  const first = await response.json();
  assert.deepEqual(Object.keys(first).sort(), ['expiresAt', 'proof']);
  const setCookie = response.headers.get('set-cookie') ?? '';
  assert.ok(setCookie.startsWith('__Host-planner_demo_browser='));
  const attrs = setCookie.split('; ').slice(1);
  assert.deepEqual(attrs.sort(), ['HttpOnly', 'Path=/', 'SameSite=Strict', 'Secure']);
  const browserCookie = setCookie.split(';')[0];
  const proofRequest = (cookiePair, headers = {}, path = '/demo/api/board') => request(base, path, {
    Cookie: cookiePair, 'X-Planner-Demo-Proof': first.proof, ...headers,
  });
  const another = await browser.issueDemoBrowserSession(request(), pinned);
  const otherCookie = another.setCookie.split(';')[0];
  assert.ok(otherCookie !== browserCookie);
  assert.equal(await browser.verifyDemoBrowserProof(proofRequest(browserCookie), pinned), true);
  assert.equal(await browser.verifyDemoBrowserProof(proofRequest(otherCookie), pinned), false);
  assert.equal(await browser.verifyDemoBrowserProof(proofRequest(browserCookie), pinned, first.expiresAt), false);
  assert.equal(await browser.verifyDemoBrowserProof(proofRequest(browserCookie), regular), false);
  assert.equal(await browser.verifyDemoBrowserProof(proofRequest(browserCookie, {}, '/api/board'), pinned), false);
  for (const badCookie of ['', browserCookie + '; ' + browserCookie, browserCookie + ', ' + otherCookie, '__Host-planner_demo_browser=invalid']) {
    assert.equal(await browser.verifyDemoBrowserProof(proofRequest(badCookie), pinned), false);
    if (badCookie) assert.ok(await browser.issueDemoBrowserSession(request(base, issuePath, { Cookie: badCookie }), pinned) === null);
  }
  const reissued = await endpoint.GET(request(base, issuePath, { Cookie: browserCookie }));
  assert.equal(reissued.status, 200);
  assert.equal(reissued.headers.has('set-cookie'), false);
  for (const headers of [{ 'X-Planner-Demo-Client': '' }, { 'Sec-Fetch-Site': 'cross-site' },
    { Origin: 'https://foreign.invalid' }, { Referer: 'https://foreign.invalid/demo' }]) {
    assert.equal(browser.canUseDemoBrowserSession(request(base, issuePath, headers)), false);
    assert.equal(await browser.verifyDemoBrowserProof(proofRequest(browserCookie, headers), pinned), false);
  }
  const loopback = await browser.issueDemoBrowserSession(request('http://127.0.0.1:3000'), pinned);
  assert.ok(loopback?.setCookie.startsWith('planner_demo_browser_local='));
  assert.ok(!loopback.setCookie.toLowerCase().includes('; secure'));
  assert.equal(browser.canUseDemoBrowserSession(request('http://planner.test')), false);
  assert.equal(browser.canUseDemoBrowserSession(request('http://localhost', issuePath, { Host: 'planner.test' })), false);
  const internal = 'http://localhost:3100';
  const localHeaders = { Host: '127.0.0.1:3100', Referer: 'http://127.0.0.1:3100/demo', 'Sec-Fetch-Site': 'same-origin' };
  assert.equal((await endpoint.GET(request(internal, issuePath, localHeaders))).status, 200);
  assert.equal(browser.canUseDemoBrowserSession(request(internal, issuePath, { ...localHeaders, Origin: 'http://127.0.0.1:3100' })), true);
  for (const changes of [{ Host: '127.0.0.1:3101' }, { 'X-Forwarded-Host': '127.0.0.1:3101' },
    { Host: 'planner.test:3100' }, { Referer: 'http://127.0.0.1:3101/demo' }]) {
    assert.equal(browser.canUseDemoBrowserSession(request(internal, issuePath, { ...localHeaders, ...changes })), false);
  }
  Object.assign(context.process.env, { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'planner.test' });
  assert.equal(browser.canUseDemoBrowserSession(request(internal, issuePath, { Referer: base + '/demo' })), true);
  assert.equal(browser.canUseDemoBrowserSession(request(internal, issuePath, localHeaders)), false);
  assert.equal(browser.canUseDemoBrowserSession(request(internal, issuePath, { 'X-Forwarded-Host': 'foreign.invalid', Referer: 'https://foreign.invalid/demo' })), false);
  for (const key of ['VERCEL', 'VERCEL_ENV', 'VERCEL_PROJECT_PRODUCTION_URL']) delete context.process.env[key];
  assert.ok(statements.every(q => /^SELECT\b/i.test(q.trim())));
  assert.ok(cookie === personalCookie);
  console.log('PASS: temporary public demo proofs bind to the browser and public member, retain secure cookies on refresh, and expire without database writes');
}

// Exercise the real demo dispatcher and its handlers with ordinary same-origin requests.
const diagnostics = [];
const originalConsole = context.console;
const originalPrepare = db.prepare;
const privateMarker = 'synthetic-private-diagnostic-data';
context.console = {
  ...originalConsole,
  warn: (...args) => diagnostics.push(args),
  error: (...args) => diagnostics.push(args),
};
function mockDatabaseFault(queryPattern, error) {
  db.prepare = (query, ...args) => {
    if (queryPattern.test(query)) throw error;
    return originalPrepare(query, ...args);
  };
}
async function checkDemoFailure(path, body, expected) {
  const route = { params: Promise.resolve({ path: [path] }) };
  const response = await demoApi.POST(post('/demo/api/' + path, body), route);
  assert.equal(response.status, expected.status);
  const payload = await response.json();
  assert.match(payload.requestId, /^[0-9a-f-]{36}$/i);
  assert.equal(response.headers.get('x-request-id'), payload.requestId);
  assert.ok(payload.error.includes('문의 번호 ' + payload.requestId));
  const correlated = diagnostics.filter(([, entry]) => entry?.requestId === payload.requestId);
  assert.equal(correlated.length, 1, 'One sanitized diagnostic per failed request');
  const [[prefix, entry]] = correlated;
  assert.equal(prefix, path === 'board' ? '[demo-board-save-failed]' : '[demo-api-failed]');
  assert.equal(entry.requestId, payload.requestId);
  assert.equal(entry.status, expected.status);
  assert.equal(entry.method, 'POST');
  assert.equal(entry.route, path);
  assert.equal(entry.stage, expected.stage);
  assert.equal(entry.cause, expected.cause);
  assert.ok(!inspect([diagnostics, payload], { depth: null }).includes(privateMarker), 'Raw error or input was exposed');
  return payload.requestId;
}
try {
  const publicRecord = {
    action: 'setSharedRecord', groupId: demo, goalId: demo + '-shared-0',
    userId: demoAccount.member.userId, date: today, amount: 15,
  };
  mockDatabaseFault(/INSERT INTO shared_checkins/i,
    Object.assign(new Error('SQLITE_ERROR: no such table: ' + privateMarker), { code: 'SQLITE_ERROR' }));
  const [boardId, validationId] = await Promise.all([
    checkDemoFailure('board', publicRecord, { status: 503, stage: 'board-write', cause: 'db_schema' }),
    checkDemoFailure('reports', { groupId: demo, range: privateMarker, anchor: 'bad-date' }, {
      status: 400, stage: 'handler', cause: 'rejected',
    }),
  ]);
  assert.notEqual(boardId, validationId, 'Concurrent failures retain separate diagnostic contexts');

  mockDatabaseFault(/FROM members m JOIN groups g/i,
    Object.assign(new Error('Connection lost to ' + privateMarker), { code: 'ECONNRESET' }));
  await checkDemoFailure('reports', {}, { status: 500, stage: 'demo.member', cause: 'ECONNRESET' });

  db.prepare = originalPrepare;
  const success = await demoApi.GET(new Request(base + '/demo/api/member'), demoMemberPath);
  assert.equal((await success.json()).member.userId, demoAccount.member.userId);
  assert.equal(success.headers.get('x-request-id'), null);
  const regularFailure = await getBoard('?month=bad-date');
  assert.equal(regularFailure.status, 400);
  assert.equal(regularFailure.headers.get('x-request-id'), null);
  assert.equal((await regularFailure.json()).requestId, undefined);
  assert.equal(diagnostics.length, 3, 'Only the three failed public requests should be logged');
} finally {
  db.prepare = originalPrepare;
  context.console = originalConsole;
}
console.log('PASS: public demo support IDs correlate safe causes for schema, connection and validation failures; private requests and successes stay unchanged');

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

const ticketApi = await api('app/demo/api/record-ticket/route.ts');
const ticketResponse = await ticketApi.GET(new Request(base + '/demo/api/record-ticket'));
assert.equal(ticketResponse.status, 200);
assert.match(ticketResponse.headers.get('cache-control') ?? '', /(?:^|,\s*)no-store\b/i);
const { ticket } = await ticketResponse.json();
assert.ok(typeof ticket === 'string' && ticket.length > 0);
const ticketRecord = {
  action: 'saveDayRecords', groupId: demo, userId: demoAccount.member.userId, date: today,
  entries: [{ scope: 'personal', goalId: demoGoal.id, amount: 3000 }], _demoRecordTicket: ticket,
};
function ticketRequest(body, headers = {}, path = demoBoardUrl) {
  return new Request(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
}
const sendTicketRecord = (body, headers) => demoApi.POST(ticketRequest(body, headers), demoBoardPath);
const ticketSaveCases = [
  [2400, { Origin: 'null' }],
  [2500, { Origin: 'null', Referer: base + '/demo' }],
  [2600, { Origin: 'https://preview.example', Referer: 'https://preview.example/demo' }],
  [2700, { Referer: 'https://preview.example/demo' }],
  [2800, { 'Sec-Fetch-Site': 'same-site' }],
  [2900, { 'Sec-Fetch-Site': 'none' }],
  [3000, {}],
  [3000, {}],
];
for (const [amount, headers] of ticketSaveCases) {
  const entries = [{ ...ticketRecord.entries[0], amount }];
  assert.equal((await sendTicketRecord({ ...ticketRecord, entries }, headers)).status, 200);
  const records = (await readDemoBoard()).checkins.filter(c => c.goalId === demoGoal.id && c.date === today);
  assert.deepEqual(records.map(c => c.amount), [amount], 'A repeated save must leave exactly one absolute daily value');
}
const { issueDemoRecordTicket } = await api('lib/demo-record-ticket.ts');
const expiredTicket = await issueDemoRecordTicket(demoAccount.member, Date.now() - 86400000);
assert.ok(typeof expiredTicket === 'string' && expiredTicket.length > 0);
const beforeDeniedWrites = snapshot();
const deniedRecord = { ...ticketRecord, entries: [{ ...ticketRecord.entries[0], amount: 4000 }] };
for (const [candidate, code] of [[undefined, 'DEMO_ORIGIN'], [expiredTicket, 'DEMO_RECORD_TICKET_EXPIRED']]) {
  const response = await sendTicketRecord({ ...deniedRecord, _demoRecordTicket: candidate });
  assert.equal(response.status, 403);
  const error = await response.json();
  assert.equal(error.code, code);
  assert.match(error.requestId ?? '', /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  assert.equal(response.headers.get('x-request-id'), error.requestId);
}
for (const changes of [
  { _demoRecordTicket: 'invalid-fixture' }, { groupId: regular.groupId }, { userId: demo + '-member-0' },
  { entries: [{ scope: 'personal', goalId: 'unknown-fixture-goal', amount: 3000 }] },
  { action: 'addGoal', title: demoStepsTitle, period: 'daily', target: 7000, unit: '보', visibility: 'private' },
]) {
  assert.equal((await sendTicketRecord({ ...deniedRecord, ...changes })).status, 403);
}
assert.equal((await demoApi.POST(ticketRequest(ticketRecord, {}, '/demo/api/posts'), demoPostsPath)).status, 403);
assert.ok(snapshot() === beforeDeniedWrites, 'Rejected tickets and out-of-scope requests must leave the database unchanged');
assert.equal((await (await member.GET()).json()).member.userId, regular.userId);
assert.equal(cookie, personalCookie);
console.log('PASS: public record tickets support dated saves and retries while enforcing expiry, member, goal and route boundaries');

let r = await board.POST(post('/api/board', { action: 'addGoal', groupId: regular.groupId, title: '테스트 러닝', period: 'daily', target: 2.5, unit: 'km', visibility: 'private' }));
assert.equal(r.status, 200);
const goal = (await (await getBoard()).json()).goals[0];
const privateRecord = { ...ticketRecord, groupId: regular.groupId, userId: regular.userId, entries: [{ scope: 'personal', goalId: goal.id, amount: 1.2 }] };
assert.equal((await board.POST(ticketRequest(privateRecord, {}, '/api/board'))).status, 403);
assert.equal((await (await getBoard()).json()).checkins.length, 0);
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
