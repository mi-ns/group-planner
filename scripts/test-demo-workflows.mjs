// Run "npm run build" first, then "node scripts/test-demo-workflows.mjs".
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
await access(join(root, ".next/BUILD_ID"));

function apiClient(origin, readHeaders, writeHeaders = {}) {
  return async function api(path, method = "GET", data) {
    const headers = method === "GET" ? { ...readHeaders } : { ...readHeaders, ...writeHeaders };
    let body = data;
    if (data && !(data instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(data);
    }
    const response = await fetch(origin + "/demo/api/" + path, {
      method, headers, body, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    const result = await response.json();
    assert.ok(response.ok, `${method} ${path} returned ${response.status}: ${result.error ?? "unexpected response"}`);
    return result;
  };
}

// Node's fetch has no cookie jar. Keep only the disposable demo cookie in memory,
// like a fresh browser with no personal account visiting and reloading /demo.
async function openDemoPage(origin, storedCookie) {
  const headers = storedCookie ? { Cookie: storedCookie } : {};
  const options = { redirect: "error", signal: AbortSignal.timeout(15000) };
  const page = await fetch(origin + "/demo", { ...options, headers });
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes("함께하는 목표"));
  const response = await fetch(origin + "/demo/api/browser-session", {
    ...options, headers: { ...headers, "X-Planner-Demo-Client": "1" },
  });
  assert.equal(response.status, 200);
  const { proof, expiresAt } = await response.json();
  assert.ok(typeof proof === "string" && proof.length > 0, "Expected a public demo session proof");
  assert.ok(Number.isSafeInteger(expiresAt) && expiresAt > Date.now(), "Expected an unexpired public demo session");
  const replacement = response.headers.getSetCookie()[0];
  const cookie = replacement?.split(";")[0] ?? storedCookie;
  assert.ok(cookie, "Expected a public demo session cookie");
  if (replacement) {
    assert.ok(/;\s*HttpOnly(?:;|$)/i.test(replacement), "Demo cookie must be HttpOnly");
  }
  return {
    cookie,
    api: apiClient(origin, { Cookie: cookie }, {
      "X-Planner-Demo-Client": "1", "X-Planner-Demo-Proof": proof,
    }),
  };
}

function postForm(id, body, date) {
  const form = new FormData();
  form.set("id", id);
  form.set("body", body);
  form.set("date", date);
  return form;
}

async function exercise(api, reopenPage) {
  const first = await api("board");
  const { member } = await api("member");
  const { userId, groupId } = member;
  const action = (name, fields) => api("board", "POST", { action: name, groupId, ...fields });
  const goals = async () => (await api("board")).goals;
  const posts = async () => (await api("posts")).activities;
  const watch = () => api("watch-link");
  const initialWatch = await watch();
  const initialPosts = await posts();
  const seed = {
    memberIds: first.members.map(m => [m.userId, m.stampShapes]),
    goalIds: first.goals.map(g => g.id).sort(),
    sharedGoalIds: first.sharedGoals.map(g => g.id).sort(),
    posts: initialPosts.map(p => [p.id, p.body]).sort(),
    stepsDestination: initialWatch.stepsDestination,
  };
  const baseline = {
    members: first.members.length, goals: first.goals.length, sharedGoals: first.sharedGoals.length,
    digest: createHash("sha256").update(JSON.stringify(seed)).digest("hex"),
    firstPagePosts: initialPosts.length, trash: (await api("trash")).items.length, watchLinked: initialWatch.linked,
  };
  assert.equal(member.name, "지우");
  assert.equal(initialWatch.mode, "live");
  assert.equal(baseline.watchLinked, false);

  const postId = randomUUID();
  await api("posts", "POST", postForm(postId, "QA 모임 활동", first.today));
  if (reopenPage) api = await reopenPage();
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
  return baseline;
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
  const check = (label, run) => isolatedRun(async origin => {
    const baseline = await run(origin);
    console.log(`PASS ${label}: posts/comments/cheers, goals/stamps/trash, weekly report, watch setup`);
    return baseline;
  });
  const ordinary = await check("ordinary browser headers", origin =>
    exercise(apiClient(origin, { Origin: origin, Referer: origin + "/demo" })));
  const refererOnly = await check("same-origin Referer only", origin =>
    exercise(apiClient(origin, { Referer: origin + "/demo" })));
  const session = await check("public browser session without Origin or Referer, including reload", async origin => {
    let current = await openDemoPage(origin);
    return exercise(current.api, async () => {
      current = await openDemoPage(origin, current.cookie);
      return current.api;
    });
  });
  assert.deepEqual(refererOnly, ordinary);
  assert.deepEqual(session, ordinary);
  console.log("PASS: all three independently migrated SQLite databases started with the same seeded state.");
}
