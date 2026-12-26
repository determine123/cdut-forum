import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp, VERSION } from "../server.mjs";
import { parseCasResponse, mapCasRole } from "../cas.mjs";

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

test("原生 SMTP 客户端端到端发信与校园邮箱验证码登录闭环", async () => {
  const received = { authUser: "", authPass: "", mailFrom: "", rcptTo: "", data: "" };
  const mockSmtp = net.createServer((sock) => {
    let stage = "cmd";
    let buf = "";
    let dataLines = [];
    sock.write("220 mock.smtp.local ESMTP ready\r\n");
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let idx;
      while ((idx = buf.indexOf("\r\n")) !== -1) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (stage === "data") {
          if (line === ".") {
            received.data = dataLines.join("\r\n");
            stage = "cmd";
            sock.write("250 2.0.0 OK queued\r\n");
          } else {
            dataLines.push(line);
          }
          continue;
        }
        if (stage === "auth_user") {
          received.authUser = Buffer.from(line, "base64").toString("utf8");
          stage = "auth_pass";
          sock.write("334 UGFzc3dvcmQ6\r\n");
          continue;
        }
        if (stage === "auth_pass") {
          received.authPass = Buffer.from(line, "base64").toString("utf8");
          stage = "cmd";
          sock.write("235 2.7.0 Authentication successful\r\n");
          continue;
        }
        if (/^EHLO/i.test(line)) sock.write("250-mock.smtp.local\r\n250 AUTH LOGIN\r\n");
        else if (/^AUTH LOGIN/i.test(line)) { stage = "auth_user"; sock.write("334 VXNlcm5hbWU6\r\n"); }
        else if (/^MAIL FROM:/i.test(line)) { received.mailFrom = line; sock.write("250 OK\r\n"); }
        else if (/^RCPT TO:/i.test(line)) { received.rcptTo = line; sock.write("250 OK\r\n"); }
        else if (/^DATA$/i.test(line)) { stage = "data"; dataLines = []; sock.write("354 End data with <CR><LF>.<CR><LF>\r\n"); }
        else if (/^QUIT$/i.test(line)) { sock.write("221 Bye\r\n"); sock.end(); }
        else sock.write("250 OK\r\n");
      }
    });
  });

  await new Promise((r) => mockSmtp.listen(0, "127.0.0.1", r));
  const smtpPort = mockSmtp.address().port;

  const s = http.createServer(createApp({
    rateLimit: false,
    smtp: {
      host: "127.0.0.1",
      port: smtpPort,
      secure: false,
      allowInsecure: true,
      user: "noreply@cdut-test.local",
      pass: "secret-pass",
      from: "成理校内论坛 <noreply@cdut-test.local>",
    },
  }));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const u = `http://127.0.0.1:${s.address().port}`;

  try {
    const h = await (await fetch(u + "/api/v1/health")).json();
    assert.equal(h.auth.smtp, true);

    const reqCode = await (await fetch(u + "/auth/email/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "20260001@stu.cdut.edu.cn" }),
    })).json();
    assert.equal(reqCode.ok, true);
    assert.equal(reqCode.delivery, "smtp");
    assert.equal(received.authUser, "noreply@cdut-test.local");
    assert.equal(received.authPass, "secret-pass");
    assert.ok(received.rcptTo.includes("20260001@stu.cdut.edu.cn"));

    const m = /验证码为：(\d{6})/.exec(received.data);
    assert.ok(m, "邮件正文应包含 6 位验证码");

    const verified = await (await fetch(u + "/auth/email/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "20260001@stu.cdut.edu.cn", code: m[1], role: "undergrad" }),
    })).json();
    assert.equal(verified.ok, true);
    assert.ok(verified.token);
    assert.equal(verified.role, "undergrad");
  } finally {
    await new Promise((r) => s.close(r));
    await new Promise((r) => mockSmtp.close(r));
  }
});

test("审核与管理后台：未配置 503、错误令牌 401、签发动态邀请码与下架被举报内容", async () => {
  // 默认实例未配 ADMIN_TOKEN → fail-closed 503
  const noCfg = await fetch(base + "/api/v1/admin/overview");
  assert.equal(noCfg.status, 503);

  const ADMIN = "super-secret-admin-token-123";
  const s = http.createServer(createApp({ adminToken: ADMIN, rateLimit: false }));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const u = `http://127.0.0.1:${s.address().port}`;
  const adminHdr = { "Content-Type": "application/json", "X-Admin-Token": ADMIN };

  try {
    // 错误令牌被拒
    const bad = await fetch(u + "/api/v1/admin/overview", { headers: { "X-Admin-Token": "wrong" } });
    assert.equal(bad.status, 401);

    // 签发 2 个动态邀请码
    const issued = await (await fetch(u + "/api/v1/admin/invites", {
      method: "POST",
      headers: adminHdr,
      body: JSON.stringify({ count: 2, note: "2026 校友批次" }),
    })).json();
    assert.equal(issued.ok, true);
    assert.equal(issued.created.length, 2);
    const dynCode = issued.created[0].code;

    // 使用动态邀请码登录，第二次复用被 409 拒绝
    const login = await (await fetch(u + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: dynCode }),
    })).json();
    assert.equal(login.ok, true);
    const reuse = await fetch(u + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: dynCode }),
    });
    assert.equal(reuse.status, 409);

    // 投稿一条传承并举报，再由管理员一键下架
    const userHdr = { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` };
    const hItem = await (await fetch(u + "/api/v1/heritage", {
      method: "POST",
      headers: userHdr,
      body: JSON.stringify({ title: "待下架测试条目", category: "notes", level: "undergrad", content: "超过十个字的违规测试内容用于验证管理员下架。" }),
    })).json();
    const hid = hItem.item.id;

    const rep = await (await fetch(u + "/reports", {
      method: "POST",
      headers: userHdr,
      body: JSON.stringify({ target_type: "heritage", target_id: hid, reason: "版权下架测试" }),
    })).json();

    const list = await (await fetch(u + "/api/v1/admin/reports?status=open", { headers: adminHdr })).json();
    assert.equal(list.reports.length, 1);
    assert.ok(list.reports[0].target_preview.includes("待下架测试条目"));

    const resolved = await (await fetch(u + `/api/v1/admin/reports/${rep.id}/resolve`, {
      method: "POST",
      headers: adminHdr,
      body: JSON.stringify({ action: "remove", note: "已核实版权并下架" }),
    })).json();
    assert.equal(resolved.ok, true);
    assert.equal(resolved.effected, true);

    // 确认该传承条目已从前台移除且写入审计日志
    const afterH = await (await fetch(u + "/api/v1/heritage")).json();
    assert.equal(afterH.items.some((x) => x.id === hid), false);

    const audit = await (await fetch(u + "/api/v1/admin/audit", { headers: adminHdr })).json();
    assert.ok(audit.logs.some((l) => l.action === "report:remove" && l.target_id === hid));
  } finally {
    await new Promise((r) => s.close(r));
  }
});

test("SQLite WAL 持久化重启不丢数据且支持在线热备与完整性校验", async () => {
  const { DatabaseSync, backup } = await import("node:sqlite");
  const dir = await mkdtemp(path.join(tmpdir(), "cdut-sqlite-"));
  const dbPath = path.join(dir, "data.sqlite");
  const snapPath = path.join(dir, "snap.sqlite");
  let a1; let s1; let a2; let s2;
  try {
    a1 = createApp({ dataFile: dbPath, isProd: true, adminToken: "tok", inviteCode: "CDUT-SQL1", rateLimit: false });
    s1 = http.createServer(a1);
    await new Promise((r) => s1.listen(0, "127.0.0.1", r));
    const u1 = `http://127.0.0.1:${s1.address().port}`;

    const h = await (await fetch(u1 + "/api/v1/health")).json();
    assert.equal(h.storageEngine, "sqlite");
    assert.equal(h.persistence, true);

    const login = await (await fetch(u1 + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "CDUT-SQL1", role: "grad" }),
    })).json();
    const userHdr = { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` };

    const created = await (await fetch(u1 + "/topics", {
      method: "POST",
      headers: userHdr,
      body: JSON.stringify({ title: "SQLite 持久化校验贴", category_id: 3, raw: "验证 WAL 重启与在线热备" }),
    })).json();
    const tid = created.topic.id;

    // 在服务运行期间执行在线热备（不停止服务）
    const ro = new DatabaseSync(dbPath, { open: true, readOnly: true });
    await backup(ro, snapPath);
    ro.close();

    const checkDb = new DatabaseSync(snapPath, { readOnly: true });
    const integrity = checkDb.prepare("PRAGMA integrity_check").get();
    checkDb.close();
    assert.equal(integrity.integrity_check, "ok");

    await new Promise((r) => s1.close(r));
    a1.close();
    s1 = null; a1 = null;

    // 重启并验证完整恢复
    a2 = createApp({ dataFile: dbPath, isProd: true, adminToken: "tok", inviteCode: "CDUT-SQL1", rateLimit: false });
    s2 = http.createServer(a2);
    await new Promise((r) => s2.listen(0, "127.0.0.1", r));
    const u2 = `http://127.0.0.1:${s2.address().port}`;

    const thread = await (await fetch(u2 + `/t/${tid}.json`)).json();
    assert.equal(thread.title, "SQLite 持久化校验贴");

    const me = await (await fetch(u2 + "/auth/me", { headers: { Authorization: `Bearer ${login.token}` } })).json();
    assert.equal(me.authenticated, true);
    assert.equal(me.role, "grad");
  } finally {
    if (s1) await new Promise((r) => s1.close(r));
    if (a1) a1.close();
    if (s2) await new Promise((r) => s2.close(r));
    if (a2) a2.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("从旧版 data.json 自动无缝迁移至 data.sqlite", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cdut-migrate-"));
  const jsonPath = path.join(dir, "data.json");
  const dbPath = path.join(dir, "data.sqlite");
  let a1; let s1; let a2; let s2;
  try {
    // 先用 JSON 模式写入数据
    a1 = createApp({ dataFile: jsonPath, inviteCode: "CDUT-MIG1", rateLimit: false });
    s1 = http.createServer(a1);
    await new Promise((r) => s1.listen(0, "127.0.0.1", r));
    const u1 = `http://127.0.0.1:${s1.address().port}`;
    const login = await (await fetch(u1 + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "CDUT-MIG1" }),
    })).json();
    const created = await (await fetch(u1 + "/topics", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` },
      body: JSON.stringify({ title: "旧版 JSON 自动迁移测试", category_id: 1, raw: "切到 SQLite 后应自动继承" }),
    })).json();
    const tid = created.topic.id;
    await new Promise((r) => s1.close(r));
    a1.close();
    s1 = null; a1 = null;

    // 切换到同目录 data.sqlite，应自动迁移 data.json 中的话题与会话
    a2 = createApp({ dataFile: dbPath, inviteCode: "CDUT-MIG1", rateLimit: false });
    s2 = http.createServer(a2);
    await new Promise((r) => s2.listen(0, "127.0.0.1", r));
    const u2 = `http://127.0.0.1:${s2.address().port}`;

    const thread = await (await fetch(u2 + `/t/${tid}.json`)).json();
    assert.equal(thread.title, "旧版 JSON 自动迁移测试");
    const reuse = await fetch(u2 + "/auth/invite/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "CDUT-MIG1" }),
    });
    assert.equal(reuse.status, 409);
  } finally {
    if (s1) await new Promise((r) => s1.close(r));
    if (a1) a1.close();
    if (s2) await new Promise((r) => s2.close(r));
    if (a2) a2.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("CAS 响应解析器同时兼容 JSON 与 CAS 2.0/3.0 XML 及角色映射", () => {
  const jsonBody = JSON.stringify({
    serviceResponse: {
      authenticationSuccess: {
        user: "202301001",
        attributes: { userType: ["硕士研究生"], dept: ["计算机学院"] },
      },
    },
  });
  const id1 = parseCasResponse(jsonBody);
  assert.equal(id1.account, "202301001");
  assert.equal(mapCasRole(id1), "grad");

  const xmlBody = `<?xml version="1.0" encoding="UTF-8"?>
<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationSuccess>
    <cas:user>T20190088</cas:user>
    <cas:attributes>
      <cas:userType>教职工</cas:userType>
      <cas:dept>地科院</cas:dept>
    </cas:attributes>
  </cas:authenticationSuccess>
</cas:serviceResponse>`;
  const id2 = parseCasResponse(xmlBody);
  assert.equal(id2.account, "T20190088");
  assert.equal(mapCasRole(id2), "faculty");

  assert.throws(() => parseCasResponse(`<cas:serviceResponse><cas:authenticationFailure code="INVALID_TICKET">bad</cas:authenticationFailure></cas:serviceResponse>`), /INVALID_TICKET/);
});

test("砚湖易办 CAS 端到端登录闭环：重定向、防重放、一次性换票、同号固定匿名且不落明文学号", async () => {
  // 默认未启用 CAS 时返回 503
  const disabledStatus = await (await fetch(base + "/auth/cas/status")).json();
  assert.equal(disabledStatus.enabled, false);
  const disabledLogin = await fetch(base + "/auth/cas/login", { redirect: "manual" });
  assert.equal(disabledLogin.status, 503);

  // 启动本地 Mock CAS 服务器（模拟 cas.paas.cdut.edu.cn/cas，返回 XML 验证双格式兼容）
  const validTickets = new Map([
    ["ST-MOCK-1", { user: "2024999901", type: "本科生" }],
    ["ST-MOCK-2", { user: "2024999901", type: "本科生" }],
  ]);
  const mockCas = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname === "/cas/serviceValidate") {
      const tk = u.searchParams.get("ticket");
      const rec = validTickets.get(tk);
      if (!rec) {
        res.writeHead(200, { "Content-Type": "application/xml" });
        return res.end(`<cas:serviceResponse><cas:authenticationFailure code="INVALID_TICKET"/></cas:serviceResponse>`);
      }
      validTickets.delete(tk);
      res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8" });
      return res.end(`<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationSuccess><cas:user>${rec.user}</cas:user><cas:attributes><cas:userType>${rec.type}</cas:userType></cas:attributes></cas:authenticationSuccess></cas:serviceResponse>`);
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => mockCas.listen(0, "127.0.0.1", r));
  const casBase = `http://127.0.0.1:${mockCas.address().port}/cas`;

  const dir = await mkdtemp(path.join(tmpdir(), "cdut-cas-"));
  const dbPath = path.join(dir, "data.sqlite");
  let app; let srv;
  try {
    app = createApp({
      dataFile: dbPath,
      rateLimit: false,
      cas: {
        enabled: true,
        baseUrl: casBase,
        validatePath: "/serviceValidate",
        callbackUrl: "http://127.0.0.1/auth/cas/callback",
        frontendUrl: "http://127.0.0.1",
        salt: "unit-test-salt-xyz",
      },
    });
    srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const u = `http://127.0.0.1:${srv.address().port}`;

    // 1. /auth/cas/login 302 到 CAS 官方登录页
    const loginResp = await fetch(u + "/auth/cas/login", { redirect: "manual" });
    assert.equal(loginResp.status, 302);
    assert.ok(loginResp.headers.get("location").startsWith(`${casBase}/login?service=`));

    // 2. 模拟 CAS 携带 ST-MOCK-1 回调，应 302 到前端并带一次性 code
    const cb1 = await fetch(u + "/auth/cas/callback?ticket=ST-MOCK-1", { redirect: "manual" });
    assert.equal(cb1.status, 302);
    const loc1 = cb1.headers.get("location");
    const code1 = new URL(loc1.replace("/#/", "/")).searchParams.get("code");
    assert.ok(code1);

    // 3. 同一 ticket 重放应被拒绝（跳回带 error）
    const replay = await fetch(u + "/auth/cas/callback?ticket=ST-MOCK-1", { redirect: "manual" });
    assert.equal(replay.status, 302);
    assert.ok(replay.headers.get("location").includes("error="));

    // 4. 用 code1 换取正式会话，二次换同一 code1 应返回 401
    const ex1 = await (await fetch(u + "/auth/cas/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code1 }),
    })).json();
    assert.equal(ex1.ok, true);
    assert.equal(ex1.authMethod, "cas");
    assert.equal(ex1.role, "undergrad");
    assert.ok(ex1.token && ex1.anonymousName);

    const exReuse = await fetch(u + "/auth/cas/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code1 }),
    });
    assert.equal(exReuse.status, 401);

    // 5. 同一学号再次通过 ST-MOCK-2 登录，必须保持同一个匿名号
    const cb2 = await fetch(u + "/auth/cas/callback?ticket=ST-MOCK-2", { redirect: "manual" });
    const code2 = new URL(cb2.headers.get("location").replace("/#/", "/")).searchParams.get("code");
    const ex2 = await (await fetch(u + "/auth/cas/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code2 }),
    })).json();
    assert.equal(ex2.anonymousName, ex1.anonymousName);

    // 6. 核对持久化 SQLite 文件不含明文学号 2024999901
    await new Promise((r) => srv.close(r));
    app.close();
    srv = null; app = null;
    const diskBytes = await readFile(dbPath);
    assert.equal(diskBytes.includes(Buffer.from("2024999901")), false);
  } finally {
    if (srv) await new Promise((r) => srv.close(r));
    if (app) app.close();
    await new Promise((r) => mockCas.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});

test("排序参数、gzip 压缩与全部已读接口正常生效", async () => {
  const byLikes = await (await fetch(base + "/latest.json?sort=likes")).json();
  // 置顶仍排第 1，非置顶按点赞倒序
  assert.equal(byLikes.topic_list.topics[0].pinned, true);
  assert.ok(byLikes.topic_list.topics[1].like_count >= byLikes.topic_list.topics[2].like_count);

  const byFaculty = await (await fetch(base + "/latest.json?audience=faculty")).json();
  assert.ok(byFaculty.topic_list.topics.some((t) => t.author_role === "faculty"));

  // 验证 gzip 协商正常返回
  const gzResp = await fetch(base + "/latest.json", { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(gzResp.status, 200);
  const gzData = await gzResp.json();
  assert.ok(gzData.topic_list.topics.length >= 6);

  // 未登录调用 read-all 返回 401，登录后全部已读
  assert.equal((await fetch(base + "/notifications/read-all", { method: "POST" })).status, 401);
  await post("/auth/invite/reset", {});
  const auth = await post("/auth/invite/verify", { code: "CDUT-2026-DEMO" });
  const rOk = await post("/notifications/read-all", {}, auth.json.token);
  assert.equal(rOk.status, 200);
  const after = await (await fetch(base + "/notifications.json")).json();
  assert.ok(after.notifications.every((n) => n.read === true));
});

test("Android 客户端砚湖易办 CAS 深链回调闭环：Cookie 标记不改 service 白名单并输出 cdutforum:// 桥接页", async () => {
  const validTickets = new Map([
    ["ST-ANDROID-1", { user: "2025000888", type: "研究生" }],
  ]);
  const mockCas = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname === "/cas/serviceValidate") {
      const tk = u.searchParams.get("ticket");
      const rec = validTickets.get(tk);
      if (!rec) {
        res.writeHead(200, { "Content-Type": "application/xml" });
        return res.end(`<cas:serviceResponse><cas:authenticationFailure code="INVALID_TICKET"/></cas:serviceResponse>`);
      }
      validTickets.delete(tk);
      res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8" });
      return res.end(`<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas"><cas:authenticationSuccess><cas:user>${rec.user}</cas:user><cas:attributes><cas:userType>${rec.type}</cas:userType></cas:attributes></cas:authenticationSuccess></cas:serviceResponse>`);
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => mockCas.listen(0, "127.0.0.1", r));
  const casBase = `http://127.0.0.1:${mockCas.address().port}/cas`;

  const app = createApp({
    rateLimit: false,
    cas: {
      enabled: true,
      baseUrl: casBase,
      validatePath: "/serviceValidate",
      callbackUrl: "http://127.0.0.1/auth/cas/callback",
      frontendUrl: "http://127.0.0.1",
      salt: "android-cas-test-salt",
    },
  });
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const u = `http://127.0.0.1:${srv.address().port}`;
  try {
    const status = await (await fetch(u + "/auth/cas/status")).json();
    assert.equal(status.enabled, true);
    assert.equal(status.androidLoginPath, "/auth/cas/login?client=android");
    assert.equal(status.androidCallbackScheme, "cdutforum://auth/cas");

    const loginResp = await fetch(u + "/auth/cas/login?client=android", { redirect: "manual" });
    assert.equal(loginResp.status, 302);
    assert.equal(loginResp.headers.get("location"), `${casBase}/login?service=${encodeURIComponent("http://127.0.0.1/auth/cas/callback")}`);
    const setCookie = loginResp.headers.get("set-cookie") || "";
    assert.ok(setCookie.includes("cdut_cas_client=android"));

    const cbResp = await fetch(u + "/auth/cas/callback?ticket=ST-ANDROID-1", {
      headers: { Cookie: "cdut_cas_client=android" },
      redirect: "manual",
    });
    assert.equal(cbResp.status, 200);
    assert.ok((cbResp.headers.get("content-type") || "").includes("text/html"));
    assert.ok((cbResp.headers.get("set-cookie") || "").includes("Max-Age=0"));
    const html = await cbResp.text();
    const m = /cdutforum:\/\/auth\/cas\?code=([A-Za-z0-9-]+)/.exec(html);
    assert.ok(m, "桥接页应包含 cdutforum://auth/cas?code= 深链");

    const ex = await (await fetch(u + "/auth/cas/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: m[1] }),
    })).json();
    assert.equal(ex.ok, true);
    assert.equal(ex.role, "grad");
    assert.equal(ex.authMethod, "cas");
    assert.ok(ex.token && ex.anonymousName);
  } finally {
    await new Promise((r) => srv.close(r));
    app.close();
    await new Promise((r) => mockCas.close(r));
  }
});
