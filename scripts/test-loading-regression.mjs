// Runs only against an in-memory SQLite database; no production credentials.
// Usage: node --experimental-vm-modules scripts/test-loading-regression.mjs
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { createHash, randomInt, webcrypto } from 'node:crypto';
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
const privateTestPin = () => String(randomInt(10_000_000, 100_000_000));
const testPins = new Map(['민서', '지우', '하린'].map(name => [name, privateTestPin()]));
const context = createContext({
  console, crypto: webcrypto, TextEncoder, Uint8Array, Date, Intl, URL, Request, Response, Headers, File,
  process: { env: { DEMO_ADMIN_PIN: testPins.get('민서') } },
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
    get: name => {
      if (name === 'harumate_session') return cookie ? { value: cookie } : undefined;
      const token = (requestHeaders.get('cookie') ?? '').split('; ').find(pair => pair.startsWith(name + '='));
      return token ? { value: token.slice(name.length + 1) } : undefined;
    },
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
  if (!/\.(?:ts|mjs)$/.test(file)) file += '.ts';
  return load(file);
}
async function api(path, source) {
  const mod = load(resolve(root, path), source);
  if (mod.status === 'unlinked') await mod.link(linkDependency);
  await mod.evaluate();
  return mod.namespace;
}
// An opener may clone sessionStorage into a different tab. Exercise a fresh
// document's real tab selector on reloads, same-tab links and direct opens.
const tabScript = ts.transpileModule(readFileSync(resolve(root, 'lib/demo-tab.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
async function demoDocument(storage, navigation = 'navigate', path = '/demo') {
  const listeners = new Map();
  const location = new URL(path, 'https://planner.test');
  class LinkElement {
    constructor(href, homeEntry) { this.href = new URL(href, location).href; this.homeEntry = homeEntry; }
    closest() { return this; }
    hasAttribute(key) { return key === 'data-demo-start' && this.homeEntry; }
  }
  const page = createContext({
    crypto: webcrypto, URL, location, Element: LinkElement,
    window: { location, addEventListener: (name, callback) => listeners.set(name, callback) },
    performance: { getEntriesByType: () => [{ type: navigation }] },
    sessionStorage: {
      getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  });
  const mod = new SourceTextModule(tabScript, { context: page });
  await mod.link(linkDependency);
  await mod.evaluate();
  return {
    tab: mod.namespace.startDemoTab(),
    click: path => listeners.get('click')({ button: 0, target: new LinkElement(path) }),
    reenterFromHome() {
      location.pathname = '/'; // Next Link reached home without replacing window listeners.
      mod.namespace.resetDemoTabForEntry();
      listeners.get('click')({ button: 0, target: new LinkElement('/demo', true) });
    },
  };
}
const tabStorage = new Map();
const firstDocument = await demoDocument(tabStorage);
assert.match(firstDocument.tab, /^[a-f0-9]{32}$/);
assert.equal((await demoDocument(tabStorage, 'reload')).tab, firstDocument.tab);
const openedFromTab = await demoDocument(new Map(tabStorage));
assert.notEqual(openedFromTab.tab, firstDocument.tab, 'A newly opened tab must discard copied sessionStorage');
firstDocument.click('/demo/calendar');
assert.equal((await demoDocument(tabStorage, 'navigate', '/demo/calendar')).tab, firstDocument.tab);
assert.notEqual((await demoDocument(tabStorage)).tab, firstDocument.tab, 'A direct new entry must start from the source');
const softExitStorage = new Map();
const softExitVisit = await demoDocument(softExitStorage);
softExitVisit.reenterFromHome();
assert.notEqual((await demoDocument(softExitStorage)).tab, softExitVisit.tab, 'Actual home CTA must not hand off the previous demo');
console.log('PASS: new browser documents, copied opener storage, reloads and same-tab calendar navigation');

// Model a previous release with synthetic retired credentials in the in-memory VM.
const sourceGroup = 'course-demo-20261006';
const oldInvite = 'QAFIXOLD';
const retiredPin = String(randomInt(10_000_000_000, 100_000_000_000));
const originalShowcase = await api('lib/retired-showcase.ts');
const retiredInviteMatches = code => code === oldInvite;
const retiredPinMatches = (groupId, pin) => groupId === sourceGroup && pin === retiredPin;
synthetic('@/lib/retired-showcase', {
  ...originalShowcase, isRetiredShowcaseInvite: retiredInviteMatches, isRetiredShowcasePin: retiredPinMatches,
});
const member = await api('app/api/member/route.ts');
const board = await api('app/api/board/route.ts');
const watch = await api('app/api/watch-link/route.ts');
const steps = await api('app/api/watch-link/steps/route.ts');
const base = 'https://planner.test';
requestHeaders.set('host', 'planner.test');
const tabA = '1'.repeat(32), tabB = '2'.repeat(32);
let activeTab = tabA;
function sessionRequest(path, init = {}, origin = base) {
  const url = new URL(path, origin);
  const headers = new Headers(init.headers);
  if (url.pathname.startsWith('/demo/api/')) {
    url.searchParams.set('tab', activeTab);
    const visitCookie = requestHeaders.get('cookie');
    if (visitCookie) headers.set('cookie', [visitCookie, headers.get('cookie')].filter(Boolean).join('; '));
  }
  return new Request(url, { ...init, headers });
}
const post = (path, body, extra = {}) => sessionRequest(path, {
  method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body),
});
const getBoard = (params = '') => board.GET(new Request(base + '/api/board' + params));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const demoGroupModule = await api('app/demo-group.ts');
await demoGroupModule.ensureDemoGroup();
const currentInvite = () => sql.prepare('SELECT invite_code FROM groups WHERE id=?').get(sourceGroup).invite_code;
async function join(nickname, code = currentInvite()) {
  const r = await member.POST(post('/api/member', { action: 'join', code, nickname, pin: testPins.get(nickname) }));
  assert.equal(r.status, 200); const data = await r.json(); assert.ok(data.token); return data;
}
function snapshot() {
  return JSON.stringify(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({ name }) =>
    [name, sql.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

assert.equal((await getBoard()).status, 401);
assert.equal((await (await watch.GET()).json()).mode, 'preview');
assert.equal((await watch.POST(post('/api/watch-link', {}))).status, 401);
assert.ok(/^[A-Z2-9]{8,10}$/.test(currentInvite()));
const unclaimed = sql.prepare(`SELECT c.pin_hash FROM member_credentials c JOIN groups g ON g.id=c.group_id
  WHERE c.group_id=? AND c.user_id<>g.owner_id`).all(sourceGroup);
assert.equal(unclaimed.length, 4);
assert.ok(unclaimed.every(row => !/^(?:showcase-v1:)?[0-9a-f]{64}$/.test(row.pin_hash)), 'Seed members must require a private PIN reset');
await join('민서');
const ownerActions = await api('app/api/group-owner/route.ts');
for (const nickname of ['지우', '하린']) {
  const userId = sql.prepare('SELECT user_id FROM members WHERE group_id=? AND name=?').get(sourceGroup, nickname).user_id;
  const response = await ownerActions.POST(post('/api/group-owner', { action: 'resetPin', userId, newPin: testPins.get(nickname) }));
  assert.equal(response.status, 200);
}
await join('지우');
const wrongPin = await member.POST(post('/api/member', { action: 'join', code: currentInvite(), nickname: '지우', pin: testPins.get('지우') + '9' }));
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
  await join(who);
  for (const params of ['', '?month=2026-09', '?history=all']) {
    sql.prepare('UPDATE members SET avatar=? WHERE group_id=? AND user_id=?').run('snoopy', sourceGroup, sourceGroup + '-member-0');
    let expected;
    if (oldBoard) {
      statements = [];
      expected = await (await oldBoard.GET(new Request(base + '/api/board' + params))).json();
      oldCount = statements.length;
    }
    sql.prepare('UPDATE members SET avatar=? WHERE group_id=? AND user_id=?').run('snoopy', sourceGroup, sourceGroup + '-member-0');
    const before = snapshot(); statements = [];
    const response = await getBoard(params);
    assert.equal(response.status, 200);
    const actual = await response.json(); newCount = statements.length;
    if (expected) assert.deepEqual(actual, expected);
    assert.ok(snapshot() === before, 'Board GET must not mutate records, credentials, or sessions');
    assert.ok(statements.every(q => /^SELECT\b/i.test(q.trim())), 'Board GET should only read');
    assert.equal(actual.members.find(m => m.userId === sourceGroup + '-member-0').avatar, 'dog');
    assert.equal(actual.goals.some(g => g.userId === sourceGroup + '-member-4'), who === '하린');
  }
}
console.log('PASS: identical board responses for 3 users × current month / previous month / full history; private visibility, avatar compatibility, zero writes');
if (oldCount) console.log(`Board SQL calls: ${oldCount} → ${newCount}; demo maintenance removed from reads`);

async function publicJson(path, method = 'GET', body) {
  const isForm = body instanceof FormData;
  const options = method === 'GET' ? {} : {
    method, headers: isForm ? { Origin: base } : { Origin: base, 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  };
  const request = sessionRequest('/demo/api/' + path, options);
  const context = { params: Promise.resolve({ path: [path.split('?')[0]] }) };
  const response = await demoApi[method](request, context);
  const result = await response.json();
  assert.equal(response.status, 200, method + ' ' + path + ': ' + JSON.stringify(result));
  return result;
}

function sourceSnapshot() {
  const children = {
    checkins: 'goal_id IN (SELECT id FROM goals WHERE group_id=:group)',
    shared_checkins: 'goal_id IN (SELECT id FROM shared_goals WHERE group_id=:group)',
    shared_participants: 'goal_id IN (SELECT id FROM shared_goals WHERE group_id=:group)',
    post_comments: 'post_id IN (SELECT id FROM posts WHERE group_id=:group)',
    post_reactions: 'post_id IN (SELECT id FROM posts WHERE group_id=:group)',
    activity_media: 'goal_id IN (SELECT id FROM goals WHERE group_id=:group UNION ALL SELECT id FROM shared_goals WHERE group_id=:group)',
    groups: 'id=:group',
  };
  const tables = sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
  return JSON.stringify(tables.flatMap(({ name }) => {
    const columns = sql.prepare(`PRAGMA table_info("${name}")`).all();
    const where = children[name] ?? (columns.some(c => c.name === 'group_id') ? 'group_id=:group' : null);
    return where ? [[name, sql.prepare(`SELECT * FROM "${name}" WHERE ${where} ORDER BY rowid`)
      .all({ group: sourceGroup })]] : [];
  }));
}

// A detail edited by the author after seeding must appear in a fresh copy.
const sourceMember = (await join('지우')).member;
const posts = await api('app/api/posts/route.ts');
const sourcePostId = sourceGroup + '-post-1';
sql.prepare('UPDATE posts SET body=? WHERE id=?').run('공개 예시 모임에서 수정한 독서 기록', sourcePostId);
assert.equal((await watch.POST(post('/api/watch-link', {}))).status, 200);
const sourceBoard = await (await getBoard('?history=all')).json();
const sourceFeed = (await (await posts.GET(new Request(base + '/api/posts'))).json()).activities;
const sourceState = sourceSnapshot();

// A regular room, personal goal, decimal record, and soft deletion still work.
const created = await member.POST(post('/api/member', { action: 'create', groupName: 'Regression only', nickname: 'Tester', pin: privateTestPin() }));
assert.equal(created.status, 200);
const regular = (await created.json()).member;
const demoApi = await api('app/demo/api/[...path]/route.ts');
const demoMemberPath = { params: Promise.resolve({ path: ['member'] }) };
const personalCookie = cookie;
const copyCount = () => sql.prepare("SELECT COUNT(*) AS n FROM groups WHERE id LIKE 'demo-copy-%'").get().n;
assert.equal((await demoApi.GET(new Request(base + '/demo/api/member'), demoMemberPath)).status, 403);
assert.equal(copyCount(), 0);
assert.equal((await demoApi.GET(sessionRequest('/demo/api/member'), demoMemberPath)).status, 403, 'A tab ID alone is insufficient');
const openDemo = await api('app/demo/api/open/route.ts');
async function openTab() {
  const response = await openDemo.GET(sessionRequest('/demo/api/open'));
  assert.equal(response.status, 200, 'Opening a bound demo tab should return its dashboard');
  const result = await response.json();
  assert.ok(result.board.members.some(m => m.userId === result.member.userId));
  assert.ok(typeof result.ticket === 'string' && result.ticket.length > 0);
  return result;
}
const visitA = 'a'.repeat(64), visitB = 'b'.repeat(64);
requestHeaders.set('cookie', '__Host-planner_demo_visit=' + visitA);
const cookieOnly = new Request(base + '/demo/api/member', { headers: requestHeaders });
assert.equal((await demoApi.GET(cookieOnly, demoMemberPath)).status, 403);
assert.equal(copyCount(), 0, 'No storage allocation without both a visit cookie and a tab ID');
const initialTab = await openTab();
const [personalAccount, demoAccount] = await Promise.all([
  member.GET().then(response => response.json()),
  demoApi.GET(sessionRequest('/demo/api/member'), demoMemberPath).then(response => response.json()),
]);
assert.equal(personalAccount.member.userId, regular.userId);
const demo = demoAccount.member.groupId;
assert.equal(demo, 'demo-copy-' + createHash('sha256').update(visitA + ':' + tabA).digest('hex').slice(0, 32));
assert.deepEqual(demoAccount.member, initialTab.member);
assert.notEqual(demo, sourceGroup);
assert.equal(demoAccount.member.userId, demo + '-member');
assert.equal(demoAccount.member.name, sourceMember.name);
assert.equal((await demoApi.POST(post('/demo/api/member', { action: 'logout' }), demoMemberPath)).status, 405);
assert.equal(cookie, personalCookie);
assert.equal((await (await member.GET()).json()).member.userId, regular.userId);
const demoBoardUrl = '/demo/api/board';
const demoBoardPath = { params: Promise.resolve({ path: ['board'] }) };
const readDemoBoard = () => publicJson('board');
const copiedBoard = await publicJson('board?history=all');
const copiedFeed = (await publicJson('posts')).activities;

function sortedFacts(values) { return values.map(value => JSON.stringify(value)).sort(); }
function boardFacts(board) {
  const names = new Map(board.members.map(m => [m.userId, m.name]));
  const titles = new Map(board.sharedGoals.map(g => [g.id, g.title]));
  const publicGoals = board.goals.filter(g => g.visibility === 'group');
  const publicTitles = new Map(publicGoals.map(g => [g.id, g.title]));
  return {
    name: board.groups[0].name,
    owner: names.get(board.groups[0].ownerId),
    members: sortedFacts(board.members.map(m => [m.name, m.avatar, m.stampShapes])),
    goals: sortedFacts(publicGoals.map(g => [names.get(g.userId), g.title, g.target, g.unit])),
    shared: sortedFacts(board.sharedGoals.map(g => [g.title, g.period, g.eventDate, g.unit, g.target])),
    targets: sortedFacts(board.sharedParticipants.map(p => [titles.get(p.goalId), names.get(p.userId), p.target])),
    records: sortedFacts(board.checkins.filter(c => publicTitles.has(c.goalId)).map(c => [publicTitles.get(c.goalId), c.date, c.amount])),
    sharedRecords: sortedFacts(board.sharedCheckins.map(c => [titles.get(c.goalId), names.get(c.userId), c.date, c.amount])),
  };
}
function postFacts(feed) {
  return sortedFacts(feed.map(p => [p.name, p.body, p.date, p.comments, p.cheers, p.cheered]));
}
assert.deepEqual(boardFacts(copiedBoard), boardFacts(sourceBoard));
assert.deepEqual(postFacts(copiedFeed), postFacts(sourceFeed));
assert.ok(copiedFeed.some(p => p.body === '공개 예시 모임에서 수정한 독서 기록'));
for (const [sourceRows, copyRows, key] of [
  [sourceBoard.members, copiedBoard.members, 'userId'], [sourceBoard.goals, copiedBoard.goals, 'id'],
  [sourceBoard.sharedGoals, copiedBoard.sharedGoals, 'id'], [sourceFeed, copiedFeed, 'id'],
]) {
  const ids = new Set(sourceRows.map(row => row[key]));
  assert.ok(copyRows.length > 0 && copyRows.every(row => !ids.has(row[key])));
}
assert.ok(sourceBoard.goals.some(g => g.visibility === 'private'));
assert.ok(copiedBoard.goals.every(g => g.visibility === 'group'));
assert.ok(sql.prepare('SELECT 1 FROM watch_links WHERE group_id=?').get(sourceGroup));
for (const table of ['watch_links', 'sessions']) {
  assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE group_id=?`).get(demo).n, 0);
}
assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM member_credentials c JOIN member_credentials original
  ON c.pin_hash=original.pin_hash OR c.pin_salt=original.pin_salt WHERE c.group_id=? AND original.group_id=?`).get(demo, sourceGroup).n, 0);
const originalSharedGoal = sourceBoard.sharedGoals.find(g => g.id === sourceGroup + '-shared-0');
const copiedSharedGoal = copiedBoard.sharedGoals.find(g => g.title === originalSharedGoal.title);
assert.ok(copiedSharedGoal);
assert.ok(sourceSnapshot() === sourceState, 'Creating a copy must leave the source untouched');
console.log('PASS: login and public demo use distinct identities, goal and post IDs. Public targets, records and edited posts match the source. Private goals, credentials and device keys are isolated');

// All requests here are Fetch objects in the VM with an in-memory SQLite database.
{
  const browser = await api('lib/demo-browser-session.ts');
  const endpoint = await api('app/demo/api/browser-session/route.ts');
  const pinned = demoAccount.member;
  const issuePath = '/demo/api/browser-session';
  const marker = { 'X-Planner-Demo-Client': '1' };
  const request = (origin = base, path = issuePath, headers = {}) =>
    sessionRequest(path, { headers: { ...marker, ...headers } }, origin);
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
  const localHeaders = { Host: '127.0.0.1:3100', Cookie: 'planner_demo_visit_local=' + visitA, Referer: 'http://127.0.0.1:3100/demo', 'Sec-Fetch-Site': 'same-origin' };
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
    action: 'setSharedRecord', groupId: demo, goalId: copiedSharedGoal.id,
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

  mockDatabaseFault(/FROM members m\s+JOIN groups g/i,
    Object.assign(new Error('Connection lost to ' + privateMarker), { code: 'ECONNRESET' }));
  await checkDemoFailure('reports', {}, { status: 500, stage: 'demo.member', cause: 'ECONNRESET' });

  db.prepare = originalPrepare;
  const success = await demoApi.GET(sessionRequest('/demo/api/member'), demoMemberPath);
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

const demoStepsTitle = '데모 걸음 기록 테스트';
const createDemoGoal = post(demoBoardUrl, {
  action: 'addGoal', groupId: demo, title: demoStepsTitle, period: 'daily',
  target: 7000, unit: '보', visibility: 'private',
});
assert.equal((await demoApi.POST(createDemoGoal, demoBoardPath)).status, 200, 'Regular same-origin POST still works');
const demoGoal = (await readDemoBoard()).goals.find(g => g.userId === demoAccount.member.userId && g.title === demoStepsTitle);
assert.ok(demoGoal);
function demoUiPost(path, body, extraHeaders = {}) {
  return sessionRequest(path, {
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
const ticketResponse = await ticketApi.GET(sessionRequest('/demo/api/record-ticket'));
assert.equal(ticketResponse.status, 200);
assert.match(ticketResponse.headers.get('cache-control') ?? '', /(?:^|,\s*)no-store\b/i);
const { ticket } = await ticketResponse.json();
assert.ok(typeof ticket === 'string' && ticket.length > 0);
const ticketRecord = {
  action: 'saveDayRecords', groupId: demo, userId: demoAccount.member.userId, date: today,
  entries: [{ scope: 'personal', goalId: demoGoal.id, amount: 3000 }], _demoRecordTicket: ticket,
};
function ticketRequest(body, headers = {}, path = demoBoardUrl) {
  return sessionRequest(path, {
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
  { _demoRecordTicket: 'invalid-fixture' }, { groupId: regular.groupId }, { userId: sourceMember.userId },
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

const copiedOwnGoal = copiedBoard.goals.find(g => g.userId === demoAccount.member.userId);
const copiedOwnPost = copiedFeed.find(p => p.userId === demoAccount.member.userId);
await publicJson('board', 'POST', { ...copiedOwnGoal, action: 'updateGoal', groupId: demo, goalId: copiedOwnGoal.id, title: '복사본에서 수정한 목표' });
await publicJson('board', 'POST', { action: 'setSharedRecord', groupId: demo, goalId: copiedSharedGoal.id, date: today, amount: 43 });
assert.ok((await readDemoBoard()).sharedCheckins.some(c => c.goalId === copiedSharedGoal.id && c.userId === demoAccount.member.userId && c.date === today && c.amount === 43));
const edit = new FormData();
edit.set('id', copiedOwnPost.id);
edit.set('body', '복사본에서 수정한 게시물');
await publicJson('posts', 'PUT', edit);
const commentId = webcrypto.randomUUID();
const comment = { postId: copiedOwnPost.id, id: commentId, body: '복사본에만 남기는 응원' };
assert.equal((await publicJson('comments', 'POST', comment)).comment.body, comment.body);
assert.equal((await publicJson('posts', 'PATCH', { id: copiedOwnPost.id })).cheered, !copiedOwnPost.cheered);
const report = await publicJson('reports', 'POST', { groupId: demo, range: 'weekly', anchor: '2026-09-23' });
assert.equal(report.mode, 'rules'); // This suite intentionally runs without an external AI key.
assert.ok(report.facts.recordCount > 0 && report.writing.cards.length > 0);
assert.equal((await publicJson('watch-link')).linked, false);
assert.ok((await publicJson('watch-link', 'POST', {})).token);
assert.equal((await publicJson('watch-link')).linked, true);
assert.ok((await publicJson('posts')).activities.some(p => p.id === copiedOwnPost.id && p.body === edit.get('body')));
await publicJson('board', 'POST', { action: 'deleteGoal', groupId: demo, goalId: copiedOwnGoal.id });
await publicJson('posts', 'DELETE', { id: copiedOwnPost.id });
const trash = (await publicJson('trash')).items;
const removed = trash.filter(i => i.id === copiedOwnPost.id || i.id === copiedOwnGoal.id);
assert.equal(removed.length, 2);
await publicJson('trash', 'POST', { action: 'restoreAll', items: removed });
assert.ok((await readDemoBoard()).goals.some(g => g.id === copiedOwnGoal.id && g.title === '복사본에서 수정한 목표'));
assert.ok((await publicJson('posts')).activities.some(p => p.id === copiedOwnPost.id));
await publicJson('posts', 'DELETE', { id: copiedOwnPost.id });
await publicJson('trash', 'POST', { action: 'empty', items: (await publicJson('trash')).items.filter(i => i.id === copiedOwnPost.id) });
assert.equal(sql.prepare('SELECT 1 FROM posts WHERE id=?').get(copiedOwnPost.id), undefined);
activeTab = tabB;
const otherDemo = (await openTab()).member;
assert.deepEqual((await publicJson('member')).member, otherDemo);
assert.notEqual(otherDemo.groupId, demo);
assert.equal((await publicJson('watch-link')).linked, false);
const otherBoard = await publicJson('board?history=all');
assert.deepEqual(boardFacts(otherBoard), boardFacts(sourceBoard));
assert.deepEqual(postFacts((await publicJson('posts')).activities), postFacts(sourceFeed));
activeTab = tabA;
assert.deepEqual((await openTab()).member, demoAccount.member);
assert.equal((await publicJson('member')).member.groupId, demo);
assert.ok((await readDemoBoard()).goals.some(g => g.title === '복사본에서 수정한 목표'));
assert.equal(copyCount(), 2, 'Returning to a tab must not create another copy');
requestHeaders.set('cookie', '__Host-planner_demo_visit=' + visitB);
const separateBrowser = (await openTab()).member;
assert.ok(![demo, otherDemo.groupId].includes(separateBrowser.groupId), 'Reusing the tab ID in a different browser must get a distinct room');
assert.equal(copyCount(), 3);
requestHeaders.set('cookie', '__Host-planner_demo_visit=' + visitA);
assert.ok(sourceSnapshot() === sourceState, 'Demo record, goal, post and trash actions leave every source row unchanged');
console.log('PASS: records, goal edits, posts, comments, cheers, weekly report, watch link and trash act on the visitor copy. Each tab and browser starts independently, and returning to a tab resumes its changes');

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
await join('민서');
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

// Signing in after initialization must preserve the owner's changes.
sql.prepare('UPDATE shared_goals SET deleted_at=? WHERE id=?').run('2026-11-16', sourceGroup + '-extras-stretch');
sql.prepare('UPDATE posts SET body=? WHERE id=?').run('사용자가 수정한 게시물', sourceGroup + '-post-0');
await join('지우');
assert.equal(sql.prepare('SELECT deleted_at FROM shared_goals WHERE id=?').get(sourceGroup + '-extras-stretch').deleted_at, '2026-11-16');
assert.equal(sql.prepare('SELECT body FROM posts WHERE id=?').get(sourceGroup + '-post-0').body, '사용자가 수정한 게시물');
assert.equal((await getBoard()).status, 200);
console.log('PASS: demo initialization remains available; edited posts and deleted goals stay unchanged');
// Build an existing installation using synthetic credentials, then run the real cutover.
const memberAuth = await api('app/member-auth.ts');
sql.prepare('UPDATE groups SET invite_code=? WHERE id=?').run(oldInvite, sourceGroup);
for (const [index, nickname] of ['민서', '지우'].entries()) {
  const user = sourceGroup + '-member-' + index;
  const salt = sql.prepare('SELECT pin_salt FROM member_credentials WHERE group_id=? AND user_id=?').get(sourceGroup, user).pin_salt;
  const hash = await memberAuth.hashPin(testPins.get(nickname), salt);
  sql.prepare('UPDATE member_credentials SET pin_hash=? WHERE group_id=? AND user_id=?').run(hash, sourceGroup, user);
}
function executeLocal(query) {
  const statement = sql.prepare(query.sql), args = query.args ?? [];
  if (statement.columns().length) return { rows: statement.all(...args), rowsAffected: 0 };
  return { rows: [], rowsAffected: Number(statement.run(...args).changes) };
}
const { secureShowcaseAccess } = await import('./retire-showcase-access.mjs');
sql.exec('BEGIN');
try {
  await secureShowcaseAccess({ execute: executeLocal, batch: queries => queries.map(executeLocal) }, {
    retiredInviteMatches, retiredPinMatches, retiredPin, adminPin: testPins.get('민서'),
  });
  sql.exec('COMMIT');
} catch (error) {
  sql.exec('ROLLBACK');
  throw error;
}
assert.ok(currentInvite() !== oldInvite && /^[A-Z2-9]{8,10}$/.test(currentInvite()));
const signup = (code, nickname, pin) => member.POST(post('/api/member', { action: 'join', code, nickname, pin }));
const accounts = () => sql.prepare('SELECT COUNT(*) AS n FROM members WHERE group_id=?').get(sourceGroup).n;
const beforeCutoverJoin = accounts();
assert.equal((await signup(currentInvite(), '초대테스트', retiredPin)).status, 400);
assert.equal(accounts(), beforeCutoverJoin);
await join('민서');
assert.equal((await ownerActions.POST(post('/api/group-owner', {
  action: 'resetPin', userId: sourceGroup + '-member-1', newPin: retiredPin,
}))).status, 400);
assert.equal((await signup(oldInvite, '초대테스트', privateTestPin())).status, 403);
assert.equal(accounts(), beforeCutoverJoin);
assert.equal((await join('민서', oldInvite)).member.userId, sourceGroup + '-member-0');
assert.equal((await join('지우', oldInvite)).member.userId, sourceGroup + '-member-1');
const changedPin = String(randomInt(100_000_000, 1_000_000_000));
assert.equal((await member.POST(post('/api/member', {
  action: 'changePin', currentPin: testPins.get('지우'), newPin: changedPin,
}))).status, 200);
testPins.set('지우', changedPin);
await join('지우');
assert.equal((await signup(currentInvite(), '초대테스트', privateTestPin())).status, 200);
assert.equal(accounts(), beforeCutoverJoin + 1);
await join('민서');
assert.equal((await ownerActions.POST(post('/api/group-owner', { action: 'rotateCode' }))).status, 200);
assert.equal((await signup(oldInvite, '민서', testPins.get('민서'))).status, 404);
await join('민서');
console.log('PASS: migrated group recovery with private PINs, new invitations, and expiry of the retired invitation after owner rotation');
sql.close();
