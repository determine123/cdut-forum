import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp, VERSION } from "../server.mjs";

let server;
let base;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

async function post(path, body) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json() };
}

test("health 接口返回服务信息", async () => {
  const r = await fetch(base + "/api/v1/health");
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.ok, true);
  assert.equal(j.version, VERSION);
});

test("categories.json 返回 6 个版块", async () => {
  const r = await fetch(base + "/categories.json");
  const j = await r.json();
  assert.equal(j.category_list.categories.length, 6);
  assert.equal(j.category_list.categories[0].name, "校园生活");
});

test("latest.json 置顶话题排最前", async () => {
  const r = await fetch(base + "/latest.json");
  const j = await r.json();
  assert.equal(j.topic_list.topics[0].pinned, true);
  assert.equal(j.topic_list.topics[0].id, 101);
});

test("分类路径只返回对应版块话题", async () => {
  const r = await fetch(base + "/c/2/l/latest.json");
  const j = await r.json();
  assert.ok(j.topic_list.topics.length > 0);
  assert.ok(j.topic_list.topics.every((t) => t.category_id === 2));
});

test("话题详情返回楼层", async () => {
  const r = await fetch(base + "/t/101.json");
  const j = await r.json();
  assert.equal(j.post_stream.posts.length, 3);
  assert.equal(j.post_stream.posts[0].post_number, 1);
});

test("搜索命中标题与标签", async () => {
  const r = await fetch(base + "/search.json?q=" + encodeURIComponent("恐龙"));
  const j = await r.json();
  assert.equal(j.topics.length, 1);
  assert.equal(j.topics[0].id, 102);
});

test("通知接口返回动态", async () => {
  const r = await fetch(base + "/notifications.json?recent=true");
  const j = await r.json();
  assert.equal(j.notifications.length, 3);
});

test("邮箱验证码：非校园邮箱被拒绝", async () => {
  const { status } = await post("/auth/email/request", { email: "someone@gmail.com" });
  assert.equal(status, 400);
});

test("邮箱验证码：校园邮箱可发送，错误验证码被拒", async () => {
  const send = await post("/auth/email/request", { email: "student@stu.cdut.edu.cn" });
  assert.equal(send.status, 200);
  const wrong = await post("/auth/email/verify", { email: "student@stu.cdut.edu.cn", code: "000000" });
  assert.equal(wrong.status, 401);
});

test("邀请码：无效被拒，有效可用一次", async () => {
  const bad = await post("/auth/invite/verify", { code: "NOPE" });
  assert.equal(bad.status, 401);
  const ok = await post("/auth/invite/verify", { code: "CDUT-2026-DEMO" });
  assert.equal(ok.status, 200);
  assert.ok(ok.json.token);
  const reused = await post("/auth/invite/verify", { code: "CDUT-2026-DEMO" });
  assert.equal(reused.status, 409);
});
