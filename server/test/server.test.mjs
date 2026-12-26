import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp, VERSION } from "../server.mjs";

let server;
let base;

test.before(async () => {
  server = http.createServer(createApp({ rateLimit: false }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

async function post(p, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(base + p, {
    method: "POST",
    headers,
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
  assert.equal(j.features.createTopic, true);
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

test("未登录写操作被 401 拒绝", async () => {
  assert.equal((await post("/topics", { title: "测试标题", category_id: 1, raw: "正文内容" })).status, 401);
  assert.equal((await post("/t/101/posts", { raw: "匿名回帖" })).status, 401);
  assert.equal((await post("/posts/201/like", {})).status, 401);
  assert.equal((await post("/reports", { target_type: "post", target_id: 201, reason: "广告灌水" })).status, 401);
});

test("登录后完整闭环：发帖、回帖、点赞、举报与登出", async () => {
  await post("/auth/invite/reset", {});
  const auth = await post("/auth/invite/verify", { code: "CDUT-2026-DEMO" });
  assert.equal(auth.status, 200);
  const { token, anonymousName } = auth.json;

  // 校验 /auth/me
  const me = await (await fetch(base + "/auth/me", { headers: { "X-Session-Token": token } })).json();
  assert.equal(me.authenticated, true);
  assert.equal(me.anonymousName, anonymousName);

  // 发新帖
  const created = await post("/topics", {
    title: "图书馆四楼插座分布整理",
    category_id: 1,
    raw: "东区靠窗一排都有插座，建议上午早点去。",
    tags: ["图书馆", "自习"],
  }, token);
  assert.equal(created.status, 201);
  const tid = created.json.topic.id;
  const firstPostId = created.json.post.id;
  assert.equal(created.json.topic.last_poster_username, anonymousName);

  // 搜索可查到新帖
  const found = await (await fetch(base + "/search.json?q=" + encodeURIComponent("插座"))).json();
  assert.ok(found.topics.some((t) => t.id === tid));

  // 回帖
  const reply = await post(`/t/${tid}/posts`, {
    raw: "感谢学长整理！非常实用。",
    reply_to_post_number: 1,
  }, token);
  assert.equal(reply.status, 201);
  assert.equal(reply.json.post.post_number, 2);
  assert.equal(reply.json.post.reply_to_post_number, 1);

  // 点赞 & 取消点赞
  const like1 = await post(`/posts/${firstPostId}/like`, {}, token);
  assert.equal(like1.status, 200);
  assert.equal(like1.json.liked, true);
  assert.equal(like1.json.like_count, 1);

  const threadWithMe = await (await fetch(base + `/t/${tid}.json`, {
    headers: { Authorization: `Bearer ${token}` },
  })).json();
  assert.equal(threadWithMe.post_stream.posts[0].liked_by_me, true);

  const like2 = await post(`/posts/${firstPostId}/like`, {}, token);
  assert.equal(like2.json.liked, false);
  assert.equal(like2.json.like_count, 0);

  // 举报
  const rep = await post("/reports", {
    target_type: "post",
    target_id: firstPostId,
    reason: "测试举报闭环",
  }, token);
  assert.equal(rep.status, 201);
  assert.ok(rep.json.id >= 1);

  // 登出后 token 失效
  assert.equal((await post("/auth/logout", {}, token)).status, 200);
  assert.equal((await post(`/t/${tid}/posts`, { raw: "登出后不应成功" }, token)).status, 401);
});

test("生产模式禁用 /auth/invite/reset 且持久化重启不丢数据", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cdut-store-"));
  const dataFile = path.join(dir, "data.json");
  let s1;
  let s2;
  try {
    s1 = http.createServer(createApp({
      dataFile,
      isProd: true,
      inviteCode: "CDUT-ONE,CDUT-TWO",
      rateLimit: false,
    }));
    await new Promise((r) => s1.listen(0, "127.0.0.1", r));
    const u1 = `http://127.0.0.1:${s1.address().port}`;

    // 生产模式禁用 reset
    const rst = await fetch(u1 + "/auth/invite/reset", { method: "POST" });
    assert.equal(rst.status, 403);

    // 使用 CDUT-ONE 登录并发布话题
    const login = await (await fetch(u1 + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "CDUT-ONE" }),
    })).json();
    assert.ok(login.token);

    const created = await (await fetch(u1 + "/topics", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` },
      body: JSON.stringify({ title: "持久化验证话题", category_id: 2, raw: "重启后也应该保留" }),
    })).json();
    const tid = created.topic.id;

    await new Promise((r) => s1.close(r));
    s1 = null;

    // 核对落盘文件不含明文邀请码
    const rawDisk = await readFile(dataFile, "utf8");
    assert.equal(rawDisk.includes("CDUT-ONE"), false);

    // 模拟重启：新实例读取同一 dataFile
    s2 = http.createServer(createApp({
      dataFile,
      isProd: true,
      inviteCode: "CDUT-ONE,CDUT-TWO",
      rateLimit: false,
    }));
    await new Promise((r) => s2.listen(0, "127.0.0.1", r));
    const u2 = `http://127.0.0.1:${s2.address().port}`;

    // 重启后原话题、会话、已用邀请码状态均保留
    const thread = await (await fetch(u2 + `/t/${tid}.json`)).json();
    assert.equal(thread.title, "持久化验证话题");

    const me = await (await fetch(u2 + "/auth/me", {
      headers: { Authorization: `Bearer ${login.token}` },
    })).json();
    assert.equal(me.authenticated, true);

    const reuse = await fetch(u2 + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "CDUT-ONE" }),
    });
    assert.equal(reuse.status, 409);
  } finally {
    if (s1) await new Promise((r) => s1.close(r));
    if (s2) await new Promise((r) => s2.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});

test("限流机制生效：同一邮箱 60 秒内重复请求验证码返回 429", async () => {
  const s = http.createServer(createApp({ rateLimit: true }));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const u = `http://127.0.0.1:${s.address().port}`;
  try {
    const r1 = await fetch(u + "/auth/email/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "rate@stu.cdut.edu.cn" }),
    });
    assert.equal(r1.status, 200);
    const r2 = await fetch(u + "/auth/email/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "rate@stu.cdut.edu.cn" }),
    });
    assert.equal(r2.status, 429);
  } finally {
    await new Promise((r) => s.close(r));
  }
});

test("多角色切换、课程教师评价与成理传承闭环", async () => {
  await post("/auth/invite/reset", {});
  const auth = await post("/auth/invite/verify", { code: "CDUT-2026-DEMO", role: "grad" });
  assert.equal(auth.status, 200);
  assert.equal(auth.json.role, "grad");
  const { token } = auth.json;

  // 切换身份为教师
  const roleRes = await post("/auth/role", { role: "faculty" }, token);
  assert.equal(roleRes.status, 200);
  assert.equal(roleRes.json.roleLabel, "教师/教职工");

  // 浏览课程并新增一门课程 + 提交结构化评价
  const list0 = await (await fetch(base + "/api/v1/courses?level=undergrad")).json();
  assert.ok(list0.courses.length >= 2);

  const newCourse = await post("/api/v1/courses", {
    name: "机器学习导论",
    teacher: "教学组（示例）",
    college: "计算机与网络安全学院",
    level: "both",
    credits: 3.0,
    schedule_hint: "周四 1-2 节",
  }, token);
  assert.equal(newCourse.status, 201);
  const cid = newCourse.json.course.id;

  const rev = await post(`/api/v1/courses/${cid}/reviews`, {
    overall: 5,
    clarity: 5,
    grading: 4,
    workload: 4,
    semester: "2026 秋",
    comment: "理论推导清晰，实验作业贴合工程实践，建议提前复习线代与概率论。",
  }, token);
  assert.equal(rev.status, 201);
  assert.equal(rev.json.course.review_count, 1);
  assert.equal(rev.json.course.avg_overall, 5);

  // 成理传承：拦截非 https 危险链接，允许合规投稿与收藏切换
  const badUrl = await post("/api/v1/heritage", {
    title: "测试恶意链接拦截",
    category: "repo",
    level: "undergrad",
    content: "这是一段超过十个字的测试内容，用来校验链接安全。",
    repo_url: "javascript:alert(1)",
  }, token);
  assert.equal(badUrl.status, 400);

  const hNew = await post("/api/v1/heritage", {
    title: "机器学习期末推导与实验代码整理",
    category: "notes",
    level: "both",
    college: "计算机与网络安全学院",
    course_id: cid,
    summary: "梯度下降、SVM 对偶问题与交叉验证实验避坑总结。",
    content: "完整梳理了线性回归、逻辑回归、SVM 与决策树推导要点，附带开源代码仓库索引，采用 CC BY-NC-SA 4.0 协议共享。",
    repo_url: "https://github.com/determine123/cdut-forum",
    license: "CC BY-NC-SA 4.0",
  }, token);
  assert.equal(hNew.status, 201);
  const hid = hNew.json.item.id;

  // 课程详情自动关联成理传承
  const cDetail = await (await fetch(base + `/api/v1/courses/${cid}`)).json();
  assert.equal(cDetail.reviews.length, 1);
  assert.ok(cDetail.heritage.some((h) => h.id === hid));

  // 传承收藏切换 & 举报支持 course_review / heritage
  const st1 = await post(`/api/v1/heritage/${hid}/star`, {}, token);
  assert.equal(st1.status, 200);
  assert.equal(st1.json.starred, true);
  assert.equal(st1.json.stars, 1);

  const repRev = await post("/reports", {
    target_type: "course_review",
    target_id: rev.json.review.id,
    reason: "测试评价举报闭环",
  }, token);
  assert.equal(repRev.status, 201);

  const repHer = await post("/reports", {
    target_type: "heritage",
    target_id: hid,
    reason: "测试版权下架申请",
  }, token);
  assert.equal(repHer.status, 201);
});
