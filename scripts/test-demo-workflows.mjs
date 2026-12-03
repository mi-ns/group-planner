// Run "npm run build" first, then "node scripts/test-demo-workflows.mjs".
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
await access(join(root, ".next/BUILD_ID"));

function demoApiUrl(origin, path, tab) {
  const url = new URL("/demo/api/" + path, origin);
  url.searchParams.set("tab", tab);
  return url;
}

function apiClient(origin, tab, readHeaders, writeHeaders = {}) {
  return async function api(path, method = "GET", data) {
    const headers = method === "GET" ? { ...readHeaders } : { ...readHeaders, ...writeHeaders };
    let body = data;
    if (data && !(data instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(data);
    }
    const response = await fetch(demoApiUrl(origin, path, tab), {
      method, headers, body, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    const result = await response.json();
    assert.ok(response.ok, `${method} ${path} returned ${response.status}: ${result.error ?? "unexpected response"}`);
    return result;
  };
}

// Node fetch has no browser cookie jar. Follow only same-origin page redirects
// and retain both the visit cookie and (when used) the short-lived proof cookie.
async function openDemoPage(origin, jar, tab, mode) {
  const cookieHeader = () => [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
  const fetchWithCookies = async (url, headers = {}) => {
    const response = await fetch(url, {
      headers: { ...headers, Cookie: cookieHeader() }, redirect: "manual", signal: AbortSignal.timeout(30000),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index);
      if (!/^planner_demo_(visit|browser)_local$/.test(name)) continue;
      assert.match(cookie, /;\s*HttpOnly(?:;|$)/i);
      jar.set(name, pair.slice(index + 1));
    }
    return response;
  };
  let url = new URL("/demo", origin);
  let page = await fetchWithCookies(url);
  for (let redirects = 0; [301, 302, 303, 307, 308].includes(page.status); redirects++) {
    assert.ok(redirects < 4, "Demo entry redirected too many times");
    const location = page.headers.get("location");
    assert.ok(location, "Demo entry redirect needs a Location header");
    url = new URL(location, url);
    assert.equal(url.origin, origin);
    page = await fetchWithCookies(url);
  }
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  await page.text();
  assert.ok(jar.get("planner_demo_visit_local"), "Expected a visit cookie for the demo copy");
  const opened = await fetchWithCookies(demoApiUrl(origin, "open", tab));
  assert.equal(opened.status, 200);
  const { member, board, ticket } = await opened.json();
  assert.ok(board.members.some(m => m.userId === member.userId), "The tab bootstrap must include its active member in the board");
  assert.ok(typeof ticket === "string" && ticket.length > 0);
  if (mode === "proof") {
    const response = await fetchWithCookies(demoApiUrl(origin, "browser-session", tab), { "X-Planner-Demo-Client": "1" });
    assert.equal(response.status, 200);
    const { proof, expiresAt } = await response.json();
    assert.ok(typeof proof === "string" && proof.length > 0);
    assert.ok(Number.isSafeInteger(expiresAt) && expiresAt > Date.now());
    assert.ok(jar.get("planner_demo_browser_local"), "Expected a cookie bound to the demo proof");
    return apiClient(origin, tab, { Cookie: cookieHeader() }, {
      "X-Planner-Demo-Client": "1", "X-Planner-Demo-Proof": proof,
    });
  }
  const writeHeaders = { Referer: origin + "/demo" };
  if (mode === "ordinary") writeHeaders.Origin = origin;
  return apiClient(origin, tab, { Cookie: cookieHeader() }, writeHeaders);
}

function postForm(id, body, date) {
  const form = new FormData();
  form.set("id", id);
  form.set("body", body);
  form.set("date", date);
  return form;
}

async function exercise(api, reopenPage) {
  const first = await api("board?history=all");
  const { member } = await api("member");
  const { userId, groupId } = member;
  const action = (name, fields) => api("board", "POST", { action: name, groupId, ...fields });
  const goals = async () => (await api("board")).goals;
  const posts = async () => (await api("posts")).activities;
  const watch = () => api("watch-link");
  const initialWatch = await watch();
  const initialPosts = await posts();
  // Each new visit has its own IDs, including hashed IDs for default step
  // destinations. Compare the people, content and relationships users see.
  const memberName = new Map(first.members.map(m => [m.userId, m.name]));
  const sharedTitle = new Map(first.sharedGoals.map(g => [g.id, g.title]));
  const destination = initialWatch.stepsOptions.find(o => o.goalId === initialWatch.stepsDestination.goalId);
  assert.ok(destination, "Expected a usable initial steps destination");
  const sorted = rows => rows.map(row => JSON.stringify(row)).sort();
  const seed = {
    members: sorted(first.members.map(m => [m.name, m.avatar, m.stampShapes])),
    goals: sorted(first.goals.map(g => [memberName.get(g.userId), g.title, g.period, g.target, g.unit, g.visibility])),
    shared: sorted(first.sharedGoals.map(g => [memberName.get(g.creatorId), g.title, g.period, g.eventDate, g.target, g.unit])),
    participants: sorted(first.sharedParticipants.map(p => [sharedTitle.get(p.goalId), memberName.get(p.userId), p.target])),
    calendar: sorted(first.calendarRecords.map(r => [r.scope, r.name, r.title, r.date, r.amount])),
    posts: sorted(initialPosts.map(p => [p.name, p.body, p.date, p.cheers, p.comments])),
    stepsDestination: [destination.scope, destination.title],
  };
  const baseline = {
    members: first.members.length, goals: first.goals.length, sharedGoals: first.sharedGoals.length,
    digest: createHash("sha256").update(JSON.stringify(seed)).digest("hex"),
    firstPagePosts: initialPosts.length, trash: (await api("trash")).items.length, watchLinked: initialWatch.linked,
  };
  assert.equal(member.name, "지우");
  assert.equal(initialWatch.mode, "live");
  assert.equal(initialWatch.publicDemo, true);
  assert.equal(baseline.watchLinked, false);

  const postId = randomUUID();
  await api("posts", "POST", postForm(postId, "QA 모임 활동", first.today));
  api = await reopenPage();
  assert.deepEqual((await api("member")).member, member, "Reload must retain this visitor and copy");
  assert.equal((await posts()).find(p => p.id === postId)?.body, "QA 모임 활동");
  await api("posts", "PUT", postForm(postId, "QA 모임 활동 수정", first.today));
  assert.equal((await posts()).find(p => p.id === postId)?.body, "QA 모임 활동 수정");
  const commentId = randomUUID();
  const comments = () => api("comments?postId=" + postId);
  const comment = (method, body) => api("comments", method, { id: commentId, postId, body });
  await comment("POST", "QA 댓글");
  assert.equal((await comments()).comments[0].body, "QA 댓글");
  await comment("PATCH", "수정된 댓글");
  assert.equal((await comments()).comments[0].body, "수정된 댓글");
  await comment("DELETE");
  assert.equal((await comments()).count, 0);
  const cheer = () => api("posts", "PATCH", { id: postId });
  await cheer();
  assert.equal((await posts()).find(p => p.id === postId)?.cheers, 1);
  assert.equal((await cheer()).cheered, false);
  await api("posts", "DELETE", { id: postId });
  assert.ok(!(await posts()).some(p => p.id === postId));

  const goal = { title: "QA 운동", period: "daily", target: 2, unit: "회", visibility: "group" };
  await action("addGoal", goal);
  const goalId = (await goals()).find(g => g.title === goal.title)?.id;
  assert.ok(goalId);
  await action("updateGoal", { ...goal, goalId, title: "QA 운동 수정", target: 3 });
  const updated = (await goals()).find(g => g.id === goalId);
  assert.equal(updated.title, "QA 운동 수정");
  assert.equal(updated.target, 3);
  const sharedGoal = { title: "QA 공동 독서", period: "daily", target: 20, unit: "쪽", participants: [{ userId, target: 15 }] };
  await action("addSharedGoal", sharedGoal);
  const sharedId = (await api("board")).sharedGoals.find(g => g.title === sharedGoal.title)?.id;
  assert.ok(sharedId);
  await action("setMySharedTarget", { userId, goalId: sharedId, target: 18 });
  assert.equal((await api("board")).sharedParticipants.find(p => p.goalId === sharedId && p.userId === userId)?.target, 18);
  await action("setPersonalRecord", { goalId, userId, date: first.today, amount: 2 });
  await action("setSharedRecord", { goalId: sharedId, userId, date: first.today, amount: 9 });
  const recorded = await api("board");
  assert.equal(recorded.checkins.find(c => c.goalId === goalId && c.date === first.today)?.amount, 2);
  assert.equal(recorded.sharedCheckins.find(c => c.goalId === sharedId && c.userId === userId && c.date === first.today)?.amount, 9);
  const stampShapes = { daily: "star", weekly: "diamond", monthly: "moon", meeting: "flower" };
  await action("setStampShapes", { userId, stampShapes });
  assert.deepEqual((await api("board")).members.find(m => m.userId === userId)?.stampShapes, stampShapes);
  await action("deleteGoal", { goalId });
  assert.ok(!(await goals()).some(g => g.id === goalId));
  const trash = (await api("trash")).items;
  const item = trash.find(i => i.id === goalId && i.kind === "personal");
  assert.ok(item);
  await api("trash", "POST", { action: "restore", items: [item] });
  assert.ok((await goals()).some(g => g.id === goalId));
  assert.ok((await api("trash")).items.some(i => i.kind === "post" && i.id === postId));

  const anchor = new Date(first.today + "T12:00:00Z");
  anchor.setUTCDate(anchor.getUTCDate() - 7);
  const report = await api("reports", "POST", { groupId, range: "weekly", anchor: anchor.toISOString().slice(0, 10) });
  assert.equal(report.mode, "rules");
  assert.equal(report.facts.range, "weekly");
  assert.ok(report.writing.headline);

  const key = await api("watch-link", "POST");
  assert.ok(key.token);
  await api("watch-link", "PATCH", { goalId });
  const linked = await watch();
  assert.ok(linked.linked);
  assert.equal(linked.goalId, goalId);
  const steps = linked.stepsOptions.find(option => option.scope === "personal");
  assert.ok(steps);
  await api("watch-link", "PATCH", { kind: "steps", scope: steps.scope, goalId: steps.goalId });
  assert.deepEqual((await watch()).stepsDestination, { scope: steps.scope, goalId: steps.goalId });
  await api("watch-link", "DELETE");
  assert.equal((await watch()).linked, false);
  return { groupId, baseline };
}

async function isolatedRun(run) {
  const temp = await mkdtemp(join(tmpdir(), "planner-workflows-"));
  const dbPath = join(temp, "demo.sqlite");
  const env = {
    ...process.env, NODE_ENV: "production", TURSO_DATABASE_URL: "file:" + dbPath, TURSO_AUTH_TOKEN: "",
    OPENAI_API_KEY: "", BLOB_READ_WRITE_TOKEN: "", DEMO_ADMIN_PIN: String(randomInt(100000, 1000000)), NEXT_TELEMETRY_DISABLED: "1",
  };
  let child, closed;
  try {
    execFileSync(process.execPath, ["scripts/migrate.mjs"], { cwd: root, env, stdio: "pipe" });
    child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "0"], {
      cwd: root, env, stdio: ["ignore", "pipe", "inherit"],
    });
    closed = once(child, "exit");
    const origin = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Local Next server startup timed out")), 15000);
      child.stdout.on("data", chunk => {
        const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timeout); resolve(match[0]); }
      });
      closed.then(() => { clearTimeout(timeout); reject(new Error("Local Next server exited")); }, reject);
    });
    return await run(origin, closed);
  } finally {
    if (child && child.exitCode === null) {
      child.kill();
      await closed;
    }
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--serve") {
  await isolatedRun(async (origin, closed) => {
    console.log(`평가용 데모 ${origin}/demo`);
    console.log("종료하려면 Ctrl+C를 누르세요. 다음 실행에서는 같은 예시 데이터로 시작합니다.");
    await new Promise(resolve => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
      closed.then(resolve);
    });
  });
} else {
  await isolatedRun(async origin => {
    const ids = new Set();
    let expected;
    const browserCookies = new Map();
    const firstTab = randomBytes(16).toString("hex");
    for (const [mode, label] of [
      ["ordinary", "ordinary browser headers"],
      ["referer", "same-origin Referer only"],
      ["proof", "browser proof without Origin or Referer"],
    ]) {
      // Tabs one and two share a browser cookie. Each reload reuses that tab's ID.
      // The third visitor opens the first tab's identifier in a different browser.
      const jar = mode === "proof" ? new Map() : browserCookies;
      const tab = mode === "referer" ? randomBytes(16).toString("hex") : firstTab;
      const reopen = () => openDemoPage(origin, jar, tab, mode);
      const { groupId, baseline } = await exercise(await reopen(), reopen);
      assert.ok(!ids.has(groupId), "Each fresh visit must get its own copy");
      ids.add(groupId);
      if (expected) assert.deepEqual(baseline, expected, "A separate tab must start from the same demo state");
      expected = baseline;
      console.log(`PASS ${label}: reload, posts/comments/cheers, goals/stamps/trash, weekly report, watch setup`);
    }
    console.log("PASS: two tabs sharing a browser cookie and another browser with the same tab ID each started independently; reloads preserved their own edits.");
  });
}
